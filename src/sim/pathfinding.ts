import type { AABB, DoorState, MapData, UnitState, Vec2 } from './types';
import { isCircleClear } from './collision';

const CELL_SIZE = 0.5; // 0.5m resolution gives 80x80 grid on 40m x 40m map

export interface NavAvoidZone {
  x: number;
  z: number;
  radius: number;
  cost: number;
}

interface GridNode {
  gx: number;
  gz: number;
  g: number;
  f: number;
  parent: number;
}

/**
 * Deterministic grid-based A* pathfinder with:
 * - Corner-cutting prevention (diagonals blocked if either orthogonal neighbor is blocked)
 * - Doorway clearance & soft wall-buffer cost so AI walks cleanly down centers of doorways
 * - Steering separation helper so squadmates never stack onto one point or wedge in doorframes
 */
export class NavGrid {
  private readonly minX: number;
  private readonly minZ: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly walkable: Uint8Array;
  private readonly wallPenalty: Float32Array;
  private colliders: AABB[];

  constructor(map: MapData) {
    this.minX = map.bounds.minX;
    this.minZ = map.bounds.minZ;
    this.cols = Math.ceil((map.bounds.maxX - map.bounds.minX) / CELL_SIZE);
    this.rows = Math.ceil((map.bounds.maxZ - map.bounds.minZ) / CELL_SIZE);
    this.walkable = new Uint8Array(this.cols * this.rows);
    this.wallPenalty = new Float32Array(this.cols * this.rows);
    this.colliders = map.colliders;
    this.bakeStaticGrid(map.colliders);
  }

  private idx(gx: number, gz: number): number {
    return gz * this.cols + gx;
  }

  /** Re-bakes walkability after dynamic colliders change (e.g. a soft wall is breached). */
  public rebake(colliders: AABB[]): void {
    this.colliders = colliders;
    this.bakeStaticGrid(colliders);
  }

  private worldToGrid(x: number, z: number): { gx: number; gz: number } {
    const gx = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / CELL_SIZE)));
    const gz = Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / CELL_SIZE)));
    return { gx, gz };
  }

  private gridToWorld(gx: number, gz: number): Vec2 {
    return {
      x: this.minX + (gx + 0.5) * CELL_SIZE,
      z: this.minZ + (gz + 0.5) * CELL_SIZE,
    };
  }

  private bakeStaticGrid(colliders: AABB[]): void {
    // Clearance radius slightly larger than unit radius (0.35m) to prevent wall scraping
    const clearRadius = 0.42;
    for (let gz = 0; gz < this.rows; gz++) {
      for (let gx = 0; gx < this.cols; gx++) {
        const w = this.gridToWorld(gx, gz);
        const ok = isCircleClear(w.x, w.z, clearRadius, colliders, [], true);
        this.walkable[this.idx(gx, gz)] = ok ? 1 : 0;
      }
    }

    // Add soft proximity penalty to cells adjacent to blocked cells so paths center cleanly in doorways
    for (let gz = 0; gz < this.rows; gz++) {
      for (let gx = 0; gx < this.cols; gx++) {
        const i = this.idx(gx, gz);
        if (!this.walkable[i]) continue;
        let nearBlocked = 0;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nx = gx + dx;
            const nz = gz + dz;
            if (nx < 0 || nx >= this.cols || nz < 0 || nz >= this.rows) {
              nearBlocked++;
            } else if (!this.walkable[this.idx(nx, nz)]) {
              nearBlocked++;
            }
          }
        }
        this.wallPenalty[i] = nearBlocked * 0.45;
      }
    }
  }

  private findNearestWalkable(gx: number, gz: number): { gx: number; gz: number } {
    if (this.walkable[this.idx(gx, gz)]) return { gx, gz };
    for (let r = 1; r <= 6; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = gx + dx;
          const nz = gz + dz;
          if (nx < 0 || nx >= this.cols || nz < 0 || nz >= this.rows) continue;
          if (this.walkable[this.idx(nx, nz)]) return { gx: nx, gz: nz };
        }
      }
    }
    return { gx, gz };
  }

  /**
   * Computes an A* path from start to goal.
   * Closed doors add a small traversal cost (so AI can still plan routes through doors they will open/breach),
   * or can be treated as impassable when `avoidClosedDoors` is true.
   * Optional `avoidZones` let FLANKER units route through alternate doors/corridors instead of conga-lining.
   */
  public findPath(
    start: Vec2,
    goal: Vec2,
    doors: DoorState[],
    avoidClosedDoors = false,
    avoidZones?: NavAvoidZone[]
  ): Vec2[] {
    const sRaw = this.worldToGrid(start.x, start.z);
    const gRaw = this.worldToGrid(goal.x, goal.z);
    const s = this.findNearestWalkable(sRaw.gx, sRaw.gz);
    const g = this.findNearestWalkable(gRaw.gx, gRaw.gz);

    if (s.gx === g.gx && s.gz === g.gz) {
      return [{ x: goal.x, z: goal.z }];
    }

    const total = this.cols * this.rows;
    const gScore = new Float32Array(total);
    gScore.fill(1e9);
    const closed = new Uint8Array(total);
    const parent = new Int32Array(total);
    parent.fill(-1);

    // Pre-mark closed door cell costs & optional flank-avoidance danger zones
    const doorCost = new Float32Array(total);
    for (let d = 0; d < doors.length; d++) {
      const door = doors[d];
      if (door.openFraction >= 0.45) continue;
      const half = door.width / 2 + 0.1;
      const minX = door.axis === 'horizontal' ? door.centerPos.x - half : door.centerPos.x - 0.35;
      const maxX = door.axis === 'horizontal' ? door.centerPos.x + half : door.centerPos.x + 0.35;
      const minZ = door.axis === 'horizontal' ? door.centerPos.z - 0.35 : door.centerPos.z - half;
      const maxZ = door.axis === 'horizontal' ? door.centerPos.z + 0.35 : door.centerPos.z + half;
      const p0 = this.worldToGrid(minX, minZ);
      const p1 = this.worldToGrid(maxX, maxZ);
      for (let gz = p0.gz; gz <= p1.gz; gz++) {
        for (let gx = p0.gx; gx <= p1.gx; gx++) {
          doorCost[this.idx(gx, gz)] = avoidClosedDoors ? -1 : 1.5;
        }
      }
    }

    if (avoidZones && avoidZones.length > 0) {
      for (let z = 0; z < avoidZones.length; z++) {
        const az = avoidZones[z];
        const p0 = this.worldToGrid(az.x - az.radius, az.z - az.radius);
        const p1 = this.worldToGrid(az.x + az.radius, az.z + az.radius);
        const rSq = az.radius * az.radius;
        for (let gz = p0.gz; gz <= p1.gz; gz++) {
          for (let gx = p0.gx; gx <= p1.gx; gx++) {
            const idx = this.idx(gx, gz);
            if (doorCost[idx] < 0) continue;
            const w = this.gridToWorld(gx, gz);
            const dx = w.x - az.x;
            const dz = w.z - az.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < rSq) {
              const falloff = 1 - Math.sqrt(dSq) / az.radius;
              doorCost[idx] += az.cost * (0.35 + 0.65 * falloff);
            }
          }
        }
      }
    }

    const startIdx = this.idx(s.gx, s.gz);
    const goalIdx = this.idx(g.gx, g.gz);

    const open: GridNode[] = [];
    const hStart = Math.hypot(g.gx - s.gx, g.gz - s.gz);
    gScore[startIdx] = 0;
    open.push({ gx: s.gx, gz: s.gz, g: 0, f: hStart, parent: -1 });

    const dirs = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.4142],
      [-1, 1, 1.4142],
      [1, -1, 1.4142],
      [-1, -1, 1.4142],
    ];

    let found = false;
    let iterations = 0;
    const maxIterations = 3500;

    while (open.length > 0 && iterations++ < maxIterations) {
      // Pop lowest f
      let bestI = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestI].f) bestI = i;
      }
      const cur = open[bestI];
      open[bestI] = open[open.length - 1];
      open.pop();

      const curIdx = this.idx(cur.gx, cur.gz);
      if (closed[curIdx]) continue;
      closed[curIdx] = 1;

      if (curIdx === goalIdx) {
        found = true;
        break;
      }

      for (let d = 0; d < dirs.length; d++) {
        const dx = dirs[d][0];
        const dz = dirs[d][1];
        const stepCost = dirs[d][2];
        const nx = cur.gx + dx;
        const nz = cur.gz + dz;
        if (nx < 0 || nx >= this.cols || nz < 0 || nz >= this.rows) continue;

        const nIdx = this.idx(nx, nz);
        if (closed[nIdx] || !this.walkable[nIdx]) continue;
        if (doorCost[nIdx] < 0) continue;

        // Prevent corner cutting on diagonal moves
        if (dx !== 0 && dz !== 0) {
          const ortho1 = this.idx(cur.gx + dx, cur.gz);
          const ortho2 = this.idx(cur.gx, cur.gz + dz);
          if (!this.walkable[ortho1] || !this.walkable[ortho2]) continue;
          if (doorCost[ortho1] < 0 || doorCost[ortho2] < 0) continue;
        }

        const tentativeG = cur.g + stepCost + this.wallPenalty[nIdx] + doorCost[nIdx];
        if (tentativeG < gScore[nIdx]) {
          gScore[nIdx] = tentativeG;
          parent[nIdx] = curIdx;
          const h = Math.hypot(g.gx - nx, g.gz - nz);
          open.push({ gx: nx, gz: nz, g: tentativeG, f: tentativeG + h, parent: curIdx });
        }
      }
    }

    if (!found) {
      return [{ x: goal.x, z: goal.z }];
    }

    // Reconstruct path
    const raw: Vec2[] = [];
    let trace = goalIdx;
    while (trace !== -1 && trace !== startIdx) {
      const gx = trace % this.cols;
      const gz = Math.floor(trace / this.cols);
      raw.push(this.gridToWorld(gx, gz));
      trace = parent[trace];
    }
    raw.reverse();

    if (raw.length > 0) {
      // Replace final grid center with exact goal if goal itself is clear
      if (isCircleClear(goal.x, goal.z, 0.36, this.colliders, [], true)) {
        raw[raw.length - 1] = { x: goal.x, z: goal.z };
      }
    }

    return this.smoothPath(raw);
  }

  /**
   * Computes an alternate flanking path that steers around primary choke points / teammate clusters
   * so FLANKER bots route through alternate doors or corridors instead of conga-lining.
   */
  public findFlankPath(
    start: Vec2,
    goal: Vec2,
    doors: DoorState[],
    avoidCenters: Vec2[],
    avoidRadius = 4.2
  ): Vec2[] {
    if (avoidCenters.length === 0) {
      return this.findPath(start, goal, doors, false);
    }
    const zones: NavAvoidZone[] = avoidCenters.map((pt) => ({
      x: pt.x,
      z: pt.z,
      radius: avoidRadius,
      cost: 7.5,
    }));
    const flank = this.findPath(start, goal, doors, false, zones);
    if (flank.length > 1) return flank;
    return this.findPath(start, goal, doors, false);
  }

  /**
   * Collapses collinear and overly dense points so AI walks smoothly without zigzagging.
   */
  private smoothPath(points: Vec2[]): Vec2[] {
    if (points.length <= 2) return points;
    const out: Vec2[] = [points[0]];
    let anchor = points[0];

    for (let i = 1; i < points.length - 1; i++) {
      const next = points[i + 1];
      const dist = Math.hypot(next.x - anchor.x, next.z - anchor.z);
      if (dist <= 4.0 && this.isSegmentClear(anchor, next)) {
        continue;
      }
      out.push(points[i]);
      anchor = points[i];
    }
    out.push(points[points.length - 1]);
    return out;
  }

  private isSegmentClear(a: Vec2, b: Vec2): boolean {
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(2, Math.ceil(dist / 0.25));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      if (!isCircleClear(x, z, 0.42, this.colliders, [], true)) return false;
    }
    return true;
  }
}

/**
 * Computes steering separation vector so squadmates never stack into a single point
 * or jam each other inside doorways.
 */
export function computeSeparationVector(unit: UnitState, units: UnitState[]): Vec2 {
  let sx = 0;
  let sz = 0;
  const desiredDist = unit.radius * 2.55;

  for (let i = 0; i < units.length; i++) {
    const other = units[i];
    if (!other.alive || other.id === unit.id) continue;
    const dx = unit.position.x - other.position.x;
    const dz = unit.position.z - other.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < desiredDist && dist > 1e-4) {
      const strength = (desiredDist - dist) / desiredDist;
      sx += (dx / dist) * strength;
      sz += (dz / dist) * strength;
    } else if (dist <= 1e-4) {
      // Deterministic tie-breaker push
      const hash = unit.id.charCodeAt(unit.id.length - 1) % 4;
      sx += hash === 0 ? 0.5 : hash === 1 ? -0.5 : 0;
      sz += hash === 2 ? 0.5 : -0.5;
    }
  }

  return { x: sx, z: sz };
}
