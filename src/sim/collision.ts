import type { AABB, DoorState, HitZone, UnitState, Vec2, Vec3 } from './types';

export interface RaycastHit {
  hit: boolean;
  distance: number;
  point: Vec3;
  hitZone: HitZone;
  unitId: string | null;
  colliderId: string | null;
  doorId: string | null;
}

/**
 * Forward unit vector for Three.js-compatible YXZ yaw/pitch convention:
 * yaw = 0 faces -Z (North), +PI/2 faces -X (West), -PI/2 faces +X (East).
 */
export function forwardFromYawPitch(yaw: number, pitch = 0): Vec3 {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

export function rightFromYaw(yaw: number): Vec2 {
  return {
    x: Math.cos(yaw),
    z: -Math.sin(yaw),
  };
}

export function yawFromDelta(dx: number, dz: number): number {
  return Math.atan2(-dx, -dz);
}

export function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function angleDiff(from: number, to: number): number {
  return normalizeAngle(to - from);
}

/**
 * Returns an AABB representing a closed (or mostly closed) door leaf.
 * When openFraction >= 0.45, the doorway is considered passable and non-blocking for movement/LOS.
 */
export function getDoorAABB(door: DoorState): AABB | null {
  if (door.openFraction >= 0.45) return null;
  const halfW = door.width / 2;
  const halfT = door.thickness / 2 + 0.04;

  if (door.axis === 'horizontal') {
    return {
      id: door.id,
      minX: door.centerPos.x - halfW,
      maxX: door.centerPos.x + halfW,
      minY: 0,
      maxY: door.height,
      minZ: door.centerPos.z - halfT,
      maxZ: door.centerPos.z + halfT,
      kind: 'wall',
      blocksSight: true,
      blocksMovement: true,
    };
  }
  return {
    id: door.id,
    minX: door.centerPos.x - halfT,
    maxX: door.centerPos.x + halfT,
    minY: 0,
    maxY: door.height,
    minZ: door.centerPos.z - halfW,
    maxZ: door.centerPos.z + halfW,
    kind: 'wall',
    blocksSight: true,
    blocksMovement: true,
  };
}

/**
 * Always returns the door's closed-frame bounding box (useful for aiming/clicking/hovering even when open).
 */
export function getDoorInteractionAABB(door: DoorState): AABB {
  const halfW = door.width / 2;
  const halfT = 0.25;
  if (door.openFraction < 0.5) {
    if (door.axis === 'horizontal') {
      return {
        id: door.id,
        minX: door.centerPos.x - halfW,
        maxX: door.centerPos.x + halfW,
        minY: 0,
        maxY: door.height,
        minZ: door.centerPos.z - halfT,
        maxZ: door.centerPos.z + halfT,
        kind: 'wall',
        blocksSight: false,
        blocksMovement: false,
      };
    }
    return {
      id: door.id,
      minX: door.centerPos.x - halfT,
      maxX: door.centerPos.x + halfT,
      minY: 0,
      maxY: door.height,
      minZ: door.centerPos.z - halfW,
      maxZ: door.centerPos.z + halfW,
      kind: 'wall',
      blocksSight: false,
      blocksMovement: false,
    };
  }

  // When open, hinge swings 90 degrees so interaction box covers swung panel & doorway edge
  if (door.axis === 'horizontal') {
    const zStart = door.hingePos.z;
    const zEnd = door.hingePos.z + door.swingDir * door.width;
    return {
      id: door.id,
      minX: door.hingePos.x - 0.3,
      maxX: door.hingePos.x + 0.3,
      minY: 0,
      maxY: door.height,
      minZ: Math.min(zStart, zEnd),
      maxZ: Math.max(zStart, zEnd),
      kind: 'wall',
      blocksSight: false,
      blocksMovement: false,
    };
  }
  const xStart = door.hingePos.x;
  const xEnd = door.hingePos.x + door.swingDir * door.width;
  return {
    id: door.id,
    minX: Math.min(xStart, xEnd),
    maxX: Math.max(xStart, xEnd),
    minY: 0,
    maxY: door.height,
    minZ: door.hingePos.z - 0.3,
    maxZ: door.hingePos.z + 0.3,
    kind: 'wall',
    blocksSight: false,
    blocksMovement: false,
  };
}

/**
 * Resolves sliding 2D circle vs AABB collisions against static walls/cover and closed doors.
 * Iterates twice to eliminate corner jitter cleanly.
 */
export function resolveCircleWorldCollision(
  pos: Vec2,
  radius: number,
  colliders: AABB[],
  doors: DoorState[],
  unitElevationY = 0
): Vec2 {
  let x = pos.x;
  let z = pos.z;

  const activeBoxes: AABB[] = [];
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.blocksMovement || c.breached) continue;
    // Allow jumping cleanly over low waist-high cover blocks once feet clear height
    if (unitElevationY >= c.maxY - 0.18) continue;
    activeBoxes.push(c);
  }
  for (let i = 0; i < doors.length; i++) {
    const da = getDoorAABB(doors[i]);
    if (da) activeBoxes.push(da);
  }

  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < activeBoxes.length; i++) {
      const box = activeBoxes[i];
      const closestX = Math.max(box.minX, Math.min(x, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));

      const dx = x - closestX;
      const dz = z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const overlap = radius - dist;
          x += (dx / dist) * overlap;
          z += (dz / dist) * overlap;
        } else {
          // Center is inside box; push out along minimum penetration axis
          const penLeft = Math.abs(x - box.minX);
          const penRight = Math.abs(box.maxX - x);
          const penTop = Math.abs(z - box.minZ);
          const penBottom = Math.abs(box.maxZ - z);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) x = box.minX - radius;
          else if (minPen === penRight) x = box.maxX + radius;
          else if (minPen === penTop) z = box.minZ - radius;
          else z = box.maxZ + radius;
        }
      }
    }
  }

  return { x, z };
}

/**
 * Checks whether a 2D circle is clear of static colliders (ignoring open/closed doors if ignoreDoors=true).
 */
export function isCircleClear(
  x: number,
  z: number,
  radius: number,
  colliders: AABB[],
  doors: DoorState[],
  ignoreDoors = false
): boolean {
  const rSq = radius * radius;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (!b.blocksMovement || b.breached) continue;
    const cx = Math.max(b.minX, Math.min(x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz < rSq) return false;
  }
  if (!ignoreDoors) {
    for (let i = 0; i < doors.length; i++) {
      const b = getDoorAABB(doors[i]);
      if (!b) continue;
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < rSq) return false;
    }
  }
  return true;
}

/**
 * Slab raycast against 3D AABB. Returns hit distance t in [0, maxDist] or null.
 */
export function raycastAABB(
  origin: Vec3,
  dir: Vec3,
  box: AABB,
  maxDist: number
): number | null {
  if (box.breached) return null;
  let tmin = 0;
  let tmax = maxDist;

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < box.minX || origin.x > box.maxX) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (box.minX - origin.x) * inv;
    let t2 = (box.maxX - origin.x) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < box.minY || origin.y > box.maxY) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (box.minY - origin.y) * inv;
    let t2 = (box.maxY - origin.y) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < box.minZ || origin.z > box.maxZ) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (box.minZ - origin.z) * inv;
    let t2 = (box.maxZ - origin.z) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

/**
 * Raycast against a vertical unit capsule split into Head sphere & Body cylinder.
 * Distinguishes headshots vs bodyshots cleanly for CS-style high-lethality gunplay.
 */
export function raycastUnitCapsule(
  origin: Vec3,
  dir: Vec3,
  unit: UnitState,
  maxDist: number
): { distance: number; hitZone: 'head' | 'body' } | null {
  if (!unit.alive) return null;

  const h = unit.crouching ? 1.15 : 1.75;
  const headRadius = 0.24;
  const headCenterY = h - 0.19;
  const bodyRadius = unit.radius * 0.96;
  const bodyMaxY = h - 0.32;

  let bestT: number | null = null;
  let bestZone: 'head' | 'body' | null = null;

  // 1. Head sphere intersection
  const hx = origin.x - unit.position.x;
  const hy = origin.y - headCenterY;
  const hz = origin.z - unit.position.z;
  const bHead = hx * dir.x + hy * dir.y + hz * dir.z;
  const cHead = hx * hx + hy * hy + hz * hz - headRadius * headRadius;
  const discHead = bHead * bHead - cHead;
  if (discHead >= 0) {
    const t = -bHead - Math.sqrt(discHead);
    if (t >= 0.05 && t <= maxDist) {
      bestT = t;
      bestZone = 'head';
    }
  }

  // 2. Body finite vertical cylinder intersection in XZ
  const ox = origin.x - unit.position.x;
  const oz = origin.z - unit.position.z;
  const aCyl = dir.x * dir.x + dir.z * dir.z;
  if (aCyl > 1e-8) {
    const bCyl = 2 * (ox * dir.x + oz * dir.z);
    const cCyl = ox * ox + oz * oz - bodyRadius * bodyRadius;
    const discCyl = bCyl * bCyl - 4 * aCyl * cCyl;
    if (discCyl >= 0) {
      const sqrtD = Math.sqrt(discCyl);
      const t0 = (-bCyl - sqrtD) / (2 * aCyl);
      const t1 = (-bCyl + sqrtD) / (2 * aCyl);
      const tHit = t0 >= 0.05 ? t0 : t1 >= 0.05 ? t1 : -1;
      if (tHit >= 0.05 && tHit <= maxDist) {
        const hitY = origin.y + dir.y * tHit;
        if (hitY >= 0.05 && hitY <= bodyMaxY) {
          if (bestT === null || tHit < bestT - 0.08) {
            bestT = tHit;
            bestZone = 'body';
          }
        }
      }
    }
  }

  if (bestT !== null && bestZone !== null) {
    return { distance: bestT, hitZone: bestZone };
  }
  return null;
}

/**
 * Full 3D hitscan raycast against world walls/cover, closed doors, and living units.
 */
export function raycastHitscan(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  shooterId: string,
  colliders: AABB[],
  doors: DoorState[],
  units: UnitState[]
): RaycastHit {
  let closestDist = maxDist;
  let hitZone: HitZone = 'world';
  let hitUnitId: string | null = null;
  let hitColliderId: string | null = null;
  let hitDoorId: string | null = null;
  let hit = false;

  // 1. Static walls & cover
  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    const t = raycastAABB(origin, dir, box, closestDist);
    if (t !== null && t < closestDist) {
      closestDist = t;
      hit = true;
      hitZone = 'world';
      hitUnitId = null;
      hitColliderId = box.id;
      hitDoorId = null;
    }
  }

  // 2. Closed doors
  for (let i = 0; i < doors.length; i++) {
    const da = getDoorAABB(doors[i]);
    if (!da) continue;
    const t = raycastAABB(origin, dir, da, closestDist);
    if (t !== null && t < closestDist) {
      closestDist = t;
      hit = true;
      hitZone = 'world';
      hitUnitId = null;
      hitColliderId = null;
      hitDoorId = doors[i].id;
    }
  }

  // 3. Units
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u.alive || u.id === shooterId) continue;
    const res = raycastUnitCapsule(origin, dir, u, closestDist);
    if (res && res.distance < closestDist) {
      closestDist = res.distance;
      hit = true;
      hitZone = res.hitZone;
      hitUnitId = u.id;
      hitColliderId = null;
      hitDoorId = null;
    }
  }

  return {
    hit,
    distance: closestDist,
    point: {
      x: origin.x + dir.x * closestDist,
      y: origin.y + dir.y * closestDist,
      z: origin.z + dir.z * closestDist,
    },
    hitZone,
    unitId: hitUnitId,
    colliderId: hitColliderId,
    doorId: hitDoorId,
  };
}

/**
 * Checks clean 3D line-of-sight between two eye points (respects walls, waist-high cover if ray passes through it, and closed doors).
 */
export function hasLineOfSight(
  from: Vec3,
  to: Vec3,
  colliders: AABB[],
  doors: DoorState[]
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const dir: Vec3 = { x: dx / dist, y: dy / dist, z: dz / dist };
  const maxD = dist - 0.15;

  for (let i = 0; i < colliders.length; i++) {
    if (colliders[i].kind === 'glass') continue;
    const t = raycastAABB(from, dir, colliders[i], maxD);
    if (t !== null) return false;
  }
  for (let i = 0; i < doors.length; i++) {
    if (doors[i].doorMaterial === 'glass') continue;
    const da = getDoorAABB(doors[i]);
    if (!da) continue;
    const t = raycastAABB(from, dir, da, maxD);
    if (t !== null) return false;
  }
  return true;
}

/**
 * Finds the nearest unbreached soft (drywall) wall within range that is not occluded by a closer
 * solid wall or closed door. Used for the contextual [E] BREACH SOFT WALL prompt.
 */
export function raycastAimedSoftWall(
  origin: Vec3,
  dir: Vec3,
  maxRange: number,
  colliders: AABB[],
  doors: DoorState[]
): AABB | null {
  let bestSoft: AABB | null = null;
  let bestT = maxRange;
  let blockT = maxRange;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.breached) continue;
    const t = raycastAABB(origin, dir, c, maxRange);
    if (t === null) continue;
    if (c.kind === 'soft_wall') {
      if (t < bestT) {
        bestT = t;
        bestSoft = c;
      }
    } else if (c.blocksSight && t < blockT) {
      blockT = t;
    }
  }
  for (let i = 0; i < doors.length; i++) {
    const da = getDoorAABB(doors[i]);
    if (!da) continue;
    const t = raycastAABB(origin, dir, da, maxRange);
    if (t !== null && t < blockT) blockT = t;
  }
  return bestSoft && bestT <= blockT + 0.05 ? bestSoft : null;
}

/**
 * Finds the nearest door the commander is aiming at within interaction range.
 */
export function raycastAimedDoor(
  origin: Vec3,
  dir: Vec3,
  maxRange: number,
  colliders: AABB[],
  doors: DoorState[]
): DoorState | null {
  let worldDist = maxRange;
  for (let i = 0; i < colliders.length; i++) {
    const t = raycastAABB(origin, dir, colliders[i], worldDist);
    if (t !== null && t < worldDist) worldDist = t;
  }

  let bestDoor: DoorState | null = null;
  let bestDist = worldDist + 0.35;
  for (let i = 0; i < doors.length; i++) {
    const box = getDoorInteractionAABB(doors[i]);
    const t = raycastAABB(origin, dir, box, bestDist);
    if (t !== null && t < bestDist) {
      bestDist = t;
      bestDoor = doors[i];
    }
  }
  return bestDoor;
}

export function getUnitEyeHeight(unit: UnitState): number {
  const base = unit.stance === 'sliding' ? 0.88 : unit.crouching ? 1.0 : 1.56;
  return unit.position.y + base;
}

export function getUnitEyePos(unit: UnitState): Vec3 {
  return {
    x: unit.position.x,
    y: getUnitEyeHeight(unit),
    z: unit.position.z,
  };
}

/**
 * Detects a waist-high cover obstacle directly ahead of a unit (`< 1.05m`) and computes
 * a clear landing spot on the opposite side for crisp tactical Cover Vaulting.
 */
export function findVaultableCoverAhead(
  pos: Vec3,
  yaw: number,
  radius: number,
  colliders: AABB[],
  doors: DoorState[]
): Vec3 | null {
  const fwd = forwardFromYawPitch(yaw, 0);
  const probeOrigin: Vec3 = { x: pos.x, y: 0.65, z: pos.z };

  let closestCover: AABB | null = null;
  let closestT = 1.15;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.kind !== 'cover' || c.maxY > 1.38 || c.maxY < 0.45) continue;
    const t = raycastAABB(probeOrigin, fwd, c, closestT);
    if (t !== null && t < closestT) {
      closestT = t;
      closestCover = c;
    }
  }

  if (!closestCover) return null;

  // Step across the cover thickness to find a clear landing spot on the far side
  for (const dist of [1.75, 2.15, 2.55]) {
    const lx = pos.x + fwd.x * dist;
    const lz = pos.z + fwd.z * dist;
    // Ensure landing point is outside the cover box itself and clear of walls
    const insideCover =
      lx >= closestCover.minX - radius &&
      lx <= closestCover.maxX + radius &&
      lz >= closestCover.minZ - radius &&
      lz <= closestCover.maxZ + radius;
    if (!insideCover && isCircleClear(lx, lz, radius, colliders, doors, false)) {
      return { x: lx, y: 0, z: lz };
    }
  }
  return null;
}
