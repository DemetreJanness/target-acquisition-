import type { AABB, DoorState, MapData, Vec2 } from './types';

const WALL_H = 3.2;
const COVER_H = 1.15;
const PERIM_H = 2.6;
const WT = 0.4; // wall thickness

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

function halfWall(id: string, x1: number, z1: number, x2: number, z2: number, height = COVER_H): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY: 0,
    maxY: height,
    minZ: Math.min(z1, z2),
    maxZ: Math.max(z1, z2),
    kind: 'cover',
    blocksSight: false, // standing can shoot over, crouch hides behind
    blocksMovement: true,
    destructible: true,
    hp: 150,
    maxHp: 150,
  };
}

function glassPanel(
  id: string,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  minY = 0,
  maxY = 2.75
): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY,
    maxY,
    minZ: Math.min(z1, z2),
    maxZ: Math.max(z1, z2),
    kind: 'glass',
    blocksSight: false, // transparent to player & AI LOS until shattered!
    blocksMovement: true,
    destructible: true,
    hp: 25,
    maxHp: 25,
  };
}

function pillar(id: string, cx: number, cz: number, w: number, d: number, height = WALL_H): AABB {
  return {
    id,
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minY: 0,
    maxY: height,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    kind: 'pillar',
    blocksSight: true,
    blocksMovement: true,
  };
}

function perimeter(id: string, x1: number, z1: number, x2: number, z2: number): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY: 0,
    maxY: PERIM_H,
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
    axis === 'horizontal'
      ? { x: centerX - half, z: centerZ }
      : { x: centerX, z: centerZ - half };

  // Compute crisp stack-up anchors left/right of the doorway on BOTH sides,
  // plus fan-out breach clearance spots inside the threshold so AI never clogs doorframes.
  const offsetOut = 1.25;
  const offsetSide = half + 0.55;
  const breachDepth = 2.2;
  const breachFan = half + 1.1;

  const stackAnchors =
    axis === 'horizontal'
      ? {
          // Side A = South (+Z), Side B = North (-Z)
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
          // Side A = West (-X), Side B = East (+X)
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
 * Single source of truth for the compact 30m x 22m CQB building + exterior staging & getaway alley.
 * Building footprint: X [-15, 15], Z [-11, 11].
 * South Staging: Z [11, 20].
 * West Side Alley: X [-20, -15].
 * North-East Getaway Alley: X [4, 20], Z [-20, -11].
 */
function softWall(id: string, x1: number, z1: number, x2: number, z2: number): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY: 0,
    maxY: WALL_H,
    minZ: Math.min(z1, z2),
    maxZ: Math.max(z1, z2),
    kind: 'soft_wall',
    blocksSight: true,
    blocksMovement: true,
    breached: false,
  };
}

function roadBlock(id: string, x1: number, z1: number, x2: number, z2: number, height = 3.6): AABB {
  return {
    id,
    minX: Math.min(x1, x2),
    maxX: Math.max(x1, x2),
    minY: 0,
    maxY: height,
    minZ: Math.min(z1, z2),
    maxZ: Math.max(z1, z2),
    kind: 'road_block',
    blocksSight: true,
    blocksMovement: true,
  };
}

export const CQB_MAP: MapData = {
  name: 'VAULT BANK // COMPOUND 04',
  seed: 404,
  archetype: 'vault_bank',
  variantName: 'VAULT BANK COMPLEX',
  bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 },
  roadBounds: { minX: -36, maxX: 36, minZ: -865, maxZ: 34 },
  buildingFootprint: { minX: -15, maxX: 15, minZ: -11, maxZ: 11 },

  colliders: [
    // Outer perimeter boundary with North-East getaway drive-out gap (X [11.5, 19.8] on Z=-20)
    perimeter('perim_s', -20.4, 20.0, 20.4, 20.4),
    perimeter('perim_w', -20.4, -20.4, -20.0, 20.4),
    perimeter('perim_e', 20.0, -20.4, 20.4, 20.4),
    perimeter('perim_n_west', -20.4, -20.4, 11.4, -20.0),
    // Block unused North-West exterior yard so alley flows cleanly around West Service Door
    perimeter('perim_nw_cut', -20.0, -11.2, -15.0, -10.8),
    // Separate South-East exterior from North-East Getaway Alley (must exit via building!)
    perimeter('perim_east_gate', 15.0, -4.2, 20.0, -3.8),
    // Block North-West above Vault so Getaway Alley is strictly North-East
    perimeter('perim_alley_w', 3.6, -20.0, 4.0, -11.0),

    // ================= EXTERIOR BUILDING SHELL (30m x 22m) =================
    // South wall (Z = 11) with Main Entry gap X [-1.2, 1.2] + 2 real 2.6m exterior glass windows
    wall('ext_s_left_w', -15.0, 11.0 - WT / 2, -9.4, 11.0 + WT / 2),
    halfWall('ext_s_win_w_sill', -9.4, 11.0 - WT / 2, -6.8, 11.0 + WT / 2, 0.9),
    { ...wall('ext_s_win_w_hdr', -9.4, 11.0 - WT / 2, -6.8, 11.0 + WT / 2), minY: 2.5 },
    glassPanel('ext_s_win_w_glass', -9.4, 11.0 - 0.08, -6.8, 11.0 + 0.08, 0.9, 2.5),
    wall('ext_s_left_e', -6.8, 11.0 - WT / 2, -1.2, 11.0 + WT / 2),

    wall('ext_s_right_w', 1.2, 11.0 - WT / 2, 6.8, 11.0 + WT / 2),
    halfWall('ext_s_win_e_sill', 6.8, 11.0 - WT / 2, 9.4, 11.0 + WT / 2, 0.9),
    { ...wall('ext_s_win_e_hdr', 6.8, 11.0 - WT / 2, 9.4, 11.0 + WT / 2), minY: 2.5 },
    glassPanel('ext_s_win_e_glass', 6.8, 11.0 - 0.08, 9.4, 11.0 + 0.08, 0.9, 2.5),
    wall('ext_s_right_e', 9.4, 11.0 - WT / 2, 15.0, 11.0 + WT / 2),

    // West wall (X = -15) with Side Service Door gap Z [-1.8, -0.2] + 2.6m exterior glass window
    wall('ext_w_north', -15.0 - WT / 2, -11.0, -15.0 + WT / 2, -1.8),
    wall('ext_w_south_n', -15.0 - WT / 2, -0.2, -15.0 + WT / 2, 4.1),
    halfWall('ext_w_win_sill', -15.0 - WT / 2, 4.1, -15.0 + WT / 2, 6.7, 0.9),
    { ...wall('ext_w_win_hdr', -15.0 - WT / 2, 4.1, -15.0 + WT / 2, 6.7), minY: 2.5 },
    glassPanel('ext_w_win_glass', -15.0 - 0.08, 4.1, -15.0 + 0.08, 6.7, 0.9, 2.5),
    wall('ext_w_south_s', -15.0 - WT / 2, 6.7, -15.0 + WT / 2, 11.0),

    // East wall (X = 15) with 2.6m exterior glass window at Z [4.1, 6.7]
    wall('ext_e_north', 15.0 - WT / 2, -11.0, 15.0 + WT / 2, 4.1),
    halfWall('ext_e_win_sill', 15.0 - WT / 2, 4.1, 15.0 + WT / 2, 6.7, 0.9),
    { ...wall('ext_e_win_hdr', 15.0 - WT / 2, 4.1, 15.0 + WT / 2, 6.7), minY: 2.5 },
    glassPanel('ext_e_win_glass', 15.0 - 0.08, 4.1, 15.0 + 0.08, 6.7, 0.9, 2.5),
    wall('ext_e_south', 15.0 - WT / 2, 6.7, 15.0 + WT / 2, 11.0),

    // North wall (Z = -11) with Rear Exit Door gap X [9.2, 10.8] (1.6m)
    wall('ext_n_left', -15.0, -11.0 - WT / 2, 9.2, -11.0 + WT / 2),
    wall('ext_n_right', 10.8, -11.0 - WT / 2, 15.0, -11.0 + WT / 2),

    // ================= INTERIOR STRUCTURAL WALLS =================
    // Lobby / Central Hallway divider (Z = 1.0):
    //   - West Lobby Door at X [-10.8, -9.2]
    //   - Center Open CQB Archway at X [-1.5, 1.5]
    //   - Security Office North Door at X [9.2, 10.8]
    wall('int_z1_w1', -15.0, 1.0 - WT / 2, -10.8, 1.0 + WT / 2),
    wall('int_z1_w2a', -9.2, 1.0 - WT / 2, -6.5, 1.0 + WT / 2),
    softWall('soft_lobby_west', -6.5, 1.0 - WT / 2, -4.3, 1.0 + WT / 2),
    glassPanel('glass_lobby_storefront', -4.3, 1.0 - 0.08, -1.5, 1.0 + 0.08, 0, 2.8),
    wall('int_z1_w3a', 1.5, 1.0 - WT / 2, 5.4, 1.0 + WT / 2),
    softWall('soft_sec_north', 5.4, 1.0 - WT / 2, 7.6, 1.0 + WT / 2),
    wall('int_z1_w3b', 7.6, 1.0 - WT / 2, 9.2, 1.0 + WT / 2),
    wall('int_z1_w4', 10.8, 1.0 - WT / 2, 15.0, 1.0 + WT / 2),

    // Security Office West Divider (X = 5.0, Z [1, 11]):
    //   - Interior Security Door at Z [2.2, 3.8]
    //   - Flank Observation Counter (waist-high half-wall) at Z [5.2, 8.6] overlooking Main Lobby
    wall('int_sec_n', 5.0 - WT / 2, 1.0, 5.0 + WT / 2, 2.2),
    wall('int_sec_mid', 5.0 - WT / 2, 3.8, 5.0 + WT / 2, 5.2),
    halfWall('int_sec_window', 5.0 - WT / 2, 5.2, 5.0 + WT / 2, 8.6, 1.1),
    glassPanel('glass_sec_office', 5.0 - 0.08, 5.2, 5.0 + 0.08, 8.6, 1.1, 2.8),
    wall('int_sec_s', 5.0 - WT / 2, 8.6, 5.0 + WT / 2, 11.0),

    // Vault & North Rooms South Wall (Z = -3.0):
    //   - Server Alcove doorway at X [-13.8, -12.2] (open)
    //   - Reinforced Vault Choke Door at X [-3.9, -2.1] (1.8m)
    //   - East Exit Vestibule Archway at X [9.0, 11.4] (open 2.4m)
    wall('int_zm3_1', -15.0, -3.0 - WT / 2, -13.8, -3.0 + WT / 2),
    wall('int_zm3_2', -12.2, -3.0 - WT / 2, -3.9, -3.0 + WT / 2),
    wall('int_zm3_3a', -2.1, -3.0 - WT / 2, 1.5, -3.0 + WT / 2),
    softWall('soft_vault_east', 1.5, -3.0 - WT / 2, 3.7, -3.0 + WT / 2),
    wall('int_zm3_3b', 3.7, -3.0 - WT / 2, 9.0, -3.0 + WT / 2),
    wall('int_zm3_4', 11.4, -3.0 - WT / 2, 15.0, -3.0 + WT / 2),

    // Vault West Wall (X = -11.0, Z [-11, -3]) with Server Peek Half-Wall Z [-8.4, -5.6]
    wall('int_vault_w_n', -11.0 - WT / 2, -11.0, -11.0 + WT / 2, -8.4),
    halfWall('int_vault_w_peek', -11.0 - WT / 2, -8.4, -11.0 + WT / 2, -5.6, 1.15),
    wall('int_vault_w_s', -11.0 - WT / 2, -5.6, -11.0 + WT / 2, -3.0),

    // Vault East Wall (X = 5.0, Z [-11, -3]) with Vault Side Door at Z [-7.8, -6.2]
    wall('int_vault_e_n', 5.0 - WT / 2, -11.0, 5.0 + WT / 2, -7.8),
    wall('int_vault_e_s', 5.0 - WT / 2, -6.2, 5.0 + WT / 2, -3.0),

    // ================= TACTICAL COVER BLOCKS (WAIST-HIGH & PILLARS) =================
    // South Exterior Staging Jersey Barriers
    halfWall('cov_stage_w', -7.2, 14.0, -2.8, 14.7, 1.05),
    halfWall('cov_stage_e', 2.8, 14.0, 7.2, 14.7, 1.05),
    halfWall('cov_west_alley', -18.2, 3.8, -16.6, 5.2, 1.15),

    // Main Lobby Reception Desk & Tactical Pillars
    halfWall('cov_lobby_desk', -3.4, 5.6, 2.0, 6.6, 1.12),
    pillar('cov_lobby_pillar_w', -8.8, 6.2, 1.5, 1.5, WALL_H),
    halfWall('cov_lobby_planter', -12.6, 7.6, -10.4, 8.6, 1.05),

    // Security Office Console Desk
    halfWall('cov_sec_desk', 9.2, 5.6, 12.6, 6.6, 1.12),

    // Central Hallway Sightline Breaker Cover
    halfWall('cov_hall_center', -1.2, -1.5, 1.2, -0.6, 1.12),
    halfWall('cov_hall_east', 5.2, -1.6, 6.8, -0.6, 1.12),

    // Vault Room Central Pillar & Cover Bench
    pillar('cov_vault_pillar', -3.0, -7.0, 1.8, 1.8, WALL_H),
    halfWall('cov_vault_bench', 1.2, -8.8, 2.4, -6.0, 1.12),

    // East Exit Vestibule Crate
    halfWall('cov_vestibule_crate', 6.4, -9.2, 8.0, -7.8, 1.15),

    // North-East Getaway Alley Cover Dumpster & Getaway Van Hull
    halfWall('cov_alley_dumpster', 5.2, -15.6, 7.6, -14.2, 1.25),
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
  ],

  roadColliders: [
    // Long 850m Need-for-Speed 4-Lane Highway Corridor stretching North (-Z) with sweeping S-curves!
    roadBlock('hwy_wall_w', -24.5, -865.0, -22.5, 34.0, 2.8),
    roadBlock('hwy_wall_e', 22.5, -865.0, 24.5, 34.0, 2.8),
    roadBlock('hwy_wall_s', -24.5, 32.0, 24.5, 34.0, 2.8),
    roadBlock('hwy_wall_n', -24.5, -867.0, 24.5, -865.0, 3.2),

    // Beat 1 (Breakout, 0-200m): concrete median & stalled cargo truck
    roadBlock('hwy_div_1', -1.2, -105.0, 1.2, -62.0, 1.4),
    roadBlock('hwy_truck_1', 6.5, -132.0, 11.2, -120.0, 2.6),
    // Sweeping West-bend curb shaping an apex corner
    roadBlock('hwy_bend_1', 12.0, -210.0, 22.5, -172.0, 2.2),

    // Beat 2 (Roadblock Gauntlet, 200-440m): Police roadblocks & East-bend chicane
    roadBlock('hwy_rb_1a', -21.0, -256.0, -5.5, -252.0, 1.5),
    roadBlock('hwy_rb_1b', 9.0, -256.0, 21.0, -252.0, 1.5),
    roadBlock('hwy_bend_2', -22.5, -340.0, -11.5, -300.0, 2.2),
    roadBlock('hwy_rb_2a', -21.0, -396.0, -10.0, -392.0, 1.5),
    roadBlock('hwy_rb_2b', 3.5, -396.0, 21.0, -392.0, 1.5),
    roadBlock('hwy_div_2', -1.2, -460.0, 1.2, -424.0, 1.4),

    // Beat 3 (Chopper Intercept & Heavy SWAT, 440-680m): High-speed S-curve construction chicanes
    roadBlock('hwy_ch_1', -15.0, -525.0, -3.5, -518.0, 2.2),
    roadBlock('hwy_ch_2', 5.0, -585.0, 17.0, -578.0, 2.2),
    roadBlock('hwy_bend_3', 12.5, -660.0, 22.5, -622.0, 2.2),

    // Beat 4 (Final Sprint, 680-850m): Last Enforcer Roadblock before Escape Tunnel!
    roadBlock('hwy_rb_3a', -21.0, -738.0, -7.0, -734.0, 1.5),
    roadBlock('hwy_rb_3b', 7.0, -738.0, 21.0, -734.0, 1.5),
    roadBlock('hwy_ch_3', -16.0, -788.0, -4.0, -782.0, 2.2),
  ],

  doors: [
    makeDoor('door_main', 'MAIN ENTRY', 0.0, 11.0, 2.4, 'horizontal', -1, true),
    makeDoor('door_side', 'SIDE SERVICE', -15.0, -1.0, 1.6, 'vertical', 1, true),
    makeDoor('door_lobby_w', 'WEST HALL', -10.0, 1.0, 1.6, 'horizontal', -1, false),
    makeDoor('door_sec_w', 'SECURITY', 5.0, 3.0, 1.6, 'vertical', 1, false),
    makeDoor('door_sec_n', 'OFFICE HALL', 10.0, 1.0, 1.6, 'horizontal', -1, false),
    makeDoor('door_vault_s', 'VAULT CHOKE', -3.0, -3.0, 1.8, 'horizontal', -1, false),
    makeDoor('door_vault_e', 'VAULT EXIT', 5.0, -7.0, 1.6, 'vertical', 1, false),
    makeDoor('door_rear', 'REAR EXIT', 10.0, -11.0, 1.6, 'horizontal', -1, true),
  ],

  objectiveSpawn: { x: -7.5, y: 0.45, z: -7.8 },

  normieSpawns: [
    { x: -4.5, z: 8.4, yaw: 0 },
    { x: -11.5, z: 4.6, yaw: 0 },
    { x: 11.5, z: 8.6, yaw: 0 },
    { x: 3.6, z: -0.2, yaw: 0 },
    { x: 10.2, z: -5.8, yaw: 0 },
  ],

  extractionZone: {
    id: 'extraction_bay',
    label: 'EXTRACTION / GETAWAY BAY',
    minX: 10.6,
    maxX: 15.0,
    minZ: -18.6,
    maxZ: -13.4,
    vanCenter: { x: 16.6, y: 1.05, z: -16.0 },
  },

  escapeHighwayZone: {
    id: 'escape_highway',
    label: 'HIGHWAY ESCAPE TUNNEL (850m)',
    minX: -19.0,
    maxX: 19.0,
    minZ: -858.0,
    maxZ: -824.0,
  },

  // Need-for-Speed 850m Northbound Highway Run weaving through curves, roadblocks & chicanes!
  roadLoopWaypoints: [
    { x: 16.0, z: -32.0 },
    { x: 11.0, z: -85.0 },
    { x: -7.0, z: -135.0 },
    { x: -6.0, z: -195.0 },
    { x: 2.0, z: -254.0 },
    { x: 7.0, z: -320.0 },
    { x: -3.5, z: -394.0 },
    { x: 8.5, z: -455.0 },
    { x: 7.5, z: -522.0 },
    { x: -7.0, z: -582.0 },
    { x: -5.0, z: -645.0 },
    { x: 0.0, z: -736.0 },
    { x: 7.5, z: -786.0 },
    { x: 0.0, z: -842.0 },
  ],

  interceptorSpawns: [
    { x: -12.0, z: -42.0, yaw: 0 }, // West-lane interceptor joining chase right at breakout
    { x: 14.0, z: -64.0, yaw: 0 },  // East-lane interceptor closing ahead
  ],

  attackerSpawns: [
    // Squad 1 (South Staging Center)
    { x: 0.0, z: 17.2, yaw: 0 },
    { x: -1.8, z: 17.8, yaw: 0 },
    { x: 1.8, z: 17.8, yaw: 0 },
    // Squad 2 (South-West Staging for 2v2 / 3v3 scenarios)
    { x: -9.0, z: 16.8, yaw: 0 },
    { x: -10.8, z: 17.6, yaw: 0 },
    { x: -7.2, z: 17.6, yaw: 0 },
    // Squad 3 (South-East Staging)
    { x: 9.0, z: 16.8, yaw: 0 },
    { x: 7.2, z: 17.6, yaw: 0 },
    { x: 10.8, z: 17.6, yaw: 0 },
  ],

  defenderSpawns: [
    // Lobby Overlook (facing South toward Main Entry)
    { x: -1.2, z: 3.4, yaw: Math.PI, holdYaw: Math.PI },
    // Security Office Flank (facing West across half-wall into Lobby)
    { x: 7.4, z: 6.8, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    // Central Hallway West-Mid (covering Side Service & Lobby Arch)
    { x: -6.8, z: -1.2, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    // Vault Room Anchor (covering Vault Choke Door)
    { x: -5.8, z: -6.4, yaw: Math.PI * 0.85, holdYaw: Math.PI * 0.85 },
    // East Vestibule / Vault Side Guard
    { x: 8.6, z: -6.8, yaw: Math.PI / 2, holdYaw: Math.PI / 2 },
    // Extra defenders for multi-squad scenarios
    { x: 11.4, z: 4.2, yaw: Math.PI, holdYaw: Math.PI },
    { x: -13.0, z: -6.5, yaw: -Math.PI / 2, holdYaw: -Math.PI / 2 },
    { x: 2.2, z: -6.2, yaw: Math.PI, holdYaw: Math.PI },
    { x: 8.0, z: -14.8, yaw: -Math.PI / 2, holdYaw: -Math.PI / 2 },
  ],

  reinforcementSpawns: [
    // Exterior response squad spawns near South-East & West flank when Alarm trips
    { x: 11.5, z: 15.8, yaw: Math.PI * 0.15 },
    { x: -17.6, z: 8.5, yaw: 0 },
  ],

  vipSpawn: { x: -6.8, z: -8.2, yaw: Math.PI },

  roomLabels: [
    { id: 'lbl_stage', name: 'EXTERIOR STAGING', x: 0, z: 16.5 },
    { id: 'lbl_lobby', name: 'MAIN LOBBY', x: -3.5, z: 7.8 },
    { id: 'lbl_sec', name: 'SECURITY OFFICE', x: 10.2, z: 7.8 },
    { id: 'lbl_hall', name: 'CENTRAL HALLWAY', x: 0.0, z: -1.0 },
    { id: 'lbl_server', name: 'SERVER ALCOVE', x: -13.0, z: -7.0 },
    { id: 'lbl_vault', name: 'VAULT ROOM', x: -3.0, z: -9.4 },
    { id: 'lbl_vestibule', name: 'EXIT VESTIBULE', x: 10.0, z: -7.0 },
    { id: 'lbl_alley', name: 'GETAWAY ALLEY', x: 12.6, z: -16.0 },
  ],
};
