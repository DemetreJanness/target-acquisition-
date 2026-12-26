import * as THREE from 'three';
import { WEAPON_CAMOS, type WeaponCamoId } from '../sim/customization';
import type { CameraMode, MatchSnapshot } from '../sim/types';
import type { WeaponId } from '../sim/weapons';

/**
 * Dual-Mode Camera Controller (`Tab` toggle):
 * - Top-Down Tactical Blueprint Camera (WASD/Arrow pan + wheel zoom, crisp high-angle overview)
 * - First-Person Commander Camera (smooth stand/crouch eye height, recoil kick, detailed 8-weapon 3D viewmodels)
 * - Always-FPS Cockpit Driving Cam (3D dash, rotating steering wheel, RPM/NOS LEDs, A-pillars) <-> Chase Cam (`[C]`)
 * Never resets or teleports units on toggle.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'topdown';
  public chaseCamMode: 'cockpit' | 'chase' = 'cockpit';

  private topDownTarget = new THREE.Vector3(0, 0, 2);
  private topDownHeight = 36;
  private baseFov = 74;
  private currentEyeY = 1.56;
  private currentRoll = 0;
  private currentLean = 0;
  private lastDroneYaw = 0;
  private droneRoll = 0;

  // 1.4s Cinematic Deploy Dive-In Zoom (Top-Down -> FPS eye swoop)
  private deployDiveActive = false;
  private deployDiveElapsed = 0;
  private readonly deployDiveDuration = 1.4;
  private readonly deployDiveStartPos = new THREE.Vector3();
  private readonly deployDiveStartQuat = new THREE.Quaternion();
  private deployDiveStartFov = 60;
  private readonly deployDiveTargetPos = new THREE.Vector3();
  private readonly deployDiveTargetQuat = new THREE.Quaternion();
  private readonly deployDiveTargetEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Dynamic Driver chase/cockpit cam smooth follow, slow-mo cinematic orbit & capped FOV state
  private chaseCamInitialized = false;
  private chaseCamPos = new THREE.Vector3();
  private chaseLookPos = new THREE.Vector3();
  private chaseCamYaw = 0;
  private driftLookAhead = 0;
  private lastChaseGear = 1;
  private gearShiftPulse = 0;
  private wasChaseBoosting = false;
  private nosSurgePulse = 0;
  private chaseShakeSmooth = 0;
  private bustOrbitElapsed = 0;
  private readonly chaseDesiredPos = new THREE.Vector3();
  private readonly chaseDesiredLook = new THREE.Vector3();

  // Detailed 8-weapon 3D FPS viewmodel rig attached to camera (supports live Weapon Camo Finishes & Attachments!)
  private readonly weaponRig = new THREE.Group();
  private readonly weaponModels = new Map<WeaponId, THREE.Group>();
  private readonly weaponMagMeshes = new Map<WeaponId, { mesh: THREE.Mesh; baseY: number }>();
  private readonly weaponSuppressorMeshes = new Map<WeaponId, THREE.Mesh>();
  private weaponFlashlight!: THREE.SpotLight;
  private weaponFlashlightTarget!: THREE.Object3D;
  private weaponFlashlightLens!: THREE.Mesh;
  private weaponBodyMat!: THREE.MeshStandardMaterial;
  private weaponAccentMat!: THREE.MeshStandardMaterial;
  private activeWeaponId: WeaponId = 'carbine';
  private recoilKickZ = 0;
  private recoilRiseX = 0;
  private sprintTuck = 0;

  // First-Person 3D Cockpit Rig attached to camera (visible in cockpit driving mode)
  private readonly cockpitRig = new THREE.Group();
  private readonly steeringWheelGroup = new THREE.Group();
  private rpmBarMesh!: THREE.Mesh;
  private rpmBarMat!: THREE.MeshBasicMaterial;
  private nosBarMesh!: THREE.Mesh;
  private policeStrobeLeft!: THREE.MeshBasicMaterial;
  private policeStrobeRight!: THREE.MeshBasicMaterial;
  private policeStrobeGroup = new THREE.Group();
  private cockpitSteerSmooth = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.08, 460);
    this.camera.rotation.order = 'YXZ';
    this.buildAllWeaponViewmodels();
    this.buildCockpitRig();
    this.camera.add(this.weaponRig);
    this.camera.add(this.cockpitRig);
  }

  public toggleChaseCamMode(): 'cockpit' | 'chase' {
    this.chaseCamMode = this.chaseCamMode === 'cockpit' ? 'chase' : 'cockpit';
    this.chaseCamInitialized = false;
    return this.chaseCamMode;
  }

  public setChaseCamMode(next: 'cockpit' | 'chase'): void {
    if (this.chaseCamMode !== next) {
      this.chaseCamMode = next;
      this.chaseCamInitialized = false;
    }
  }

  public setWeaponCamo(camoId: WeaponCamoId): void {
    const preset = WEAPON_CAMOS.find((c) => c.id === camoId) ?? WEAPON_CAMOS[0];
    if (!preset) return;
    this.weaponBodyMat?.color.setHex(preset.bodyNum);
    this.weaponAccentMat?.color.setHex(preset.accentNum);
  }

  private buildAllWeaponViewmodels(): void {
    this.weaponBodyMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.44, metalness: 0.56 });
    this.weaponAccentMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.36, metalness: 0.65 });
    const bodyDark = this.weaponBodyMat;
    const receiverMid = this.weaponAccentMat;
    const metalLight = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.28, metalness: 0.8 });
    const polymer = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.72, metalness: 0.15 });
    const holoFrameMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.45, metalness: 0.65 });
    const ammoBoxGreen = new THREE.MeshStandardMaterial({ color: 0x2d4a2b, roughness: 0.65, metalness: 0.25 });
    const holoRed = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
    const holoCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const tritiumGreen = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    const goldSight = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

    const addBox = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      rotX = 0
    ): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      if (rotX !== 0) m.rotation.x = rotX;
      parent.add(m);
      return m;
    };

    const addCyl = (
      parent: THREE.Group,
      rt: number,
      rb: number,
      len: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material
    ): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, 10), mat);
      m.rotation.x = Math.PI / 2;
      m.position.set(x, y, z);
      parent.add(m);
      return m;
    };

    // Open-window holographic red-dot sight housing for crisp ADS sight picture
    const addHoloSight = (parent: THREE.Group, x: number, y: number, z: number, dotMat: THREE.Material): void => {
      addBox(parent, 0.042, 0.008, 0.068, x, y - 0.015, z, holoFrameMat); // base mount
      addBox(parent, 0.006, 0.032, 0.056, x - 0.018, y + 0.002, z, holoFrameMat); // left hood wall
      addBox(parent, 0.006, 0.032, 0.056, x + 0.018, y + 0.002, z, holoFrameMat); // right hood wall
      addBox(parent, 0.042, 0.005, 0.056, x, y + 0.018, z, holoFrameMat); // top hood arch
      addBox(parent, 0.006, 0.006, 0.006, x, y + 0.002, z + 0.012, dotMat); // glowing reticle dot
    };

    const bx = 0.21;
    const by = -0.21;
    const bz = -0.44;

    // 1. USP-9MM (pistol)
    const pistol = new THREE.Group();
    addBox(pistol, 0.042, 0.052, 0.24, bx, by + 0.02, bz, bodyDark);
    addBox(pistol, 0.036, 0.028, 0.22, bx, by - 0.015, bz + 0.01, polymer);
    const pistolMag = addBox(pistol, 0.03, 0.095, 0.05, bx, by - 0.068, bz + 0.08, receiverMid, 0.22);
    this.weaponMagMeshes.set('pistol', { mesh: pistolMag, baseY: by - 0.068 });
    addCyl(pistol, 0.014, 0.014, 0.12, bx, by + 0.024, bz - 0.16, receiverMid);
    addBox(pistol, 0.008, 0.008, 0.008, bx, by + 0.05, bz - 0.1, tritiumGreen);
    this.weaponModels.set('pistol', pistol);

    // 2. D-50 Hand Cannon (deagle)
    const deagle = new THREE.Group();
    addBox(deagle, 0.052, 0.064, 0.30, bx, by + 0.025, bz - 0.02, receiverMid);
    addBox(deagle, 0.046, 0.032, 0.26, bx, by - 0.018, bz, bodyDark);
    const deagleMag = addBox(deagle, 0.036, 0.105, 0.056, bx, by - 0.072, bz + 0.085, polymer, 0.2);
    this.weaponMagMeshes.set('deagle', { mesh: deagleMag, baseY: by - 0.072 });
    addBox(deagle, 0.012, 0.012, 0.012, bx, by + 0.062, bz - 0.15, goldSight);
    this.weaponModels.set('deagle', deagle);

    // 3. MP5-SD (smg)
    const smg = new THREE.Group();
    addBox(smg, 0.054, 0.072, 0.32, bx, by + 0.005, bz, bodyDark);
    addCyl(smg, 0.024, 0.024, 0.22, bx, by + 0.012, bz - 0.25, polymer); // integrated suppressor
    const smgMag = addBox(smg, 0.026, 0.13, 0.04, bx, by - 0.09, bz - 0.06, receiverMid, -0.18);
    this.weaponMagMeshes.set('smg', { mesh: smgMag, baseY: by - 0.09 });
    addHoloSight(smg, bx, by + 0.058, bz + 0.02, holoRed);
    this.weaponModels.set('smg', smg);

    // 4. P90-TR (p90)
    const p90 = new THREE.Group();
    addBox(p90, 0.064, 0.092, 0.36, bx, by - 0.005, bz + 0.01, bodyDark);
    const p90Mag = addBox(p90, 0.048, 0.026, 0.26, bx, by + 0.052, bz - 0.01, receiverMid); // top bullpup mag
    this.weaponMagMeshes.set('p90', { mesh: p90Mag, baseY: by + 0.052 });
    addCyl(p90, 0.016, 0.016, 0.12, bx, by + 0.01, bz - 0.22, metalLight);
    addHoloSight(p90, bx, by + 0.082, bz - 0.04, holoRed);
    this.weaponModels.set('p90', p90);

    // 5. M1014 (shotgun)
    const shotgun = new THREE.Group();
    addBox(shotgun, 0.062, 0.076, 0.34, bx, by, bz + 0.02, bodyDark);
    addCyl(shotgun, 0.018, 0.018, 0.36, bx, by + 0.02, bz - 0.28, receiverMid);
    addCyl(shotgun, 0.016, 0.016, 0.32, bx, by - 0.014, bz - 0.26, polymer); // tube mag
    const shotHandguard = addBox(shotgun, 0.066, 0.05, 0.18, bx, by - 0.014, bz - 0.24, polymer);
    this.weaponMagMeshes.set('shotgun', { mesh: shotHandguard, baseY: by - 0.014 });
    addHoloSight(shotgun, bx, by + 0.055, bz + 0.02, holoRed);
    this.weaponModels.set('shotgun', shotgun);

    // 6. M4A1 (carbine)
    const carbine = new THREE.Group();
    addBox(carbine, 0.062, 0.082, 0.34, bx, by, bz + 0.01, bodyDark);
    addBox(carbine, 0.052, 0.056, 0.24, bx, by + 0.006, bz - 0.25, receiverMid); // railed handguard
    addCyl(carbine, 0.013, 0.013, 0.18, bx, by + 0.012, bz - 0.42, metalLight);
    const carbineMag = addBox(carbine, 0.03, 0.13, 0.052, bx, by - 0.095, bz - 0.05, polymer, -0.12);
    this.weaponMagMeshes.set('carbine', { mesh: carbineMag, baseY: by - 0.095 });
    addHoloSight(carbine, bx, by + 0.062, bz + 0.02, holoRed);
    this.weaponModels.set('carbine', carbine);

    // 7. M249 SAW (lmg)
    const lmg = new THREE.Group();
    addBox(lmg, 0.088, 0.098, 0.40, bx + 0.01, by - 0.01, bz + 0.02, bodyDark);
    addBox(lmg, 0.072, 0.068, 0.26, bx + 0.01, by + 0.004, bz - 0.28, receiverMid); // ventilated shroud
    addCyl(lmg, 0.018, 0.018, 0.22, bx + 0.01, by + 0.01, bz - 0.46, metalLight);
    const lmgMag = addBox(lmg, 0.11, 0.11, 0.13, bx + 0.01, by - 0.105, bz - 0.04, ammoBoxGreen); // belt ammo drum
    this.weaponMagMeshes.set('lmg', { mesh: lmgMag, baseY: by - 0.105 });
    addHoloSight(lmg, bx + 0.01, by + 0.066, bz + 0.03, holoRed);
    this.weaponModels.set('lmg', lmg);

    // 8. AWP Marksman (sniper)
    const sniper = new THREE.Group();
    addBox(sniper, 0.058, 0.078, 0.42, bx, by - 0.005, bz + 0.02, bodyDark); // camo chassis
    const sniperMag = addBox(sniper, 0.032, 0.09, 0.07, bx, by - 0.075, bz - 0.04, receiverMid);
    this.weaponMagMeshes.set('sniper', { mesh: sniperMag, baseY: by - 0.075 });
    addCyl(sniper, 0.015, 0.017, 0.44, bx, by + 0.02, bz - 0.36, receiverMid); // long fluted barrel
    addBox(sniper, 0.032, 0.026, 0.055, bx, by + 0.02, bz - 0.59, metalLight); // muzzle brake
    addCyl(sniper, 0.024, 0.022, 0.24, bx, by + 0.078, bz - 0.04, polymer); // scope tube
    addBox(sniper, 0.008, 0.008, 0.008, bx, by + 0.078, bz + 0.082, holoCyan);
    this.weaponModels.set('sniper', sniper);

    // Toggleable cylindrical 3D Suppressor per weapon barrel tip
    const suppressorMat = new THREE.MeshStandardMaterial({ color: 0x0b1120, roughness: 0.55, metalness: 0.5 });
    const muzzleOffsets: Record<WeaponId, { x: number; y: number; z: number; r: number; len: number }> = {
      pistol: { x: bx, y: by + 0.024, z: bz - 0.27, r: 0.017, len: 0.16 },
      deagle: { x: bx, y: by + 0.025, z: bz - 0.26, r: 0.02, len: 0.18 },
      smg: { x: bx, y: by + 0.012, z: bz - 0.39, r: 0.024, len: 0.14 },
      p90: { x: bx, y: by + 0.01, z: bz - 0.35, r: 0.019, len: 0.16 },
      shotgun: { x: bx, y: by + 0.02, z: bz - 0.54, r: 0.024, len: 0.18 },
      carbine: { x: bx, y: by + 0.012, z: bz - 0.59, r: 0.019, len: 0.19 },
      lmg: { x: bx + 0.01, y: by + 0.01, z: bz - 0.65, r: 0.022, len: 0.2 },
      sniper: { x: bx, y: by + 0.02, z: bz - 0.70, r: 0.021, len: 0.22 },
    };

    for (const [id, group] of this.weaponModels.entries()) {
      const m = muzzleOffsets[id];
      const sup = addCyl(group, m.r, m.r, m.len, m.x, m.y, m.z, suppressorMat);
      sup.visible = false;
      this.weaponSuppressorMeshes.set(id, sup);

      group.visible = id === this.activeWeaponId;
      this.weaponRig.add(group);
    }

    // Tactical Weapon Flashlight (real Three.js SpotLight + glowing lens dot attached to camera/weaponRig)
    this.weaponFlashlight = new THREE.SpotLight(0xfff6e5, 3.4, 28, Math.PI / 5.5, 0.42, 1.3);
    this.weaponFlashlight.position.set(bx, by + 0.02, bz - 0.14);
    this.weaponFlashlight.visible = false;
    this.weaponFlashlightTarget = new THREE.Object3D();
    this.weaponFlashlightTarget.position.set(0, 0, -12);
    this.weaponFlashlight.target = this.weaponFlashlightTarget;
    this.camera.add(this.weaponFlashlight);
    this.camera.add(this.weaponFlashlightTarget);

    this.weaponFlashlightLens = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.016, 0.012),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb })
    );
    this.weaponFlashlightLens.position.set(bx + 0.032, by + 0.005, bz - 0.18);
    this.weaponFlashlightLens.visible = false;
    this.weaponRig.add(this.weaponFlashlightLens);

    this.weaponRig.visible = false;
  }

  private setActiveWeaponModel(weaponId: WeaponId): void {
    if (this.activeWeaponId === weaponId) return;
    this.activeWeaponId = weaponId;
    for (const [id, group] of this.weaponModels.entries()) {
      group.visible = id === weaponId;
    }
  }

  private buildCockpitRig(): void {
    const dashMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.78, metalness: 0.2 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.45 });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x0b1120, roughness: 0.85, metalness: 0.15 });
    const wheelRimMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.6, metalness: 0.35 });
    const wheelSpokeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.35, metalness: 0.75 });
    const topMarkerMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    // Ultra-clean unobstructed 3D Cockpit dashboard + wide A-pillars
    const dashBase = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.22, 0.44), dashMat);
    dashBase.position.set(0, -0.49, -0.68);
    this.cockpitRig.add(dashBase);

    const dashCowling = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.095, 0.24), trimMat);
    dashCowling.position.set(-0.02, -0.355, -0.66);
    this.cockpitRig.add(dashCowling);

    // Wide, slim A-pillar windshield frame keeping the forward highway 100% open & readable
    const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.042, 1.04, 0.055), pillarMat);
    leftPillar.position.set(-0.84, 0.08, -0.64);
    leftPillar.rotation.z = -0.22;
    this.cockpitRig.add(leftPillar);

    const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.042, 1.04, 0.055), pillarMat);
    rightPillar.position.set(0.84, 0.08, -0.64);
    rightPillar.rotation.z = 0.22;
    this.cockpitRig.add(rightPillar);

    const roofHeader = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.045, 0.075), pillarMat);
    roofHeader.position.set(0, 0.56, -0.62);
    this.cockpitRig.add(roofHeader);

    // Digital instrument cluster: RPM/Speed LED bar + Cyan NOS LED bar
    const clusterBg = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.06, 0.015),
      new THREE.MeshBasicMaterial({ color: 0x020617 })
    );
    clusterBg.position.set(-0.02, -0.35, -0.535);
    this.cockpitRig.add(clusterBg);

    this.rpmBarMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    this.rpmBarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.015, 0.018), this.rpmBarMat);
    this.rpmBarMesh.position.set(-0.02, -0.338, -0.53);
    this.cockpitRig.add(this.rpmBarMesh);

    this.nosBarMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.30, 0.013, 0.018),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    this.nosBarMesh.position.set(-0.02, -0.362, -0.53);
    this.cockpitRig.add(this.nosBarMesh);

    // Police Interceptor hood/dash lightbar reflection strips (visible only when driving Interceptor!)
    this.policeStrobeLeft = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.7 });
    this.policeStrobeRight = new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.7 });
    const strobeL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.012, 0.08), this.policeStrobeLeft);
    strobeL.position.set(-0.28, -0.365, -0.82);
    const strobeR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.012, 0.08), this.policeStrobeRight);
    strobeR.position.set(0.28, -0.365, -0.82);
    this.policeStrobeGroup.add(strobeL, strobeR);
    this.policeStrobeGroup.visible = false;
    this.cockpitRig.add(this.policeStrobeGroup);

    // 3D Steering Wheel (rotates smoothly with chase.steerAngle!)
    this.steeringWheelGroup.position.set(-0.02, -0.40, -0.48);
    this.steeringWheelGroup.rotation.x = 0.24;

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.017, 10, 24), wheelRimMat);
    this.steeringWheelGroup.add(rim);

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.032, 12), trimMat);
    hub.rotation.x = Math.PI / 2;
    this.steeringWheelGroup.add(hub);

    const spokeL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.022, 0.016), wheelSpokeMat);
    spokeL.position.set(-0.08, -0.01, 0);
    const spokeR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.022, 0.016), wheelSpokeMat);
    spokeR.position.set(0.08, -0.01, 0);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.13, 0.016), wheelSpokeMat);
    spokeB.position.set(0, -0.08, 0);
    const topStripe = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.032, 0.038), topMarkerMat);
    topStripe.position.set(0, 0.165, 0);
    this.steeringWheelGroup.add(spokeL, spokeR, spokeB, topStripe);

    this.cockpitRig.add(this.steeringWheelGroup);
    this.cockpitRig.visible = false;
  }

  public setMode(nextMode: CameraMode, snapshot: MatchSnapshot): void {
    this.mode = nextMode;
    this.deployDiveActive = false;
    this.chaseCamInitialized = false;
    this.chaseShakeSmooth = 0;
    this.camera.up.set(0, 1, 0);
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);

    if (nextMode === 'topdown') {
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
      this.weaponRig.visible = false;
      if (cmd) {
        this.topDownTarget.set(
          Math.max(-14, Math.min(14, cmd.position.x)),
          0,
          Math.max(-14, Math.min(14, cmd.position.z))
        );
      }
    } else {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
      this.weaponRig.visible = true;
      if (cmd) {
        this.currentEyeY = cmd.crouching ? 1.0 : 1.56;
      }
    }
  }

  public setBaseFov(fov: number): void {
    const clamped = Math.max(65, Math.min(100, Number.isFinite(fov) ? fov : 74));
    this.baseFov = clamped;
    if (this.mode === 'fps' && !this.deployDiveActive) {
      this.camera.fov = clamped;
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * Smooth 1.4s cinematic dive-in zoom from Top-Down Planning straight into FPS Commander eye view.
   */
  public beginDeployDiveToFps(): void {
    if (this.mode !== 'topdown') return;
    this.deployDiveStartPos.copy(this.camera.position);
    this.deployDiveStartQuat.copy(this.camera.quaternion);
    this.deployDiveStartFov = this.camera.fov;
    this.deployDiveElapsed = 0;
    this.deployDiveActive = true;
    this.mode = 'fps';
    this.weaponRig.visible = false;
  }

  public panTopDown(dx: number, dz: number, dt: number): void {
    if (this.mode !== 'topdown') return;
    const panSpeed = 16 + this.topDownHeight * 0.35;
    this.topDownTarget.x = Math.max(-20, Math.min(20, this.topDownTarget.x + dx * panSpeed * dt));
    this.topDownTarget.z = Math.max(-20, Math.min(20, this.topDownTarget.z + dz * panSpeed * dt));
  }

  public zoomTopDown(deltaY: number): void {
    if (this.mode !== 'topdown') return;
    this.topDownHeight = Math.max(16, Math.min(54, this.topDownHeight + deltaY * 0.025));
  }

  public onResize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  public update(snapshot: MatchSnapshot, dt: number): void {
    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    // 1. Final Kill Slow-Mo Replay Cam (3.6s dramatic tracking sweep + telephoto orbit on round end!)
    const replay = snapshot.finalKillReplay;
    if (replay?.active && replay.timer > 0) {
      this.deployDiveActive = false;
      this.weaponRig.visible = false;
      this.cockpitRig.visible = false;
      if (this.weaponFlashlight) this.weaponFlashlight.visible = false;
      const dur = Math.max(0.1, replay.duration || 3.6);
      const progress = Math.max(0, Math.min(1, 1 - replay.timer / dur));
      const targetFov = 44;
      if (Math.abs(this.camera.fov - targetFov) > 0.08) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, safeDt * 8);
        this.camera.updateProjectionMatrix();
      }
      const sp = replay.shooterPos;
      const tp = replay.targetPos;
      const dx = tp.x - sp.x;
      const dz = tp.z - sp.z;
      const baseAngle = Math.atan2(dx, dz);

      if (progress < 0.48) {
        const t = progress / 0.48;
        const ease = t * t * (3 - 2 * t);
        const sideX = Math.cos(baseAngle) * 1.4 * (1 - ease * 0.4);
        const sideZ = -Math.sin(baseAngle) * 1.4 * (1 - ease * 0.4);
        const camX = sp.x + dx * (ease * 0.72) + sideX - Math.sin(baseAngle) * 2.4 * (1 - ease);
        const camY = 1.85 + Math.sin(ease * Math.PI) * 0.65;
        const camZ = sp.z + dz * (ease * 0.72) + sideZ - Math.cos(baseAngle) * 2.4 * (1 - ease);
        this.camera.position.set(camX, camY, camZ);
      } else {
        const t = (progress - 0.48) / 0.52;
        const orbitAngle = baseAngle + 0.45 + t * 1.35;
        const radius = 4.2;
        this.camera.position.set(
          tp.x + Math.sin(orbitAngle) * radius,
          tp.y + 1.85 + Math.sin(t * Math.PI) * 0.4,
          tp.z + Math.cos(orbitAngle) * radius
        );
      }
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(tp.x, tp.y + 1.1, tp.z);
      return;
    }

    // 2. Live Recon Camera (Planning or Buyable Live Recon Drone | Enforcer CCTV!)
    const recon = snapshot.reconState;
    if (recon?.active) {
      this.deployDiveActive = false;
      this.weaponRig.visible = false;
      this.cockpitRig.visible = false;
      if (this.weaponFlashlight) this.weaponFlashlight.visible = false;
      this.camera.up.set(0, 1, 0);

      if (recon.mode === 'drone') {
        const targetFov = 94;
        if (Math.abs(this.camera.fov - targetFov) > 0.1) {
          this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, safeDt * 12);
          this.camera.updateProjectionMatrix();
        }
        const dp = recon.dronePos;
        const dronePitch = recon.dronePitch ?? -0.06;
        let yawDelta = recon.droneYaw - this.lastDroneYaw;
        while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
        while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
        this.lastDroneYaw = recon.droneYaw;
        const targetBank = Math.max(-0.14, Math.min(0.14, (yawDelta / safeDt) * 0.045));
        this.droneRoll += (targetBank - this.droneRoll) * Math.min(1, safeDt * 10);

        this.camera.position.set(dp.x, Math.max(0.35, dp.y), dp.z);
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(dronePitch, recon.droneYaw, this.droneRoll);
        return;
      }

      // Enforcer CCTV Camera Feed
      const cams = snapshot.securityCameras.filter((c) => c.alive);
      const activeCam =
        cams.length > 0
          ? cams[Math.abs(recon.activeCamIdx) % cams.length]
          : snapshot.securityCameras[0];
      const targetFov = 68;
      if (Math.abs(this.camera.fov - targetFov) > 0.1) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, safeDt * 12);
        this.camera.updateProjectionMatrix();
      }
      if (activeCam) {
        this.camera.position.set(
          activeCam.position.x,
          Math.max(1.8, activeCam.position.y - 0.12),
          activeCam.position.z
        );
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = activeCam.yaw;
        this.camera.rotation.x = -0.34;
        this.camera.rotation.z = 0;
        return;
      }
    }

    const chaseVan = snapshot.chase.active
      ? (snapshot.chase.playerVehicleId
          ? snapshot.chase.vehicles.find((v) => v.id === snapshot.chase.playerVehicleId)
          : undefined) ?? snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van')
      : undefined;

    if (chaseVan) {
      this.deployDiveActive = false;
      if (this.weaponFlashlight) this.weaponFlashlight.visible = false;
      if (this.mode === 'topdown') {
        this.chaseCamInitialized = false;
        this.weaponRig.visible = false;
        this.cockpitRig.visible = false;
        this.camera.up.set(0, 1, 0);
        const chaseAlt = Math.max(42, this.topDownHeight + 10);
        this.camera.position.set(
          chaseVan.position.x,
          chaseAlt,
          chaseVan.position.z + chaseAlt * 0.22
        );
        this.camera.lookAt(chaseVan.position.x, 0, chaseVan.position.z);
        return;
      }

      // 1.2s Dramatic Slow-Mo Orbit Camera on Takedown or Bust!
      const cineTarget = snapshot.chase.cinematicTarget;
      const cineTimer = snapshot.chase.cinematicTimer ?? 0;
      const isRoundOverBust = snapshot.roundOver && snapshot.chase.cinematicKind === 'busted';
      if (isRoundOverBust) {
        this.bustOrbitElapsed = Math.min(1.2, this.bustOrbitElapsed + Math.min(0.05, Math.max(0.001, dt)));
      } else {
        this.bustOrbitElapsed = 0;
      }
      const orbitActive =
        cineTarget != null &&
        ((cineTimer > 0 && !snapshot.roundOver) || (isRoundOverBust && this.bustOrbitElapsed < 1.2));

      if (orbitActive && cineTarget) {
        this.weaponRig.visible = false;
        this.cockpitRig.visible = false;
        const safeDt = Math.min(0.05, Math.max(0.001, dt));
        const progress = isRoundOverBust
          ? this.bustOrbitElapsed / 1.2
          : Math.max(0, Math.min(1, 1 - cineTimer / 1.2));
        const baseAngle = chaseVan.yaw + 0.55;
        const orbitAngle = baseAngle + progress * 1.65;
        const radius = snapshot.chase.cinematicKind === 'busted' ? 6.8 : 7.4;
        const orbitHeight = 2.65 + Math.sin(progress * Math.PI) * 0.85;

        const targetFov = 56;
        if (Math.abs(this.camera.fov - targetFov) > 0.1) {
          this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, safeDt * 10);
          this.camera.updateProjectionMatrix();
        }
        this.chaseDesiredPos.set(
          cineTarget.x + Math.sin(orbitAngle) * radius,
          cineTarget.y + orbitHeight,
          cineTarget.z + Math.cos(orbitAngle) * radius
        );
        this.camera.position.lerp(this.chaseDesiredPos, Math.min(1, safeDt * 9));
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(cineTarget.x, cineTarget.y + 0.3, cineTarget.z);
        return;
      }

      const jumpY = chaseVan.jumpY ?? chaseVan.position.y ?? 0;

      if (snapshot.chase.seat === 'driver') {
        this.weaponRig.visible = false;
        const safeDt = Math.min(0.05, Math.max(0.001, dt));
        const speedAbs = Math.abs(chaseVan.speed);
        const speedNorm = Math.min(1, speedAbs / 38);

        // Gear upshift & NOS ignition pulses (subtle tactile feedback)
        if (this.chaseCamInitialized) {
          if (chaseVan.gear > this.lastChaseGear && chaseVan.speed > 5.0) {
            this.gearShiftPulse = 1.0;
          }
          if (chaseVan.boosting && !this.wasChaseBoosting) {
            this.nosSurgePulse = 1.0;
          }
        }
        this.lastChaseGear = chaseVan.gear;
        this.wasChaseBoosting = chaseVan.boosting;
        this.gearShiftPulse *= Math.exp(-safeDt * 9.0);
        this.nosSurgePulse *= Math.exp(-safeDt * 5.5);

        // Clean capped FOV surge: base 64° -> max 78° under NOS (no fisheye distortion!)
        const rawTargetFov =
          64 +
          speedNorm * 6.5 +
          (chaseVan.boosting ? 5.5 : 0) +
          this.nosSurgePulse * 2.0 +
          this.gearShiftPulse * 1.1 +
          Math.min(2.2, jumpY * 0.65);
        const targetFov = Math.min(78, rawTargetFov);
        if (Math.abs(this.camera.fov - targetFov) > 0.05) {
          const fovLerp = 1 - Math.exp(-(targetFov > this.camera.fov ? 8.0 : 5.5) * safeDt);
          this.camera.fov += (targetFov - this.camera.fov) * fovLerp;
          this.camera.updateProjectionMatrix();
        }

        // Tamed micro-bump camera shake (~80% cut, zero idle/speed jitter, fast exponential decay)
        const targetShake = Math.min(0.6, snapshot.chase.cameraShake + this.nosSurgePulse * 0.14);
        if (targetShake > this.chaseShakeSmooth) {
          this.chaseShakeSmooth = targetShake;
        } else {
          this.chaseShakeSmooth *= Math.exp(-safeDt * 12.0);
        }
        const shakeAmp = this.chaseShakeSmooth > 0.005 ? this.chaseShakeSmooth : 0;
        const sx = shakeAmp > 0 ? Math.sin(snapshot.timeSeconds * 24) * shakeAmp * 0.055 : 0;
        const sy = shakeAmp > 0 ? Math.cos(snapshot.timeSeconds * 19) * shakeAmp * 0.04 : 0;

        // First-Person 3D Cockpit Driving Mode (default!)
        if (this.chaseCamMode === 'cockpit') {
          this.cockpitRig.visible = true;
          const fwdX = -Math.sin(chaseVan.yaw);
          const fwdZ = -Math.cos(chaseVan.yaw);
          const eyeX = chaseVan.position.x + fwdX * 0.55 + sx * 0.35;
          const eyeY = 1.48 + jumpY + sy * 0.35;
          const eyeZ = chaseVan.position.z + fwdZ * 0.55;

          this.camera.position.set(eyeX, eyeY, eyeZ);
          this.camera.up.set(0, 1, 0);
          const lookYaw = chaseVan.yaw + (chaseVan.steerAngle * 0.08);
          this.camera.lookAt(
            eyeX - Math.sin(lookYaw) * 28.0,
            eyeY - 0.12 + chaseVan.bodyPitch * 1.4,
            eyeZ - Math.cos(lookYaw) * 28.0
          );

          // Animate 3D steering wheel, RPM/NOS LEDs & Police Interceptor hood strobe reflection
          const rawSteer = snapshot.chase.steerAngle ?? chaseVan.steerAngle / 0.56;
          this.cockpitSteerSmooth +=
            (Math.max(-1, Math.min(1, rawSteer)) - this.cockpitSteerSmooth) *
            (1 - Math.exp(-14 * safeDt));
          this.steeringWheelGroup.rotation.z = this.cockpitSteerSmooth * 1.15;

          const rpmFill = Math.max(0.08, Math.min(1, chaseVan.rpm));
          this.rpmBarMesh.scale.x = rpmFill;
          this.rpmBarMesh.position.x = -0.02 - (1 - rpmFill) * 0.15;
          if (rpmFill > 0.85) this.rpmBarMat.color.setHex(0xef4444);
          else if (rpmFill > 0.6) this.rpmBarMat.color.setHex(0xfacc15);
          else this.rpmBarMat.color.setHex(0x22c55e);

          const nosFill = Math.max(0.02, Math.min(1, chaseVan.nitro / 100));
          this.nosBarMesh.scale.x = nosFill;
          this.nosBarMesh.position.x = -0.02 - (1 - nosFill) * 0.15;

          const isCop = snapshot.chase.playerChaseRole === 'interceptor';
          this.policeStrobeGroup.visible = isCop;
          if (isCop) {
            const flash = Math.sin(snapshot.timeSeconds * 16) > 0;
            this.policeStrobeLeft.opacity = flash ? 0.85 : 0.15;
            this.policeStrobeRight.opacity = flash ? 0.15 : 0.85;
          }

          this.chaseCamInitialized = true;
          return;
        }

        // External Chase Camera Mode ([C] toggle)
        this.cockpitRig.visible = false;

        // Smooth exponential chase yaw follow & subtle apex look-ahead
        if (!this.chaseCamInitialized) {
          this.chaseCamYaw = chaseVan.yaw;
          this.driftLookAhead = 0;
        } else {
          let yawErr = chaseVan.yaw - this.chaseCamYaw;
          while (yawErr > Math.PI) yawErr -= Math.PI * 2;
          while (yawErr < -Math.PI) yawErr += Math.PI * 2;
          const yawAlpha = 1 - Math.exp(-(chaseVan.drifting ? 4.8 : 7.5) * safeDt);
          this.chaseCamYaw += yawErr * yawAlpha;
        }

        const rawLookAhead =
          chaseVan.steerAngle * 0.09 + Math.max(-1, Math.min(1, chaseVan.lateralSpeed / 16)) * 0.11;
        const clampedLookAhead = Math.max(-0.14, Math.min(0.14, rawLookAhead));
        this.driftLookAhead += (clampedLookAhead - this.driftLookAhead) * (1 - Math.exp(-6.5 * safeDt));

        // Smooth planted framing: car rests cleanly in lower-center third of viewport
        const backDist =
          7.8 +
          speedNorm * 1.45 +
          (chaseVan.boosting ? 0.85 : 0) +
          this.gearShiftPulse * 0.18 +
          Math.min(1.1, jumpY * 0.25);
        const camHeight =
          3.45 + speedNorm * 0.22 - (chaseVan.boosting ? 0.1 : 0) + jumpY * 0.65;
        const backX = Math.sin(this.chaseCamYaw) * backDist;
        const backZ = Math.cos(this.chaseCamYaw) * backDist;
        const rightX = Math.cos(this.chaseCamYaw);
        const rightZ = -Math.sin(this.chaseCamYaw);
        const latOffset = -this.driftLookAhead * 1.3;

        this.chaseDesiredPos.set(
          chaseVan.position.x + backX + rightX * latOffset,
          camHeight,
          chaseVan.position.z + backZ + rightZ * latOffset
        );

        const lookYaw = this.chaseCamYaw + this.driftLookAhead;
        this.chaseDesiredLook.set(
          chaseVan.position.x - Math.sin(lookYaw) * 14.0,
          1.45 + jumpY * 0.78,
          chaseVan.position.z - Math.cos(lookYaw) * 14.0
        );

        if (!this.chaseCamInitialized) {
          this.chaseCamPos.copy(this.chaseDesiredPos);
          this.chaseLookPos.copy(this.chaseDesiredLook);
          this.chaseCamInitialized = true;
        } else {
          const posAlpha = 1 - Math.exp(-(9.5 + speedNorm * 2.5) * safeDt);
          const lookAlpha = 1 - Math.exp(-12.0 * safeDt);
          this.chaseCamPos.lerp(this.chaseDesiredPos, posAlpha);
          this.chaseLookPos.lerp(this.chaseDesiredLook, lookAlpha);
        }

        this.camera.position.set(
          this.chaseCamPos.x + sx,
          this.chaseCamPos.y + sy,
          this.chaseCamPos.z
        );
        // Rock-steady level horizon (zero dizzying camera roll)
        this.camera.up.set(0, 1, 0);
        this.camera.lookAt(this.chaseLookPos);
        return;
      }

      // Gunner seat: rock-steady gyro-stabilized 360-degree roof mount with Right-Click ADS Zoom (76° -> 44°)!
      this.chaseCamInitialized = false;
      this.cockpitRig.visible = false;
      if (cmd) this.setActiveWeaponModel(cmd.weaponId);
      this.weaponRig.visible = true;
      const rawGunnerAds = Number.isFinite(snapshot.playerAdsBlend)
        ? (snapshot.playerAdsBlend as number)
        : (cmd?.adsBlend ?? 0);
      const gunnerAds = Number.isFinite(rawGunnerAds) ? Math.max(0, Math.min(1, rawGunnerAds)) : 0;
      const targetGunnerFov = 76 + (44 - 76) * gunnerAds;
      if (Math.abs(this.camera.fov - targetGunnerFov) > 0.05) {
        this.camera.fov += (targetGunnerFov - this.camera.fov) * Math.min(1, dt * 14);
        this.camera.updateProjectionMatrix();
      }
      this.camera.up.set(0, 1, 0);
      this.camera.position.set(chaseVan.position.x, 2.35 + jumpY, chaseVan.position.z);
      this.camera.rotation.order = 'YXZ';
      // Gyro-stabilized world-space aim: zero chassis roll/pitch bleed, dampened recoil for crisp tracking
      this.camera.rotation.y = cmd ? cmd.yaw + cmd.recoilYaw * 0.35 : chaseVan.yaw;
      this.camera.rotation.x = cmd ? cmd.pitch + cmd.recoilPitch * 0.35 : 0;
      this.camera.rotation.z = 0;

      const targetKick = cmd && cmd.fireCooldown > 0.06 ? 0.04 * (1 - 0.5 * gunnerAds) : 0;
      this.recoilKickZ += (targetKick - this.recoilKickZ) * Math.min(1, dt * 28);
      const rumbleScale = 1 - 0.75 * gunnerAds;
      const rumble =
        snapshot.chase.cameraShake > 0
          ? Math.sin(snapshot.timeSeconds * 24) * snapshot.chase.cameraShake * 0.0014 * rumbleScale
          : 0;
      this.weaponRig.position.set(
        rumble - gunnerAds * 0.12,
        (cmd?.reloading ? -0.09 : 0) + gunnerAds * 0.04,
        this.recoilKickZ
      );
      this.weaponRig.rotation.x = cmd?.reloading ? -0.45 : (cmd ? cmd.recoilPitch * 0.45 : 0);
      return;
    }

    this.chaseCamInitialized = false;
    this.bustOrbitElapsed = 0;
    this.cockpitRig.visible = false;

    if (this.mode === 'topdown') {
      this.weaponRig.visible = false;
      if (this.weaponFlashlight) this.weaponFlashlight.visible = false;
      // High-angle blueprint perspective (slight southern tilt gives 3D wall/door readability without distorting clicks)
      const tiltZ = this.topDownHeight * 0.24;
      this.camera.position.set(
        this.topDownTarget.x,
        this.topDownHeight,
        this.topDownTarget.z + tiltZ
      );
      this.camera.lookAt(this.topDownTarget.x, 0, this.topDownTarget.z);
      return;
    }

    if (!cmd) return;
    this.setActiveWeaponModel(cmd.weaponId);

    // 1.4s Cinematic Deploy Dive-In Swoop from Top-Down -> FPS Commander eyes
    if (this.deployDiveActive) {
      this.deployDiveElapsed += safeDt;
      const t = Math.min(1, this.deployDiveElapsed / this.deployDiveDuration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      const eyeY = cmd.position.y + (cmd.crouching ? 1.0 : 1.56);
      this.deployDiveTargetPos.set(cmd.position.x, eyeY, cmd.position.z);
      this.deployDiveTargetEuler.set(cmd.pitch, cmd.yaw, 0, 'YXZ');
      this.deployDiveTargetQuat.setFromEuler(this.deployDiveTargetEuler);

      this.camera.position.lerpVectors(this.deployDiveStartPos, this.deployDiveTargetPos, ease);
      this.camera.quaternion.slerpQuaternions(this.deployDiveStartQuat, this.deployDiveTargetQuat, ease);
      this.camera.fov = this.deployDiveStartFov + (this.baseFov - this.deployDiveStartFov) * ease;
      this.camera.updateProjectionMatrix();

      this.weaponRig.visible = t > 0.85 && cmd.alive;
      if (t >= 1) {
        this.deployDiveActive = false;
        this.currentEyeY = eyeY;
      }
      return;
    }

    // Right-Click ADS / Tactical Zoom (74° -> 46° standard, 74° -> 22° AWP Marksman scope!)
    const rawAds = Number.isFinite(snapshot.playerAdsBlend)
      ? (snapshot.playerAdsBlend as number)
      : (cmd.adsBlend ?? 0);
    const adsBlend = cmd.alive && Number.isFinite(rawAds) ? Math.max(0, Math.min(1, rawAds)) : 0;
    const isSniper = cmd.weaponId === 'sniper';
    const adsTargetFov = isSniper ? 22 : 46;
    const targetFov = this.baseFov + (adsTargetFov - this.baseFov) * adsBlend;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
      this.camera.updateProjectionMatrix();
    }

    // Hide 3D viewmodel while scoped into the AWP overlay so sight picture stays crystal clear
    this.weaponRig.visible = cmd.alive && !(isSniper && adsBlend > 0.55);

    // Sync 3D Weapon Attachments: Suppressor, Extended Mag & Tactical Flashlight SpotLight!
    const attachments = snapshot.playerAttachments ?? cmd.attachments;
    const supMesh = this.weaponSuppressorMeshes.get(cmd.weaponId);
    if (supMesh) {
      supMesh.visible = Boolean(attachments?.suppressor);
    }
    const flashlightOn = Boolean(cmd.alive && attachments?.flashlight);
    if (this.weaponFlashlight) {
      this.weaponFlashlight.visible = flashlightOn;
    }
    if (this.weaponFlashlightLens) {
      this.weaponFlashlightLens.visible = flashlightOn;
    }

    const baseEye = cmd.alive
      ? cmd.stance === 'sliding'
        ? 0.88
        : cmd.crouching
          ? 1.0
          : 1.56
      : 0.32;
    const targetEyeY = cmd.position.y + baseEye;
    this.currentEyeY += (targetEyeY - this.currentEyeY) * Math.min(1, dt * 18);

    // Tactical Lean Left/Right (-1..+1) lateral eye peek & subtle head tilt
    const rawLean = Number.isFinite(cmd.lean) ? cmd.lean : (snapshot.playerLean ?? 0);
    const targetLean = cmd.alive && Number.isFinite(rawLean) ? Math.max(-1, Math.min(1, rawLean)) : 0;
    this.currentLean += (targetLean - this.currentLean) * Math.min(1, dt * 14);
    const rightX = Math.cos(cmd.yaw);
    const rightZ = -Math.sin(cmd.yaw);
    const leanOffset = this.currentLean * 0.42;
    const leanDrop = Math.abs(this.currentLean) * 0.06;

    this.camera.position.set(
      cmd.position.x + rightX * leanOffset,
      this.currentEyeY - leanDrop,
      cmd.position.z + rightZ * leanOffset
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = cmd.yaw + cmd.recoilYaw;
    this.camera.rotation.x = cmd.pitch + cmd.recoilPitch;

    // Slide camera roll + tactical lean head tilt
    let targetRoll = -this.currentLean * 0.115;
    if (cmd.stance === 'sliding') {
      const lateralSlide = cmd.slideDir.x * rightX + cmd.slideDir.z * rightZ;
      targetRoll += -lateralSlide * 0.13;
    }
    this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, dt * 14);
    this.camera.rotation.z = this.currentRoll;

    // Crisp recoil kickback, muzzle rise, sprint-tuck diagonal tilt, reload mag drop-and-insert + bolt-rack & ADS alignment
    const bobScale = 1 - 0.75 * adsBlend;
    const firingNow = cmd.fireCooldown > 0.06;
    const targetKick = firingNow ? 0.054 * (1 - 0.35 * adsBlend) : 0;
    const targetRise = firingNow ? 0.085 * (1 - 0.4 * adsBlend) : 0;
    this.recoilKickZ += (targetKick - this.recoilKickZ) * Math.min(1, dt * 28);
    this.recoilRiseX += (targetRise - this.recoilRiseX) * Math.min(1, dt * 24);
    const speed = Math.hypot(cmd.velocity.x, cmd.velocity.z);

    // Sprint-tuck diagonal tilt
    const wantsSprintTuck = cmd.sprinting && !cmd.reloading && adsBlend < 0.12 && speed > 1.5;
    this.sprintTuck += ((wantsSprintTuck ? 1 : 0) - this.sprintTuck) * Math.min(1, dt * 11);

    // 3-Stage Reload Animation: mag drop-out (0..0.38) -> mag insert (0.38..0.72) -> bolt-rack (0.72..1.0)
    let reloadOffY = 0;
    let reloadOffZ = 0;
    let reloadRotX = 0;
    let reloadRotZ = 0;
    const magEntry = this.weaponMagMeshes.get(cmd.weaponId);
    if (cmd.reloading && cmd.reloadDuration > 0.05) {
      const p = 1 - Math.max(0, Math.min(1, cmd.reloadTimer / cmd.reloadDuration));
      let magDrop = 0;
      if (p < 0.38) {
        const t = p / 0.38;
        magDrop = t * 0.15;
        reloadOffY = -0.04 * t;
        reloadRotX = -0.22 * t;
        reloadRotZ = -0.28 * t;
      } else if (p < 0.72) {
        const t = (p - 0.38) / 0.34;
        magDrop = (1 - t) * 0.15;
        reloadOffY = -0.04 + Math.sin(t * Math.PI) * 0.025;
        reloadRotX = -0.22 * (1 - t * 0.5);
        reloadRotZ = -0.28 * (1 - t * 0.4);
      } else {
        const t = (p - 0.72) / 0.28;
        const rackPulse = Math.sin(t * Math.PI);
        reloadOffZ = rackPulse * 0.045;
        reloadRotX = -0.11 * (1 - t) + rackPulse * 0.12;
        reloadRotZ = -0.16 * (1 - t) + rackPulse * 0.1;
      }
      if (magEntry) {
        magEntry.mesh.position.y = magEntry.baseY - magDrop;
      }
    } else if (magEntry) {
      magEntry.mesh.position.y = magEntry.baseY;
    }

    // Apply visibly Extended Magazine scale when attachments.extendedMag is active
    if (magEntry) {
      const ext = Boolean(attachments?.extendedMag);
      if (cmd.weaponId === 'p90') {
        magEntry.mesh.scale.set(ext ? 1.18 : 1.0, ext ? 1.3 : 1.0, 1.0);
      } else {
        magEntry.mesh.scale.set(1.0, ext ? 1.42 : 1.0, 1.0);
      }
      if (!cmd.reloading) {
        magEntry.mesh.position.y = magEntry.baseY - (ext && cmd.weaponId !== 'p90' ? 0.022 : 0);
      }
    }

    const bob = speed > 0.2 ? Math.sin(snapshot.timeSeconds * (wantsSprintTuck ? 14 : 11)) * (wantsSprintTuck ? 0.013 : 0.008) * bobScale : 0;
    const swayX = wantsSprintTuck ? Math.cos(snapshot.timeSeconds * 7) * 0.012 : 0;
    this.weaponRig.position.set(
      -0.21 * adsBlend - 0.065 * this.sprintTuck + swayX,
      bob + 0.055 * adsBlend - 0.048 * this.sprintTuck + reloadOffY,
      this.recoilKickZ - 0.03 * adsBlend + reloadOffZ
    );
    this.weaponRig.rotation.set(
      cmd.reloading ? reloadRotX : cmd.recoilPitch * 0.65 * bobScale + this.recoilRiseX - 0.18 * this.sprintTuck,
      0.42 * this.sprintTuck,
      cmd.reloading ? reloadRotZ : 0.22 * this.sprintTuck
    );
  }
}
