import { isCircleClear, resolveCircleWorldCollision } from './collision';
import { CQB_MAP } from './mapData';
import type { AABB, DoorState, LocationArchetype, MapData, RoomLabel, SpawnPoint, Vec2 } from './types';

export interface MapCatalogEntry {
  seed: number;
  code: string;
  name: string;
  archetype: LocationArchetype;
  subtitle: string;
}

export const MAP_CATALOG: MapCatalogEntry[] = [
  { seed: 404, code: 'M01', name: 'GRAND ATRIUM BANK', archetype: 'vault_bank', subtitle: 'Open Rotunda, Teller Cover & Rear Vault' },
  { seed: 101, code: 'M02', name: 'CARGO KILLHOUSE', archetype: 'dockside_warehouse', subtitle: 'Shipping Container Maze & Flank Alleys' },
  { seed: 207, code: 'M03', name: 'GLASS PENTHOUSE', archetype: 'penthouse_suite', subtitle: 'L-Lounge Glass Sightlines & Service Wing' },
  { seed: 512, code: 'M04', name: 'SUBURBAN SAFE HOUSE', archetype: 'roadside_motel', subtitle: 'Front Porch, Side Garage & Kitchen Loop' },
  { seed: 777, code: 'M05', name: 'FINANCIAL EXCHANGE', archetype: 'vault_bank', subtitle: 'Trading Floor Vault Variant' },
  { seed: 108, code: 'M06', name: 'TRIPLE-LANE MARKET', archetype: 'dockside_warehouse', subtitle: 'West Long Alley, Mid Window & East Catwalk' },
  { seed: 114, code: 'M07', name: 'DATA CENTER', archetype: 'penthouse_suite', subtitle: 'Cold-Aisle Server Labyrinth' },
  { seed: 121, code: 'M08', name: 'ART GALLERY', archetype: 'penthouse_suite', subtitle: 'Open Rotunda & Vault Wings' },
  { seed: 135, code: 'M09', name: 'NIGHTCLUB VIP', archetype: 'roadside_motel', subtitle: 'Neon Dancefloor & VIP Booths' },
  { seed: 149, code: 'M10', name: 'POLICE PRECINCT', archetype: 'roadside_motel', subtitle: 'Bullpen Courtyard & Lockup' },
  { seed: 162, code: 'M11', name: 'UNDERGROUND LAB', archetype: 'penthouse_suite', subtitle: 'Containment Aisles & Cleanroom' },
  { seed: 176, code: 'M12', name: 'CASINO FLOOR', archetype: 'roadside_motel', subtitle: 'High-Roller Pit & Cage Vault' },
  { seed: 188, code: 'M13', name: 'EMBASSY COMPOUND', archetype: 'vault_bank', subtitle: 'Fortified Chancery & Safe' },
  { seed: 215, code: 'M14', name: 'CARGO FREIGHTER', archetype: 'dockside_warehouse', subtitle: 'Bulkhead Hold & Bridge Office' },
  { seed: 229, code: 'M15', name: 'AIRPORT TERMINAL', archetype: 'dockside_warehouse', subtitle: 'Gate Concourse & Baggage Choke' },
  { seed: 244, code: 'M16', name: 'HOSPITAL WING', archetype: 'roadside_motel', subtitle: 'Triage Atrium & Pharmacy Vault' },
  { seed: 258, code: 'M17', name: 'COURTHOUSE', archetype: 'vault_bank', subtitle: 'Marble Lobby & Evidence Chambers' },
  { seed: 271, code: 'M18', name: 'ARMORED DEPOT', archetype: 'dockside_warehouse', subtitle: 'Bullion Yard & Dispatch Cage' },
  { seed: 286, code: 'M19', name: 'BIOTECH VAULT', archetype: 'penthouse_suite', subtitle: 'Cryo Corridors & Bio-Strongroom' },
  { seed: 303, code: 'M20', name: 'TRAIN YARD', archetype: 'dockside_warehouse', subtitle: 'Boxcar Alleys & Signal Shed' },
  { seed: 319, code: 'M21', name: 'LUXURY VILLA', archetype: 'penthouse_suite', subtitle: 'Gallery Salon & Panic Room' },
  { seed: 334, code: 'M22', name: 'MALL ATRIUM', archetype: 'penthouse_suite', subtitle: 'Concourse Kiosks & Jewelry Vault' },
  { seed: 351, code: 'M23', name: 'RADIO TOWER', archetype: 'dockside_warehouse', subtitle: 'Broadcast Floor & Relay Bunker' },
  { seed: 368, code: 'M24', name: 'BLACK SITE', archetype: 'vault_bank', subtitle: 'Kill-House Airlocks & Armory' },
  { seed: 389, code: 'M25', name: 'COLD STORAGE', archetype: 'dockside_warehouse', subtitle: 'Freezer Bays & Meatpacker Office' },
  { seed: 412, code: 'M26', name: 'SKYBRIDGE TERMINAL', archetype: 'penthouse_suite', subtitle: 'Elevated Glass Skywalk & Vault' },
  { seed: 438, code: 'M27', name: 'FEDERAL MINT', archetype: 'vault_bank', subtitle: 'Treasury Press & Bullion Cage' },
  { seed: 465, code: 'M28', name: 'ALPINE CHALET', archetype: 'roadside_motel', subtitle: 'Timber Lodge & Wine Cellar Safe' },
  { seed: 491, code: 'M29', name: 'UNDERGROUND BUNKER', archetype: 'vault_bank', subtitle: 'Blast Doors & Command Vault' },
  { seed: 527, code: 'M30', name: 'CARGO FREIGHTER B', archetype: 'dockside_warehouse', subtitle: 'Heavy Deck Hold & Bridge Lock' },
];

const WALL_H = 3.2;

function seededRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wall(id: string, x1: number, z1: number, x2: number, z2: number): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY: 0,
    maxY: WALL_H,
    minZ: Math.min(z1, z2),
    maxZ: Math.max(z1, z2),
    kind: 'wall',
    blocksSight: true,
    blocksMovement: true,
  };
}

function halfCover(id: string, x1: number, z1: number, x2: number, z2: number, h = 1.12): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY: 0,
    maxY: h,
    minZ: Math.min(z1, z2),
    maxZ: Math.max(z1, z2),
    kind: 'cover',
    blocksSight: false,
    blocksMovement: true,
    destructible: true,
    hp: 150,
    maxHp: 150,
  };
}

function pillarBlock(id: string, cx: number, cz: number, w: number, d: number, h = WALL_H): AABB {
  return {
    id,
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minY: 0,
    maxY: h,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    kind: 'pillar',
    blocksSight: true,
    blocksMovement: true,
  };
}

/**
 * Splits an existing straight wall collider into [solid | SOFT WALL | solid] so a 2.2m centered
 * drywall panel can be blown open mid-round (breach charge) without changing the rest of the wall.
 */
function softenWalls(
  colliders: AABB[],
  picks: Array<{ id: string; center: number; half?: number }>
): AABB[] {
  let out = colliders;
  for (const p of picks) {
    const src = out.find((c) => c.id === p.id);
    if (!src) continue;
    const half = p.half ?? 1.1;
    const alongX = src.maxX - src.minX >= src.maxZ - src.minZ;
    const lo = alongX ? src.minX : src.minZ;
    const hi = alongX ? src.maxX : src.maxZ;
    const a = Math.max(lo + 0.3, p.center - half);
    const b = Math.min(hi - 0.3, p.center + half);
    if (b - a < 1.2) continue;
    const mk = (id: string, s: number, e: number, kind: AABB['kind']): AABB => ({
      ...src,
      id,
      kind,
      breached: false,
      ...(alongX ? { minX: s, maxX: e } : { minZ: s, maxZ: e }),
    });
    const pieces: AABB[] = [];
    if (a - lo > 0.05) pieces.push(mk(`${p.id}_a`, lo, a, src.kind));
    pieces.push(mk(`soft_${p.id}`, a, b, 'soft_wall'));
    if (hi - b > 0.05) pieces.push(mk(`${p.id}_b`, b, hi, src.kind));
    out = [...out.filter((c) => c.id !== p.id), ...pieces];
  }
  return out;
}

function perimeter(id: string, x1: number, z1: number, x2: number, z2: number): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY: 0,
    maxY: 2.6,
    minZ: Math.min(z1, z2),
    maxZ: Math.max(z1, z2),
    kind: 'perimeter',
    blocksSight: true,
    blocksMovement: true,
  };
}

function makeDoor(
  id: string,
  label: string,
  centerX: number,
  centerZ: number,
  width: number,
  axis: 'horizontal' | 'vertical',
  swingDir: 1 | -1,
  isExterior: boolean,
  doorMaterial?: 'glass' | 'wood' | 'metal'
): Omit<DoorState, 'isOpen' | 'openFraction' | 'breached'> {
  const half = width / 2;
  const hingePos: Vec2 =
    axis === 'horizontal' ? { x: centerX - half, z: centerZ } : { x: centerX, z: centerZ - half };
  const offsetOut = 1.25;
  const offsetSide = half + 0.55;
  const breachDepth = 2.2;
  const breachFan = half + 1.1;

  const stackAnchors =
    axis === 'horizontal'
      ? {
          sideA: [
            { x: centerX - offsetSide, z: centerZ + offsetOut },
            { x: centerX + offsetSide, z: centerZ + offsetOut },
          ] as [Vec2, Vec2],
          sideB: [
            { x: centerX - offsetSide, z: centerZ - offsetOut },
            { x: centerX + offsetSide, z: centerZ - offsetOut },
          ] as [Vec2, Vec2],
          breachInsideA: [
            { x: centerX - breachFan, z: centerZ - breachDepth },
            { x: centerX + breachFan, z: centerZ - breachDepth },
          ] as [Vec2, Vec2],
          breachInsideB: [
            { x: centerX - breachFan, z: centerZ + breachDepth },
            { x: centerX + breachFan, z: centerZ + breachDepth },
          ] as [Vec2, Vec2],
        }
      : {
          sideA: [
            { x: centerX - offsetOut, z: centerZ - offsetSide },
            { x: centerX - offsetOut, z: centerZ + offsetSide },
          ] as [Vec2, Vec2],
          sideB: [
            { x: centerX + offsetOut, z: centerZ - offsetSide },
            { x: centerX + offsetOut, z: centerZ + offsetSide },
          ] as [Vec2, Vec2],
          breachInsideA: [
            { x: centerX + breachDepth, z: centerZ - breachFan },
            { x: centerX + breachDepth, z: centerZ + breachFan },
          ] as [Vec2, Vec2],
          breachInsideB: [
            { x: centerX - breachDepth, z: centerZ - breachFan },
            { x: centerX - breachDepth, z: centerZ + breachFan },
          ] as [Vec2, Vec2],
        };

  const resolvedMaterial: 'glass' | 'wood' | 'metal' =
    doorMaterial ??
    (isExterior && (id === 'door_main' || id === 'door_main_e')
      ? 'glass'
      : id.includes('vault') ||
          id.includes('sec') ||
          id.includes('rear') ||
          id.includes('side') ||
          id.includes('airlock') ||
          id.includes('core') ||
          id.includes('cage') ||
          /VAULT|SECURITY|REAR|SERVICE|EXIT|HATCH|LOCK|ARMORY|SERVER/i.test(label)
        ? 'metal'
        : 'wood');

  return {
    id,
    label,
    hingePos,
    centerPos: { x: centerX, z: centerZ },
    width,
    height: 2.5,
    thickness: 0.14,
    axis,
    swingDir,
    isExterior,
    doorMaterial: resolvedMaterial,
    hp: resolvedMaterial === 'glass' ? 25 : undefined,
    stackAnchors,
  };
}

/**
 * Guarantees every door stack-up anchor and breach fan-out spot sits in unobstructed floor space,
 * pulling anchors gently inward toward the doorway center if a nearby perpendicular wall or crate
 * would otherwise overlap the nominal offset.
 */
function sanitizeDoors(
  doors: Omit<DoorState, 'isOpen' | 'openFraction' | 'breached'>[],
  colliders: AABB[]
): Omit<DoorState, 'isOpen' | 'openFraction' | 'breached'>[] {
  const clearPt = (pt: Vec2, anchorOrigin: Vec2): Vec2 => {
    if (isCircleClear(pt.x, pt.z, 0.42, colliders, [], true)) return pt;
    for (const blend of [0.22, 0.42, 0.62, 0.8]) {
      const tx = pt.x + (anchorOrigin.x - pt.x) * blend;
      const tz = pt.z + (anchorOrigin.z - pt.z) * blend;
      if (isCircleClear(tx, tz, 0.42, colliders, [], true)) {
        return { x: Number(tx.toFixed(2)), z: Number(tz.toFixed(2)) };
      }
    }
    const resolved = resolveCircleWorldCollision(pt, 0.44, colliders, []);
    return { x: Number(resolved.x.toFixed(2)), z: Number(resolved.z.toFixed(2)) };
  };

  return doors.map((d) => {
    const cx = d.centerPos.x;
    const cz = d.centerPos.z;
    const inA: Vec2 =
      d.axis === 'horizontal' ? { x: cx, z: cz - 1.5 } : { x: cx + 1.5, z: cz };
    const inB: Vec2 =
      d.axis === 'horizontal' ? { x: cx, z: cz + 1.5 } : { x: cx - 1.5, z: cz };
    const outA: Vec2 =
      d.axis === 'horizontal' ? { x: cx, z: cz + 1.15 } : { x: cx - 1.15, z: cz };
    const outB: Vec2 =
      d.axis === 'horizontal' ? { x: cx, z: cz - 1.15 } : { x: cx + 1.15, z: cz };

    return {
      ...d,
      stackAnchors: {
        sideA: [
          clearPt(d.stackAnchors.sideA[0], outA),
          clearPt(d.stackAnchors.sideA[1], outA),
        ] as [Vec2, Vec2],
        sideB: [
          clearPt(d.stackAnchors.sideB[0], outB),
          clearPt(d.stackAnchors.sideB[1], outB),
        ] as [Vec2, Vec2],
        breachInsideA: [
          clearPt(d.stackAnchors.breachInsideA[0], inA),
          clearPt(d.stackAnchors.breachInsideA[1], inA),
        ] as [Vec2, Vec2],
        breachInsideB: [
          clearPt(d.stackAnchors.breachInsideB[0], inB),
          clearPt(d.stackAnchors.breachInsideB[1], inB),
        ] as [Vec2, Vec2],
      },
    };
  });
}

/** Ensures a spawn point never clips any collider or closed door. */
function clearSpawnPoint(
  s: SpawnPoint,
  colliders: AABB[],
  doors: Omit<DoorState, 'isOpen' | 'openFraction' | 'breached'>[]
): SpawnPoint {
  const closedDoors: DoorState[] = doors.map((d) => ({
    ...d,
    isOpen: false,
    openFraction: 0,
    breached: false,
  }));
  if (isCircleClear(s.x, s.z, 0.42, colliders, closedDoors, false)) return s;
  for (const r of [0.6, 1.1, 1.6, 2.2]) {
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      const nx = s.x + Math.cos(ang) * r;
      const nz = s.z + Math.sin(ang) * r;
      if (isCircleClear(nx, nz, 0.42, colliders, closedDoors, false)) {
        return { ...s, x: Number(nx.toFixed(2)), z: Number(nz.toFixed(2)) };
      }
    }
  }
  const res = resolveCircleWorldCollision({ x: s.x, z: s.z }, 0.45, colliders, closedDoors);
  return { ...s, x: Number(res.x.toFixed(2)), z: Number(res.z.toFixed(2)) };
}

function sanitizeMapSpawns(map: MapData): MapData {
  const c = map.colliders;
  const d = map.doors;
  const objClear = clearSpawnPoint({ x: map.objectiveSpawn.x, z: map.objectiveSpawn.z, yaw: 0 }, c, d);
  return {
    ...map,
    objectiveSpawn: { x: objClear.x, y: map.objectiveSpawn.y, z: objClear.z },
    attackerSpawns: map.attackerSpawns.map((s) => clearSpawnPoint(s, c, d)),
    defenderSpawns: map.defenderSpawns.map((s) => clearSpawnPoint(s, c, d)),
    normieSpawns: (map.normieSpawns ?? []).map((s) => clearSpawnPoint(s, c, d)),
    reinforcementSpawns: map.reinforcementSpawns.map((s) => clearSpawnPoint(s, c, d)),
    vipSpawn: clearSpawnPoint(map.vipSpawn, c, d),
  };
}

function basePerimeterAndVan(): AABB[] {
  return [
    perimeter('perim_s', -20.4, 20.0, 20.4, 20.4),
    perimeter('perim_w', -20.4, -20.4, -20.0, 20.4),
    perimeter('perim_e', 20.0, -20.4, 20.4, 20.4),
    perimeter('perim_n_west', -20.4, -20.4, 11.4, -20.0),
    perimeter('perim_nw_cut', -20.0, -11.2, -15.0, -10.8),
    perimeter('perim_east_gate', 15.0, -4.2, 20.0, -3.8),
    perimeter('perim_alley_w', 3.6, -20.0, 4.0, -11.0),
    {
      id: 'getaway_van_hull',
      minX: 15.2,
      maxX: 18.0,
      minY: 0,
      maxY: 2.1,
      minZ: -18.4,
      maxZ: -13.6,
      kind: 'van',
      blocksSight: true,
      blocksMovement: true,
    },
  ];
}

/**
 * Floorplan 2: DOCKSIDE CARGO WAREHOUSE
 * Wide shipping-container lanes, dual roll-up bay doors, foreman office, and north pier exit.
 */
function buildDocksideWarehouse(seed: number, rand: () => number, variantIdx = 0): MapData {
  const shift = rand() > 0.5 ? 1 : -1;
  const colliders: AABB[] = [
    ...basePerimeterAndVan(),
    wall('wh_s_1', -15, 10.8, -7.2, 11.2),
    wall('wh_s_2', -4.8, 10.8, 4.8, 11.2),
    wall('wh_s_3', 7.2, 10.8, 15, 11.2),
    wall('wh_w_1', -15.2, -11, -14.8, -2.5),
    wall('wh_w_2', -15.2, -0.7, -14.8, 11),
    wall('wh_e', 14.8, -11, 15.2, 11),
    wall('wh_n_1', -15, -11.2, 9.2, -10.8),
    wall('wh_n_2', 10.8, -11.2, 15, -10.8),

    // Foreman Office (North-West corner) overlooking main cargo bay through half-walls
    wall('wh_off_e1', -5.2, -11, -4.8, -7.8),
    halfCover('wh_off_e2', -5.2, -7.8, -4.8, -4.2, 1.1),
    wall('wh_off_s1', -15, -4.2, -10.8, -3.8),
    wall('wh_off_s2', -9.2, -4.2, -4.8, -3.8),

    // Shipping containers (variant offsets for Cargo Freighter / Train Yard / Cold Storage)
    pillarBlock('wh_cont_1', variantIdx === 1 ? -9.2 : -8.0, 3.2, 2.4, 5.8, 2.6),
    pillarBlock('wh_cont_2', (variantIdx === 2 ? 1.4 : 0.2) * shift, 1.0, 2.6, 5.5, 2.6),
    pillarBlock('wh_cont_3', variantIdx === 1 ? 7.4 : 8.5, 2.4, 2.4, 5.6, 2.6),
    pillarBlock('wh_cont_4', 3.4, -6.4, 5.4, 2.2, 2.6),

    // Vaultable low cargo pallets & staging barriers
    halfCover('wh_pal_1', -4.2, 6.2, -1.4, 7.2, 1.08),
    halfCover('wh_pal_2', 3.8, 6.8, 6.6, 7.8, 1.08),
    halfCover('wh_pal_3', -4.2, -2.8, -1.2, -1.8, 1.08),
    halfCover('wh_pal_4', 9.2, -4.4, 12.2, -3.4, 1.08),
    halfCover('wh_pal_5', -3.0, -9.6, -0.4, -8.8, 1.06),
    halfCover('wh_pal_6', 10.8, 6.2, 13.0, 7.2, 1.06),
    halfCover('wh_stage_w', -8.5, 14.2, -3.5, 14.9, 1.05),
    halfCover('wh_stage_e', 3.5, 14.2, 8.5, 14.9, 1.05),
  ];

  const finalColliders = softenWalls(colliders, [
    { id: 'wh_off_s2', center: -7.0 },
    { id: 'wh_off_s1', center: -12.9, half: 1.0 },
    { id: 'wh_off_e1', center: -9.4, half: 1.0 },
  ]);

  const doors = sanitizeDoors(
    [
      makeDoor('door_main', 'BAY DOOR WEST', -6.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_main_e', 'BAY DOOR EAST', 6.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_side', 'PIER ACCESS', -15.0, -1.6, 1.8, 'vertical', 1, true),
      makeDoor('door_foreman', 'FOREMAN OFFICE', -10.0, -4.0, 1.6, 'horizontal', -1, false),
      makeDoor('door_rear', 'DOCK EXIT', 10.0, -11.0, 1.6, 'horizontal', -1, true),
    ],
    finalColliders
  );

  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `DOCKSIDE WAREHOUSE #${seed}`,
    seed,
    archetype: 'dockside_warehouse',
    variantName: 'DOCKSIDE CARGO WAREHOUSE',
    colliders: finalColliders,
    doors,
    objectiveSpawn: variantIdx === 2 ? { x: 11.2, y: 0.45, z: -7.6 } : { x: -10.5, y: 0.45, z: -7.8 },
    normieSpawns: [
      { x: -12.0, z: 6.0, yaw: 0 },
      { x: -4.0, z: 3.0, yaw: 0 },
      { x: 4.5, z: 8.8, yaw: 0 },
      { x: 12.0, z: 2.0, yaw: 0 },
      { x: -8.0, z: -8.5, yaw: 0 },
    ],
    defenderSpawns: [
      { x: -3.2, z: 5.0, yaw: Math.PI, holdYaw: Math.PI },
      { x: 5.0, z: 5.2, yaw: Math.PI, holdYaw: Math.PI },
      { x: -7.5, z: -7.2, yaw: -Math.PI / 2, holdYaw: -Math.PI / 2 },
      { x: 9.8, z: -6.2, yaw: Math.PI * 0.75, holdYaw: Math.PI * 0.75 },
      { x: -1.6, z: -7.2, yaw: Math.PI, holdYaw: Math.PI },
      { x: 11.8, z: 4.0, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    ],
    roomLabels: [
      { id: 'r1', name: 'LOADING YARD', x: 0, z: 16.5 },
      { id: 'r2', name: 'WEST CARGO LANE', x: -11.2, z: 4.0 },
      { id: 'r3', name: 'CENTRAL CONTAINER BAY', x: 0, z: 2.5 },
      { id: 'r4', name: 'EAST SHIPPING BAY', x: 11.5, z: 2.5 },
      { id: 'r5', name: 'FOREMAN OFFICE', x: -10.0, z: -7.6 },
      { id: 'r6', name: 'NORTH PIER EXIT', x: 10.0, z: -8.2 },
    ],
  });
}

/**
 * Floorplan 3: PENTHOUSE OFFICE SUITE
 * Central conference glass atrium, twin executive wings, server strongroom, and 4 soft walls.
 */
function buildPenthouseSuite(seed: number, rand: () => number, variantIdx = 0): MapData {
  const vaultEast = rand() > 0.5 || variantIdx === 1;
  const colliders: AABB[] = [
    ...basePerimeterAndVan(),
    wall('ph_s_1', -15, 10.8, -1.2, 11.2),
    wall('ph_s_2', 1.2, 10.8, 15, 11.2),
    wall('ph_w_1', -15.2, -11, -14.8, 3.2),
    wall('ph_w_2', -15.2, 4.8, -14.8, 11),
    wall('ph_e', 14.8, -11, 15.2, 11),
    wall('ph_n_1', -15, -11.2, 9.2, -10.8),
    wall('ph_n_2', 10.8, -11.2, 15, -10.8),

    // Twin side wing walls (X = -6 and X = +6)
    wall('ph_w_wing1', -6.2, -11, -5.8, -6.8),
    wall('ph_w_wing2', -6.2, -5.2, -5.8, 2.2),
    wall('ph_w_wing3', -6.2, 3.8, -5.8, 11),

    wall('ph_e_wing1', 5.8, -11, 6.2, -6.8),
    wall('ph_e_wing2', 5.8, -5.2, 6.2, 2.2),
    wall('ph_e_wing3', 5.8, 3.8, 6.2, 11),

    // Cross dividers creating 4 corner suites + central glass conference atrium
    wall('ph_mid_w', -15, -1.2, -6.2, -0.8),
    wall('ph_mid_e', 6.2, -1.2, 15, -0.8),

    // Central Conference Atrium (waist-high vaultable glass partitions & sleek boardroom table!)
    halfCover('ph_conf_table', -2.6, -1.2, 2.6, -0.1, 1.04),
    halfCover('ph_conf_s', -3.4, 5.2, 3.4, 5.9, 1.12),
    halfCover('ph_conf_n', -3.4, -6.8, 3.4, -6.1, 1.12),

    // Executive desks inside suites (vaultable!)
    halfCover('ph_desk_sw', -11.8, 4.8, -9.2, 5.8, 1.08),
    halfCover('ph_desk_se', 9.2, 4.8, 11.8, 5.8, 1.08),
    halfCover('ph_desk_nw', -11.8, -6.8, -9.2, -5.8, 1.08),
    halfCover('ph_desk_ne', 9.2, -5.2, 11.8, -4.2, 1.08),
    halfCover('ph_stage_1', -6.0, 14.2, -2.0, 14.9, 1.05),
    halfCover('ph_stage_2', 2.0, 14.2, 6.0, 14.9, 1.05),
  ];

  if (variantIdx === 1) {
    // Art Gallery / Mall Atrium extra display pedestals
    colliders.push(
      pillarBlock('ph_gal_p1', -3.0, 2.4, 1.4, 1.4, WALL_H),
      pillarBlock('ph_gal_p2', 3.0, 2.4, 1.4, 1.4, WALL_H)
    );
  } else if (variantIdx === 2) {
    // Luxury Villa flanking atrium lounges
    colliders.push(
      halfCover('ph_vil_c1', -3.8, -3.8, -1.6, -2.8, 1.02),
      halfCover('ph_vil_c2', 1.6, -3.8, 3.8, -2.8, 1.02)
    );
  }

  const finalColliders = softenWalls(colliders, [
    { id: 'ph_mid_w', center: -10.6 },
    { id: 'ph_mid_e', center: 10.6 },
    { id: 'ph_w_wing2', center: -3.2, half: 1.0 },
    { id: 'ph_e_wing2', center: -3.2, half: 1.0 },
  ]);

  const doors = sanitizeDoors(
    [
      makeDoor('door_main', 'ELEVATOR LOBBY', 0.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_side', 'FIRE STAIRS', -15.0, 4.0, 1.6, 'vertical', 1, true),
      makeDoor('door_sw', 'WEST SUITE', -6.0, 3.0, 1.6, 'vertical', -1, false),
      makeDoor('door_se', 'EAST SUITE', 6.0, 3.0, 1.6, 'vertical', 1, false),
      makeDoor('door_nw', 'SERVER VAULT', -6.0, -6.0, 1.6, 'vertical', -1, false),
      makeDoor('door_ne', 'EXEC EXIT', 6.0, -6.0, 1.6, 'vertical', 1, false),
      makeDoor('door_rear', 'HELIPAD / ALLEY', 10.0, -11.0, 1.6, 'horizontal', -1, true),
    ],
    finalColliders
  );

  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `PENTHOUSE SUITE #${seed}`,
    seed,
    archetype: 'penthouse_suite',
    variantName: 'CORPORATE PENTHOUSE SUITE',
    colliders: finalColliders,
    doors,
    normieSpawns: [
      { x: 0.0, z: 3.2, yaw: 0 },
      { x: -10.5, z: 8.0, yaw: 0 },
      { x: 10.5, z: 8.0, yaw: 0 },
      { x: 0.0, z: -4.2, yaw: 0 },
      { x: -10.5, z: -3.0, yaw: 0 },
    ],
    objectiveSpawn: vaultEast ? { x: 0.0, y: 0.45, z: -8.6 } : { x: -10.5, y: 0.45, z: -8.5 },
    defenderSpawns: [
      { x: 0.0, z: 3.4, yaw: Math.PI, holdYaw: Math.PI },
      { x: -9.8, z: 2.2, yaw: -Math.PI / 2, holdYaw: -Math.PI / 2 },
      { x: 9.8, z: 2.2, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
      { x: -10.5, z: -4.2, yaw: -Math.PI / 2, holdYaw: -Math.PI / 2 },
      { x: 0.0, z: -8.2, yaw: Math.PI, holdYaw: Math.PI },
      { x: 10.5, z: -7.5, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    ],
    roomLabels: [
      { id: 'r1', name: 'SOUTH TERRACE', x: 0, z: 16.5 },
      { id: 'r2', name: 'CONFERENCE ATRIUM', x: 0, z: -0.5 },
      { id: 'r3', name: 'WEST EXEC WING', x: -10.5, z: 3.0 },
      { id: 'r4', name: 'EAST EXEC WING', x: 10.5, z: 3.0 },
      { id: 'r5', name: 'SERVER VAULT', x: -10.5, z: -6.2 },
      { id: 'r6', name: 'NORTH EXIT SUITE', x: 10.5, z: -6.2 },
    ],
  });
}

/**
 * Floorplan 4: ROADSIDE MOTEL & COURTYARD
 * U-shaped motel courtyard with twin vaultable planters, 4 soft walls, and manager strongroom.
 */
function buildRoadsideMotel(seed: number, variantIdx = 0): MapData {
  const colliders: AABB[] = [
    ...basePerimeterAndVan(),
    wall('mt_s_w', -15, 10.8, -4.5, 11.2),
    wall('mt_s_e', 4.5, 10.8, 15, 11.2),
    wall('mt_w_1', -15.2, -11, -14.8, 0.2),
    wall('mt_w_2', -15.2, 1.8, -14.8, 11),
    wall('mt_e', 14.8, -11, 15.2, 11),
    wall('mt_n_1', -15, -11.2, 9.2, -10.8),
    wall('mt_n_2', 10.8, -11.2, 15, -10.8),

    // West Motel Rooms (X [-15, -7], Z [-2, 11])
    wall('mt_rm_w1', -7.2, 7.0, -6.8, 11),
    wall('mt_rm_w2', -7.2, -2.0, -6.8, 5.4),
    wall('mt_rm_w_mid', -15, 3.8, -7.2, 4.2),

    // East Motel Rooms (X [7, 15], Z [-2, 11])
    wall('mt_rm_e1', 6.8, 7.0, 7.2, 11),
    wall('mt_rm_e2', 6.8, -2.0, 7.2, 5.4),
    wall('mt_rm_e_mid', 7.2, 3.8, 15, 4.2),

    // North Manager Office & Safe Room (Z = -2.2 wall across compound)
    wall('mt_nwing_1', -15, -2.2, -2.0, -1.8),
    wall('mt_nwing_2', 0.0, -2.2, 8.2, -1.8),
    wall('mt_nwing_3', 10.0, -2.2, 15, -1.8),
    wall('mt_safe_div', 4.8, -11, 5.2, -7.2),
    wall('mt_safe_div2', 4.8, -5.6, 5.2, -2.2),

    // Courtyard twin vaultable low pool planters & room cover!
    halfCover('mt_pool_n', -2.8, 2.0, 2.8, 3.0, 1.02),
    halfCover('mt_pool_s', -2.8, 5.6, 2.8, 6.6, 1.02),
    halfCover('mt_car_1', -4.2, 13.8, -0.8, 14.8, 1.15),
    halfCover('mt_car_2', 2.4, 13.8, 5.8, 14.8, 1.15),
    halfCover('mt_desk_n', -8.8, -6.8, -4.6, -5.8, 1.1),
    halfCover('mt_bed_w', -13.2, 8.8, -10.8, 9.8, 0.92),
    halfCover('mt_bed_e', 10.8, 8.8, 13.2, 9.8, 0.92),
    halfCover('mt_crate_ne', 11.4, -7.8, 13.4, -6.6, 1.08),
  ];

  if (variantIdx === 1) {
    // Precinct / Hospital central triage kiosk pillar
    colliders.push(pillarBlock('mt_var_kiosk', 0.0, 4.3, 1.6, 1.2, WALL_H));
  }

  const finalColliders = softenWalls(colliders, [
    { id: 'mt_nwing_1', center: -8.5 },
    { id: 'mt_nwing_2', center: 4.1 },
    { id: 'mt_rm_w_mid', center: -11.0 },
    { id: 'mt_rm_e_mid', center: 11.0 },
  ]);

  const doors = sanitizeDoors(
    [
      makeDoor('door_main', 'WEST ROOM 101', -7.0, 6.2, 1.6, 'vertical', -1, false),
      makeDoor('door_east_rm', 'EAST ROOM 102', 7.0, 6.2, 1.6, 'vertical', 1, false),
      makeDoor('door_side', 'SIDE ALLEY', -15.0, 1.0, 1.6, 'vertical', 1, true),
      makeDoor('door_vault_s', 'MANAGER OFFICE', -1.0, -2.0, 2.0, 'horizontal', -1, false),
      makeDoor('door_vault_e', 'BACK HALL', 5.0, -6.4, 1.6, 'vertical', 1, false),
      makeDoor('door_rear', 'MOTEL REAR EXIT', 10.0, -11.0, 1.6, 'horizontal', -1, true),
    ],
    finalColliders
  );

  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `ROADSIDE MOTEL #${seed}`,
    seed,
    archetype: 'roadside_motel',
    variantName: 'ROADSIDE MOTEL & COURTYARD',
    colliders: finalColliders,
    doors,
    normieSpawns: [
      { x: -11.0, z: 7.4, yaw: 0 },
      { x: 11.0, z: 7.4, yaw: 0 },
      { x: 0.0, z: 0.2, yaw: 0 },
      { x: -6.5, z: -9.0, yaw: 0 },
      { x: 9.5, z: -6.0, yaw: 0 },
    ],
    objectiveSpawn: { x: -10.2, y: 0.45, z: -8.2 },
    defenderSpawns: [
      { x: 0.0, z: 0.5, yaw: Math.PI, holdYaw: Math.PI },
      { x: -10.5, z: 7.2, yaw: -Math.PI / 2, holdYaw: -Math.PI / 2 },
      { x: 10.5, z: 7.2, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
      { x: -5.5, z: -7.5, yaw: Math.PI, holdYaw: Math.PI },
      { x: 9.5, z: -6.8, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    ],
    roomLabels: [
      { id: 'r1', name: 'MOTEL PARKING LOT', x: 0, z: 16.5 },
      { id: 'r2', name: 'CENTRAL COURTYARD', x: 0, z: 4.3 },
      { id: 'r3', name: 'WEST ROOMS', x: -11.0, z: 7.2 },
      { id: 'r4', name: 'EAST ROOMS', x: 11.0, z: 7.2 },
      { id: 'r5', name: 'MANAGER SAFE ROOM', x: -6.0, z: -7.0 },
      { id: 'r6', name: 'REAR EXIT HALL', x: 10.0, z: -7.0 },
    ],
  });
}

/**
 * Floorplan 5: SUBWAY CONCOURSE / AIRPORT TERMINAL / RADIO TOWER
 * Twin transit platforms running East-West with fare-gate turnstile pillars, central ticket island,
 * and North Dispatch Control Booth with 4 soft breach walls.
 */
function buildSubwayConcourse(seed: number, variantIdx = 0): MapData {
  const colliders: AABB[] = [
    ...basePerimeterAndVan(),
    // Outer shell with twin wide south concourse entries
    wall('sub_s_1', -15, 10.8, -5.2, 11.2),
    wall('sub_s_2', -2.8, 10.8, 2.8, 11.2),
    wall('sub_s_3', 5.2, 10.8, 15, 11.2),
    wall('sub_w_1', -15.2, -11, -14.8, 1.2),
    wall('sub_w_2', -15.2, 2.8, -14.8, 11),
    wall('sub_e', 14.8, -11, 15.2, 11),
    wall('sub_n_1', -15, -11.2, 9.2, -10.8),
    wall('sub_n_2', 10.8, -11.2, 15, -10.8),

    // North Control Concourse divider (Z = -4.0) with West & East doors + central soft breach
    wall('sub_n_div1', -15, -4.2, -9.8, -3.8),
    wall('sub_n_div2', -8.2, -4.2, 4.2, -3.8),
    wall('sub_n_div3', 5.8, -4.2, 15, -3.8),
    // Control Booth inner divider (X = 1.0, Z [-11, -4])
    wall('sub_booth_div1', 0.8, -11, 1.2, -8.2),
    wall('sub_booth_div2', 0.8, -6.6, 1.2, -4.2),

    // Concourse structural support columns (long crossfire lanes!)
    pillarBlock('sub_col_1', -9.0, 5.0, 1.4, 1.4, WALL_H),
    pillarBlock('sub_col_2', -3.0, 5.0, 1.4, 1.4, WALL_H),
    pillarBlock('sub_col_3', 3.0, 5.0, 1.4, 1.4, WALL_H),
    pillarBlock('sub_col_4', 9.0, 5.0, 1.4, 1.4, WALL_H),
    pillarBlock('sub_col_5', -9.0, -0.5, 1.4, 1.4, WALL_H),
    pillarBlock('sub_col_6', 9.0, -0.5, 1.4, 1.4, WALL_H),

    // Central Ticket Island & vaultable fare-gate benches
    halfCover('sub_kiosk_s', -3.8, 0.8, 3.8, 1.8, 1.12),
    halfCover('sub_kiosk_n', -3.8, -1.6, 3.8, -0.8, 1.12),
    halfCover('sub_bench_w', -13.0, 7.2, -10.6, 8.2, 0.98),
    halfCover('sub_bench_e', 10.6, 7.2, 13.0, 8.2, 0.98),
    halfCover('sub_ctrl_desk', -6.8, -8.2, -2.6, -7.2, 1.1),
    halfCover('sub_stage_w', -8.0, 14.2, -3.5, 14.9, 1.05),
    halfCover('sub_stage_e', 3.5, 14.2, 8.0, 14.9, 1.05),
  ];

  if (variantIdx === 1) {
    // Airport Terminal baggage scanner cover
    colliders.push(
      halfCover('sub_bag_1', -7.2, 2.2, -4.8, 3.2, 1.08),
      halfCover('sub_bag_2', 4.8, 2.2, 7.2, 3.2, 1.08)
    );
  }

  const finalColliders = softenWalls(colliders, [
    { id: 'sub_n_div2', center: -2.0 },
    { id: 'sub_n_div3', center: 10.4 },
    { id: 'sub_booth_div1', center: -9.6, half: 0.95 },
  ]);

  const doors = sanitizeDoors(
    [
      makeDoor('door_main', 'WEST TURNSTILES', -4.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_main_e', 'EAST TURNSTILES', 4.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_side', 'SERVICE TUNNEL', -15.0, 2.0, 1.6, 'vertical', 1, true),
      makeDoor('door_ctrl_w', 'DISPATCH WEST', -9.0, -4.0, 1.6, 'horizontal', -1, false),
      makeDoor('door_ctrl_e', 'PLATFORM NORTH', 5.0, -4.0, 1.6, 'horizontal', -1, false),
      makeDoor('door_booth', 'CONTROL VAULT', 1.0, -7.4, 1.6, 'vertical', -1, false),
      makeDoor('door_rear', 'NORTH STAIRWELL', 10.0, -11.0, 1.6, 'horizontal', -1, true),
    ],
    finalColliders
  );

  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `SUBWAY CONCOURSE #${seed}`,
    seed,
    archetype: 'dockside_warehouse',
    variantName: 'SUBWAY TRANSIT CONCOURSE',
    colliders: finalColliders,
    doors,
    objectiveSpawn: { x: -4.8, y: 0.45, z: -9.2 },
    normieSpawns: [
      { x: -6.0, z: 7.5, yaw: 0 },
      { x: 6.0, z: 7.5, yaw: 0 },
      { x: 0.0, z: 3.0, yaw: 0 },
      { x: -11.5, z: -1.8, yaw: 0 },
      { x: 7.5, z: -7.5, yaw: 0 },
    ],
    defenderSpawns: [
      { x: 0.0, z: 2.8, yaw: Math.PI, holdYaw: Math.PI },
      { x: -6.2, z: 1.5, yaw: Math.PI, holdYaw: Math.PI },
      { x: 6.2, z: 1.5, yaw: Math.PI, holdYaw: Math.PI },
      { x: -5.0, z: -6.2, yaw: Math.PI, holdYaw: Math.PI },
      { x: 5.5, z: -7.2, yaw: Math.PI * 0.75, holdYaw: Math.PI * 0.75 },
      { x: 11.8, z: 2.0, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    ],
    roomLabels: [
      { id: 'r1', name: 'STREET PLAZA', x: 0, z: 16.5 },
      { id: 'r2', name: 'FARE CONCOURSE', x: 0, z: 7.2 },
      { id: 'r3', name: 'CENTRAL PLATFORM', x: 0, z: 0.2 },
      { id: 'r4', name: 'DISPATCH CONTROL', x: -6.5, z: -7.6 },
      { id: 'r5', name: 'NORTH EXIT HALL', x: 8.5, z: -7.6 },
    ],
  });
}

/**
 * Floorplan 6: DATA CENTER / UNDERGROUND LAB / BIOTECH VAULT
 * 3 parallel server-rack / containment aisles with tight CQB cross-corridors,
 * reinforced North core vault, and 4 drywall bypass partitions.
 */
function buildDataCenter(seed: number, variantIdx = 0): MapData {
  const colliders: AABB[] = [
    ...basePerimeterAndVan(),
    wall('dc_s_1', -15, 10.8, -1.2, 11.2),
    wall('dc_s_2', 1.2, 10.8, 15, 11.2),
    wall('dc_w_1', -15.2, -11, -14.8, -1.8),
    wall('dc_w_2', -15.2, -0.2, -14.8, 11),
    wall('dc_e', 14.8, -11, 15.2, 11),
    wall('dc_n_1', -15, -11.2, 9.2, -10.8),
    wall('dc_n_2', 10.8, -11.2, 15, -10.8),

    // Entry Security Airlock (Z = 5.5) with center door, west open security archway & east soft wall
    wall('dc_air_1', -15, 5.3, -8.2, 5.7),
    wall('dc_air_1b', -5.8, 5.3, -1.0, 5.7),
    wall('dc_air_2', 1.0, 5.3, 15, 5.7),

    // Parallel Server Rack Banks (creating 4 crisp north-south CQB lanes!)
    pillarBlock('dc_rack_1', -10.2, 0.5, 2.0, 5.6, 2.5),
    pillarBlock('dc_rack_2', -3.6, 0.5, 2.0, 5.6, 2.5),
    pillarBlock('dc_rack_3', 3.6, 0.5, 2.0, 5.6, 2.5),
    pillarBlock('dc_rack_4', 10.2, 0.5, 2.0, 5.6, 2.5),

    // North Core Strongroom wall (Z = -5.0)
    wall('dc_core_1', -15, -5.2, -6.8, -4.8),
    wall('dc_core_2', -5.2, -5.2, 5.2, -4.8),
    wall('dc_core_3', 6.8, -5.2, 15, -4.8),
    wall('dc_core_div1', 2.8, -11, 3.2, -8.8),
    wall('dc_core_div2', 2.8, -7.2, 3.2, -5.2),

    // Vaultable terminal consoles & staging barriers
    halfCover('dc_desk_lobby', -3.2, 7.6, 3.2, 8.4, 1.08),
    halfCover('dc_term_w', -7.8, 0.0, -5.8, 1.0, 1.08),
    halfCover('dc_term_c', -1.2, -2.6, 1.2, -1.6, 1.08),
    halfCover('dc_term_e', 5.8, 0.0, 7.8, 1.0, 1.08),
    halfCover('dc_core_console', -10.5, -8.2, -7.5, -7.2, 1.1),
    halfCover('dc_stage_w', -7.5, 14.2, -2.5, 14.9, 1.05),
    halfCover('dc_stage_e', 2.5, 14.2, 7.5, 14.9, 1.05),
  ];

  if (variantIdx === 1) {
    // Biotech Vault extra cryo-bench cover
    colliders.push(halfCover('dc_bio_1', -1.2, 2.2, 1.2, 3.2, 1.04));
  }

  const finalColliders = softenWalls(colliders, [
    { id: 'dc_air_1', center: -11.6, half: 1.0 },
    { id: 'dc_air_2', center: 8.0 },
    { id: 'dc_core_2', center: 0.0 },
    { id: 'dc_core_3', center: 10.8 },
  ]);

  const doors = sanitizeDoors(
    [
      makeDoor('door_main', 'SECURITY LOBBY', 0.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_side', 'COOLING ACCESS', -15.0, -1.0, 1.6, 'vertical', 1, true),
      makeDoor('door_airlock', 'BIOMETRIC GATE', 0.0, 5.5, 2.0, 'horizontal', -1, false),
      makeDoor('door_core_w', 'CORE VAULT WEST', -6.0, -5.0, 1.6, 'horizontal', -1, false),
      makeDoor('door_core_e', 'CORE EXIT HALL', 6.0, -5.0, 1.6, 'horizontal', -1, false),
      makeDoor('door_core_mid', 'NOC PARTITION', 3.0, -8.0, 1.6, 'vertical', 1, false),
      makeDoor('door_rear', 'SERVICE EXIT', 10.0, -11.0, 1.6, 'horizontal', -1, true),
    ],
    finalColliders
  );

  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `DATA CENTER #${seed}`,
    seed,
    archetype: 'penthouse_suite',
    variantName: 'COLD-AISLE DATA CENTER',
    colliders: finalColliders,
    doors,
    objectiveSpawn: { x: -4.2, y: 0.45, z: -8.6 },
    normieSpawns: [
      { x: -6.5, z: 8.2, yaw: 0 },
      { x: 6.5, z: 8.2, yaw: 0 },
      { x: 0.0, z: 0.8, yaw: 0 },
      { x: -7.0, z: -3.2, yaw: 0 },
      { x: 8.5, z: -7.8, yaw: 0 },
    ],
    defenderSpawns: [
      { x: 0.0, z: 6.6, yaw: Math.PI, holdYaw: Math.PI },
      { x: -6.8, z: 2.8, yaw: Math.PI, holdYaw: Math.PI },
      { x: 6.8, z: 2.8, yaw: Math.PI, holdYaw: Math.PI },
      { x: 0.0, z: -3.5, yaw: Math.PI, holdYaw: Math.PI },
      { x: -2.2, z: -8.0, yaw: Math.PI, holdYaw: Math.PI },
      { x: 7.5, z: -8.0, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    ],
    roomLabels: [
      { id: 'r1', name: 'SOUTH CHECKPOINT', x: 0, z: 16.5 },
      { id: 'r2', name: 'SECURITY AIRLOCK', x: 0, z: 8.2 },
      { id: 'r3', name: 'SERVER HALL', x: 0, z: 0.5 },
      { id: 'r4', name: 'MAINFRAME CORE', x: -6.0, z: -8.0 },
      { id: 'r5', name: 'COOLING EXIT', x: 9.0, z: -8.0 },
    ],
  });
}

/**
 * Floorplan 7: NIGHTCLUB VIP / CASINO FLOOR
 * Wide central entertainment floor with sunken central bar/pit, flanking East/West VIP lounges,
 * and fortified North Counting Room / Cage Vault.
 */
function buildNightclubCasino(seed: number, variantIdx = 0): MapData {
  const colliders: AABB[] = [
    ...basePerimeterAndVan(),
    wall('nc_s_1', -15, 10.8, -1.4, 11.2),
    wall('nc_s_2', 1.4, 10.8, 15, 11.2),
    wall('nc_w_1', -15.2, -11, -14.8, 2.2),
    wall('nc_w_2', -15.2, 3.8, -14.8, 11),
    wall('nc_e', 14.8, -11, 15.2, 11),
    wall('nc_n_1', -15, -11.2, 9.2, -10.8),
    wall('nc_n_2', 10.8, -11.2, 15, -10.8),

    // Flanking VIP Lounge alcoves (X = -8 and X = +8) with half-wall railings & doorways
    wall('nc_vip_w1', -8.2, 5.2, -7.8, 11),
    halfCover('nc_vip_w_rail', -8.2, -0.4, -7.8, 3.6, 1.08),
    wall('nc_vip_w2', -8.2, -4.0, -7.8, -0.4),

    wall('nc_vip_e1', 7.8, 5.2, 8.2, 11),
    halfCover('nc_vip_e_rail', 7.8, -0.4, 8.2, 3.6, 1.08),
    wall('nc_vip_e2', 7.8, -4.0, 8.2, -0.4),

    // North Counting Room / Cage Vault (Z = -4.0)
    wall('nc_cage_1', -15, -4.2, -3.0, -3.8),
    wall('nc_cage_2', -1.0, -4.2, 9.2, -3.8),
    wall('nc_cage_3', 10.8, -4.2, 15, -3.8),
    wall('nc_cage_div1', 4.8, -11, 5.2, -8.2),
    wall('nc_cage_div2', 4.8, -6.6, 5.2, -4.2),

    // Central Bar / High-Roller Pit (twin vaultable counters + DJ booth / chandelier pillars)
    halfCover('nc_bar_s', -3.6, 4.6, 3.6, 5.5, 1.08),
    halfCover('nc_bar_n', -3.6, -0.4, 3.6, 0.5, 1.08),
    pillarBlock('nc_pil_w', -4.2, 2.5, 1.3, 1.3, WALL_H),
    pillarBlock('nc_pil_e', 4.2, 2.5, 1.3, 1.3, WALL_H),

    // VIP booth couches & stage cover
    halfCover('nc_booth_w', -12.6, 5.2, -10.4, 6.2, 1.0),
    halfCover('nc_booth_e', 10.4, 5.2, 12.6, 6.2, 1.0),
    halfCover('nc_cage_desk', -8.4, -7.8, -4.6, -6.8, 1.1),
    halfCover('nc_stage_w', -7.2, 14.2, -2.8, 14.9, 1.05),
    halfCover('nc_stage_e', 2.8, 14.2, 7.2, 14.9, 1.05),
  ];

  if (variantIdx === 1) {
    // Casino Floor extra blackjack tables
    colliders.push(
      halfCover('nc_tbl_w', -5.4, 7.6, -2.6, 8.6, 1.02),
      halfCover('nc_tbl_e', 2.6, 7.6, 5.4, 8.6, 1.02)
    );
  }

  const finalColliders = softenWalls(colliders, [
    { id: 'nc_cage_1', center: -10.8 },
    { id: 'nc_cage_2', center: 3.1 },
    { id: 'nc_vip_w1', center: 8.1, half: 1.0 },
    { id: 'nc_vip_e1', center: 8.1, half: 1.0 },
  ]);

  const doors = sanitizeDoors(
    [
      makeDoor('door_main', 'VELVET ROPE ENTRY', 0.0, 11.0, 2.8, 'horizontal', -1, true),
      makeDoor('door_side', 'VIP BACK DOOR', -15.0, 3.0, 1.6, 'vertical', 1, true),
      makeDoor('door_vip_w', 'WEST LOUNGE', -8.0, 4.4, 1.6, 'vertical', -1, false),
      makeDoor('door_vip_e', 'EAST LOUNGE', 8.0, 4.4, 1.6, 'vertical', 1, false),
      makeDoor('door_cage_s', 'COUNTING ROOM', -2.0, -4.0, 2.0, 'horizontal', -1, false),
      makeDoor('door_cage_e', 'SERVICE CORRIDOR', 10.0, -4.0, 1.6, 'horizontal', -1, false),
      makeDoor('door_cage_div', 'VAULT DOOR', 5.0, -7.4, 1.6, 'vertical', 1, false),
      makeDoor('door_rear', 'ALLEY ESCAPE', 10.0, -11.0, 1.6, 'horizontal', -1, true),
    ],
    finalColliders
  );

  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `NIGHTCLUB VIP #${seed}`,
    seed,
    archetype: 'roadside_motel',
    variantName: 'NIGHTCLUB & VIP LOUNGE',
    colliders: finalColliders,
    doors,
    objectiveSpawn: { x: -10.5, y: 0.45, z: -8.2 },
    normieSpawns: [
      { x: 0.0, z: 2.6, yaw: 0 },
      { x: -11.2, z: 1.5, yaw: 0 },
      { x: 11.2, z: 1.5, yaw: 0 },
      { x: -4.5, z: 8.6, yaw: 0 },
      { x: 10.0, z: -7.5, yaw: 0 },
    ],
    defenderSpawns: [
      { x: 0.0, z: 2.2, yaw: Math.PI, holdYaw: Math.PI },
      { x: -11.2, z: -1.5, yaw: -Math.PI / 2, holdYaw: -Math.PI / 2 },
      { x: 11.2, z: -1.5, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
      { x: -5.2, z: -8.2, yaw: Math.PI, holdYaw: Math.PI },
      { x: 8.2, z: -7.8, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
      { x: 4.5, z: 7.4, yaw: Math.PI, holdYaw: Math.PI },
    ],
    roomLabels: [
      { id: 'r1', name: 'RED CARPET ENTRY', x: 0, z: 16.5 },
      { id: 'r2', name: 'MAIN FLOOR & BAR', x: 0, z: 2.5 },
      { id: 'r3', name: 'WEST VIP LOUNGE', x: -11.5, z: 3.0 },
      { id: 'r4', name: 'EAST VIP LOUNGE', x: 11.5, z: 3.0 },
      { id: 'r5', name: 'COUNTING VAULT', x: -5.5, z: -7.6 },
      { id: 'r6', name: 'REAR EXIT HALL', x: 10.0, z: -7.6 },
    ],
  });
}

/**
 * Floorplan 8: BLACK SITE KILL-HOUSE
 * Staggered multi-room tactical CQB kill-house with cross-angled blast shields,
 * central armory strongpoint, and 4 high-value soft breachable drywall partitions.
 */
function buildBlackSite(seed: number): MapData {
  const colliders: AABB[] = [
    ...basePerimeterAndVan(),
    wall('bs_s_1', -15, 10.8, -7.2, 11.2),
    wall('bs_s_2', -4.8, 10.8, 4.8, 11.2),
    wall('bs_s_3', 7.2, 10.8, 15, 11.2),
    wall('bs_w_1', -15.2, -11, -14.8, -0.8),
    wall('bs_w_2', -15.2, 0.8, -14.8, 11),
    wall('bs_e', 14.8, -11, 15.2, 11),
    wall('bs_n_1', -15, -11.2, 9.2, -10.8),
    wall('bs_n_2', 10.8, -11.2, 15, -10.8),

    // Kill-house staggered room partitions (Z = 3.5 and Z = -3.5)
    wall('bs_z3_1', -15, 3.3, -4.8, 3.7),
    wall('bs_z3_2', -3.2, 3.3, 4.8, 3.7),
    wall('bs_z3_3', 6.4, 3.3, 15, 3.7),

    wall('bs_zm3_1', -15, -3.7, -8.8, -3.3),
    wall('bs_zm3_2', -7.2, -3.7, 2.2, -3.3),
    wall('bs_zm3_3', 3.8, -3.7, 15, -3.3),

    // Vertical cross-baffles creating tight 90-degree room-clearing pockets
    wall('bs_v_mid_w', -5.2, -3.3, -4.8, 1.2),
    wall('bs_v_mid_e', 4.8, -1.2, 5.2, 3.3),
    wall('bs_v_n_div', 3.8, -11, 4.2, -7.2),
    wall('bs_v_n_div2', 3.8, -5.6, 4.2, -3.7),

    // Vaultable ballistic barriers
    halfCover('bs_bar_sw', -10.5, 6.8, -7.5, 7.6, 1.12),
    halfCover('bs_bar_se', 7.5, 6.8, 10.5, 7.6, 1.12),
    halfCover('bs_bar_c', -1.8, -0.4, 1.8, 0.4, 1.12),
    halfCover('bs_bar_nw', -11.2, -7.4, -7.8, -6.6, 1.12),
    halfCover('bs_bar_ne', 7.4, -7.4, 10.6, -6.6, 1.12),
    halfCover('bs_stage_w', -8.0, 14.2, -3.2, 14.9, 1.05),
    halfCover('bs_stage_e', 3.2, 14.2, 8.0, 14.9, 1.05),
  ];

  const finalColliders = softenWalls(colliders, [
    { id: 'bs_z3_1', center: -10.0 },
    { id: 'bs_z3_2', center: 0.8 },
    { id: 'bs_zm3_2', center: -2.5 },
    { id: 'bs_zm3_3', center: 9.4 },
  ]);

  const doors = sanitizeDoors(
    [
      makeDoor('door_main', 'BREACH BAY WEST', -6.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_main_e', 'BREACH BAY EAST', 6.0, 11.0, 2.4, 'horizontal', -1, true),
      makeDoor('door_side', 'PERIMETER HATCH', -15.0, 0.0, 1.6, 'vertical', 1, true),
      makeDoor('door_kh_sw', 'ROOM 1 ENTRY', -4.0, 3.5, 1.6, 'horizontal', -1, false),
      makeDoor('door_kh_se', 'ROOM 2 ENTRY', 5.6, 3.5, 1.6, 'horizontal', -1, false),
      makeDoor('door_kh_nw', 'ARMORY WEST', -8.0, -3.5, 1.6, 'horizontal', -1, false),
      makeDoor('door_kh_ne', 'ARMORY EAST', 3.0, -3.5, 1.6, 'horizontal', -1, false),
      makeDoor('door_kh_vault', 'EXTRACTION LOCK', 4.0, -6.4, 1.6, 'vertical', 1, false),
      makeDoor('door_rear', 'TUNNEL EXIT', 10.0, -11.0, 1.6, 'horizontal', -1, true),
    ],
    finalColliders
  );

  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `BLACK SITE #${seed}`,
    seed,
    archetype: 'vault_bank',
    variantName: 'BLACK SITE KILL-HOUSE',
    colliders: finalColliders,
    doors,
    objectiveSpawn: { x: -3.2, y: 0.45, z: -8.4 },
    normieSpawns: [
      { x: -1.5, z: 7.5, yaw: 0 },
      { x: -11.0, z: 0.2, yaw: 0 },
      { x: 10.5, z: 0.2, yaw: 0 },
      { x: -11.0, z: -9.2, yaw: 0 },
      { x: 9.5, z: -9.0, yaw: 0 },
    ],
    defenderSpawns: [
      { x: 0.0, z: 7.2, yaw: Math.PI, holdYaw: Math.PI },
      { x: -8.5, z: 0.5, yaw: Math.PI, holdYaw: Math.PI },
      { x: 8.5, z: 0.5, yaw: Math.PI, holdYaw: Math.PI },
      { x: -4.8, z: -6.8, yaw: Math.PI, holdYaw: Math.PI },
      { x: 0.5, z: -8.2, yaw: Math.PI * 0.85, holdYaw: Math.PI * 0.85 },
      { x: 11.2, z: -5.4, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    ],
    roomLabels: [
      { id: 'r1', name: 'STAGING COMPOUND', x: 0, z: 16.5 },
      { id: 'r2', name: 'SOUTH BREACH HALL', x: 0, z: 7.2 },
      { id: 'r3', name: 'CENTRAL KILL-HOUSE', x: 0, z: 0.0 },
      { id: 'r4', name: 'NORTH ARMORY', x: -5.5, z: -7.6 },
      { id: 'r5', name: 'EXTRACTION LOCK', x: 9.5, z: -7.6 },
    ],
  });
}

function buildVaultBankVariant(seed: number, rand: () => number, variantIdx = 0): MapData {
  const extraCover =
    variantIdx === 1 || rand() > 0.5
      ? [
          pillarBlock('vb_alt_p1', -5.6, 6.2, 1.5, 1.5),
          halfCover('vb_alt_c1', -1.8, -8.2, 0.4, -7.2, 1.12),
        ]
      : [
          halfCover('vb_alt_c2', -6.8, 7.2, -2.4, 8.0, 1.1),
          halfCover('vb_alt_c3', -4.2, -8.8, -3.2, -6.2, 1.12),
        ];
  const drop = new Set(['cov_lobby_desk', 'cov_vault_pillar']);
  const vbColliders = [...CQB_MAP.colliders.filter((c) => !drop.has(c.id)), ...extraCover];
  const vbDefenders = CQB_MAP.defenderSpawns.map((s, idx) =>
    idx === 7 ? { ...s, x: 3.4, z: -6.2 } : s
  );
  return sanitizeMapSpawns({
    ...CQB_MAP,
    name: `VAULT BANK #${seed}`,
    seed,
    archetype: 'vault_bank',
    variantName: 'VAULT BANK VARIANT',
    colliders: vbColliders,
    doors: sanitizeDoors(CQB_MAP.doors, vbColliders),
    defenderSpawns: vbDefenders,
  });
}

function mirrorXCollider(c: AABB): AABB {
  return { ...c, minX: -c.maxX, maxX: -c.minX };
}

function mirrorXDoor(
  d: Omit<DoorState, 'isOpen' | 'openFraction' | 'breached'>
): Omit<DoorState, 'isOpen' | 'openFraction' | 'breached'> {
  const cx = -d.centerPos.x;
  const cz = d.centerPos.z;
  const half = d.width / 2;
  const hingePos: Vec2 =
    d.axis === 'horizontal' ? { x: cx - half, z: cz } : { x: cx, z: cz - half };
  const flipPair = (pair: [Vec2, Vec2]): [Vec2, Vec2] => [
    { x: -pair[0].x, z: pair[0].z },
    { x: -pair[1].x, z: pair[1].z },
  ];
  return {
    ...d,
    centerPos: { x: cx, z: cz },
    hingePos,
    swingDir: d.axis === 'vertical' ? ((d.swingDir * -1) as 1 | -1) : d.swingDir,
    stackAnchors: {
      sideA: d.axis === 'vertical' ? flipPair(d.stackAnchors.sideB) : flipPair(d.stackAnchors.sideA),
      sideB: d.axis === 'vertical' ? flipPair(d.stackAnchors.sideA) : flipPair(d.stackAnchors.sideB),
      breachInsideA:
        d.axis === 'vertical'
          ? flipPair(d.stackAnchors.breachInsideB)
          : flipPair(d.stackAnchors.breachInsideA),
      breachInsideB:
        d.axis === 'vertical'
          ? flipPair(d.stackAnchors.breachInsideA)
          : flipPair(d.stackAnchors.breachInsideB),
    },
  };
}

function mirrorSpawn(s: SpawnPoint): SpawnPoint {
  return { x: -s.x, z: s.z, yaw: -s.yaw, holdYaw: s.holdYaw !== undefined ? -s.holdYaw : undefined };
}

function applyWingMirror(base: MapData): MapData {
  return {
    ...base,
    name: `${base.name} [FLIP]`,
    variantName: `MIRRORED ${base.variantName}`,
    colliders: base.colliders.map(mirrorXCollider),
    doors: base.doors.map(mirrorXDoor),
    objectiveSpawn: { ...base.objectiveSpawn, x: -base.objectiveSpawn.x },
    normieSpawns: (base.normieSpawns ?? []).map(mirrorSpawn),
    extractionZone: {
      ...base.extractionZone,
      minX: -base.extractionZone.maxX,
      maxX: -base.extractionZone.minX,
      vanCenter: { ...base.extractionZone.vanCenter, x: -base.extractionZone.vanCenter.x },
    },
    attackerSpawns: base.attackerSpawns.map(mirrorSpawn),
    defenderSpawns: base.defenderSpawns.map(mirrorSpawn),
    reinforcementSpawns: base.reinforcementSpawns.map(mirrorSpawn),
    vipSpawn: mirrorSpawn(base.vipSpawn),
    roomLabels: base.roomLabels.map((r: RoomLabel) => ({ ...r, x: -r.x })),
    roadLoopWaypoints: base.roadLoopWaypoints.map((w, idx) =>
      idx === 0 ? { x: -16.0, z: w.z } : w
    ),
  };
}

type BuilderKind =
  | 'vault_bank'
  | 'dockside_warehouse'
  | 'penthouse_suite'
  | 'roadside_motel'
  | 'subway_concourse'
  | 'data_center'
  | 'nightclub_casino'
  | 'black_site';

const CATALOG_BLUEPRINTS: Record<number, { builder: BuilderKind; variantIdx: number; mirror: boolean }> = {
  101: { builder: 'dockside_warehouse', variantIdx: 0, mirror: false },
  207: { builder: 'penthouse_suite', variantIdx: 0, mirror: false },
  512: { builder: 'roadside_motel', variantIdx: 0, mirror: false },
  777: { builder: 'vault_bank', variantIdx: 0, mirror: false },
  108: { builder: 'subway_concourse', variantIdx: 0, mirror: false },
  114: { builder: 'data_center', variantIdx: 0, mirror: false },
  121: { builder: 'penthouse_suite', variantIdx: 1, mirror: false },
  135: { builder: 'nightclub_casino', variantIdx: 0, mirror: false },
  149: { builder: 'roadside_motel', variantIdx: 1, mirror: false },
  162: { builder: 'data_center', variantIdx: 0, mirror: true },
  176: { builder: 'nightclub_casino', variantIdx: 1, mirror: true },
  188: { builder: 'vault_bank', variantIdx: 1, mirror: true },
  215: { builder: 'dockside_warehouse', variantIdx: 1, mirror: false },
  229: { builder: 'subway_concourse', variantIdx: 1, mirror: true },
  244: { builder: 'roadside_motel', variantIdx: 1, mirror: true },
  258: { builder: 'vault_bank', variantIdx: 1, mirror: false },
  271: { builder: 'dockside_warehouse', variantIdx: 2, mirror: true },
  286: { builder: 'data_center', variantIdx: 1, mirror: false },
  303: { builder: 'dockside_warehouse', variantIdx: 1, mirror: true },
  319: { builder: 'penthouse_suite', variantIdx: 2, mirror: false },
  334: { builder: 'penthouse_suite', variantIdx: 1, mirror: true },
  351: { builder: 'subway_concourse', variantIdx: 0, mirror: true },
  368: { builder: 'black_site', variantIdx: 0, mirror: false },
  389: { builder: 'dockside_warehouse', variantIdx: 2, mirror: false },
  412: { builder: 'penthouse_suite', variantIdx: 2, mirror: true },
  438: { builder: 'vault_bank', variantIdx: 2, mirror: false },
  465: { builder: 'roadside_motel', variantIdx: 2, mirror: true },
  491: { builder: 'black_site', variantIdx: 1, mirror: true },
  527: { builder: 'subway_concourse', variantIdx: 1, mirror: false },
};

/**
 * Converts up to 2 interior non-exterior structural dividers into sleek destructible glass partitions
 * (zero A* disruption — preserves exact footprint while adding transparent sightlines & shatterable glass!).
 */
function injectInteriorGlassPartitions(map: MapData): MapData {
  const fp = map.buildingFootprint;
  let glassCount = 0;
  const colliders = map.colliders.map((c) => {
    if (glassCount >= 2) return c;
    if (c.kind !== 'wall') return c;
    // Skip exterior shell walls (lying flat along the building footprint boundary)
    const isExteriorShell =
      (Math.abs(c.minX - fp.minX) < 0.6 && Math.abs(c.maxX - fp.minX) < 0.6) ||
      (Math.abs(c.minX - fp.maxX) < 0.6 && Math.abs(c.maxX - fp.maxX) < 0.6) ||
      (Math.abs(c.minZ - fp.minZ) < 0.6 && Math.abs(c.maxZ - fp.minZ) < 0.6) ||
      (Math.abs(c.minZ - fp.maxZ) < 0.6 && Math.abs(c.maxZ - fp.maxZ) < 0.6);
    if (isExteriorShell) return c;
    const w = c.maxX - c.minX;
    const d = c.maxZ - c.minZ;
    const span = Math.max(w, d);
    const thick = Math.min(w, d);
    if (span >= 1.4 && span <= 9.0 && thick <= 0.6) {
      glassCount++;
      const cx = (c.minX + c.maxX) * 0.5;
      const cz = (c.minZ + c.maxZ) * 0.5;
      return {
        ...c,
        id: `glass_part_${glassCount}_${c.id}`,
        minX: w >= d ? c.minX : cx - 0.08,
        maxX: w >= d ? c.maxX : cx + 0.08,
        minZ: d > w ? c.minZ : cz - 0.08,
        maxZ: d > w ? c.maxZ : cz + 0.08,
        maxY: 2.8,
        kind: 'glass' as const,
        blocksSight: false,
        blocksMovement: true,
        destructible: true,
        hp: 25,
        maxHp: 25,
      };
    }
    return c;
  });
  return { ...map, colliders };
}

/**
 * Splits South, West, and East exterior shell walls around real 2.6m-wide destructible glass
 * windows (minY: 0.9, maxY: 2.5, hp: 25) with 0.9m vaultable sills and 2.5..maxY headers.
 * Preserves exact 2D footprint so A* reachability is 100% unchanged across all 30 maps.
 */
function injectExteriorWindows(map: MapData): MapData {
  const fp = map.buildingFootprint;
  const out: AABB[] = [];
  let southCount = 0;
  let westCount = 0;
  let eastCount = 0;

  for (const c of map.colliders) {
    if (c.kind !== 'wall' || c.minY > 0.05 || c.maxY < 2.6) {
      out.push(c);
      continue;
    }
    const isSouth = Math.abs(c.minZ - fp.maxZ) < 0.6 && Math.abs(c.maxZ - fp.maxZ) < 0.6;
    const isWest = Math.abs(c.minX - fp.minX) < 0.6 && Math.abs(c.maxX - fp.minX) < 0.6;
    const isEast = Math.abs(c.minX - fp.maxX) < 0.6 && Math.abs(c.maxX - fp.maxX) < 0.6;

    if (isSouth && southCount < 2 && c.maxX - c.minX >= 4.6) {
      southCount++;
      const wx = (c.minX + c.maxX) * 0.5;
      const wMin = wx - 1.3;
      const wMax = wx + 1.3;
      const cz = (c.minZ + c.maxZ) * 0.5;
      out.push({ ...c, id: `${c.id}_wl`, maxX: wMin });
      out.push({
        ...c,
        id: `${c.id}_sill`,
        minX: wMin,
        maxX: wMax,
        minY: 0,
        maxY: 0.9,
        kind: 'cover',
        blocksSight: false,
        blocksMovement: true,
      });
      out.push({ ...c, id: `${c.id}_hdr`, minX: wMin, maxX: wMax, minY: 2.5 });
      out.push({
        id: `ext_win_s_${southCount}_${c.id}`,
        minX: wMin,
        maxX: wMax,
        minY: 0.9,
        maxY: 2.5,
        minZ: cz - 0.08,
        maxZ: cz + 0.08,
        kind: 'glass',
        blocksSight: false,
        blocksMovement: true,
        destructible: true,
        hp: 25,
        maxHp: 25,
      });
      out.push({ ...c, id: `${c.id}_wr`, minX: wMax });
      continue;
    }

    if ((isWest && westCount < 1 || isEast && eastCount < 1) && c.maxZ - c.minZ >= 4.6) {
      const side = isWest ? 'w' : 'e';
      if (isWest) westCount++;
      else eastCount++;
      const wz = (c.minZ + c.maxZ) * 0.5;
      const wMin = wz - 1.3;
      const wMax = wz + 1.3;
      const cx = (c.minX + c.maxX) * 0.5;
      out.push({ ...c, id: `${c.id}_wn`, maxZ: wMin });
      out.push({
        ...c,
        id: `${c.id}_sill`,
        minZ: wMin,
        maxZ: wMax,
        minY: 0,
        maxY: 0.9,
        kind: 'cover',
        blocksSight: false,
        blocksMovement: true,
      });
      out.push({ ...c, id: `${c.id}_hdr`, minZ: wMin, maxZ: wMax, minY: 2.5 });
      out.push({
        id: `ext_win_${side}_${c.id}`,
        minX: cx - 0.08,
        maxX: cx + 0.08,
        minY: 0.9,
        maxY: 2.5,
        minZ: wMin,
        maxZ: wMax,
        kind: 'glass',
        blocksSight: false,
        blocksMovement: true,
        destructible: true,
        hp: 25,
        maxHp: 25,
      });
      out.push({ ...c, id: `${c.id}_ws`, minZ: wMax });
      continue;
    }

    out.push(c);
  }
  return { ...map, colliders: out };
}

/**
 * M6+ Procedural 25-Location Multi-Map Assembler.
 * Deterministically builds all 25 named locations in `MAP_CATALOG` (plus any arbitrary seed)
 * across 8 distinct CQB floorplans, cover packs, soft breachable walls, and wing flips.
 */
export function assembleModularMap(seed: number): MapData {
  if (seed === 404) {
    return CQB_MAP;
  }

  const rand = seededRng(seed);
  const catalogEntry = MAP_CATALOG.find((e) => e.seed === seed);
  const bp = CATALOG_BLUEPRINTS[seed];

  const builders: BuilderKind[] = [
    'vault_bank',
    'dockside_warehouse',
    'penthouse_suite',
    'roadside_motel',
    'subway_concourse',
    'data_center',
    'nightclub_casino',
    'black_site',
  ];

  const builderKind = bp ? bp.builder : builders[Math.abs(seed) % builders.length];
  const variantIdx = bp ? bp.variantIdx : Math.abs(seed) % 3;

  let base: MapData;
  switch (builderKind) {
    case 'dockside_warehouse':
      base = buildDocksideWarehouse(seed, rand, variantIdx);
      break;
    case 'penthouse_suite':
      base = buildPenthouseSuite(seed, rand, variantIdx);
      break;
    case 'roadside_motel':
      base = buildRoadsideMotel(seed, variantIdx);
      break;
    case 'subway_concourse':
      base = buildSubwayConcourse(seed, variantIdx);
      break;
    case 'data_center':
      base = buildDataCenter(seed, variantIdx);
      break;
    case 'nightclub_casino':
      base = buildNightclubCasino(seed, variantIdx);
      break;
    case 'black_site':
      base = buildBlackSite(seed);
      break;
    default:
      base = buildVaultBankVariant(seed, rand, variantIdx);
      break;
  }

  if (catalogEntry) {
    base = {
      ...base,
      name: `${catalogEntry.code} ${catalogEntry.name}`,
      archetype: catalogEntry.archetype,
      variantName: catalogEntry.subtitle.toUpperCase(),
    };
  }

  const mirrorWings = bp ? bp.mirror : seed > 600 && rand() > 0.45;
  const finalMap = mirrorWings ? applyWingMirror(base) : base;
  return injectExteriorWindows(injectInteriorGlassPartitions(finalMap));
}
