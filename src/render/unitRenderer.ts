import * as THREE from 'three';
import {
  cloneLoadout,
  customizationSignature,
  DEFAULT_LOADOUT,
  getDeterministicAICustomization,
  hexToNumber,
  WEAPON_CAMOS,
  type DualFactionLoadout,
  type PlayerCustomization,
  type WeaponCamoId,
} from '../sim/customization';
import type { CameraMode, Faction, MatchSnapshot, UnitState } from '../sim/types';
import type { WeaponId } from '../sim/weapons';

interface UnitVisual {
  id: string;
  faction: Faction;
  root: THREE.Group;
  rigGroup: THREE.Group;
  pelvis: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  headGearGroup: THREE.Group;
  outfitGroup: THREE.Group;
  backGearGroup: THREE.Group;
  vaultBagMesh: THREE.Group;
  leftLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightLegPivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  weaponGroup: THREE.Group;
  recoilKick: number;
  lastFireCooldown: number;
  hitMesh: THREE.Mesh;
  selectionRing: THREE.Mesh;
  sightCone: THREE.Mesh;
  bodyMat: THREE.MeshStandardMaterial;
  pantsMat: THREE.MeshStandardMaterial;
  skinMat: THREE.MeshStandardMaterial;
  teamStripeMat: THREE.MeshStandardMaterial;
  selectionRingMat: THREE.MeshBasicMaterial;
  sightConeMat: THREE.MeshBasicMaterial;
  baseColor: number;
  basePantsColor: number;
  stripeColor: number;
  stripeEmissive: number;
  stripeIntensity: number;
  customSig: string;
  weaponId: WeaponId | 'none';
  weaponCamo: WeaponCamoId;
}

const FACTION_LINE_COLORS: Record<Faction, number> = {
  order: 0x38bdf8,
  outlaw: 0xf87171,
  neutral: 0xfacc15,
};

const FACTION_STRIPE_STYLE: Record<
  Faction,
  { color: number; emissive: number; intensity: number }
> = {
  order: { color: 0x60a5fa, emissive: 0x2563eb, intensity: 1.1 },
  outlaw: { color: 0xf87171, emissive: 0xdc2626, intensity: 1.1 },
  neutral: { color: 0xfde047, emissive: 0xeab308, intensity: 0.72 },
};

/**
 * Renders articulated stylized humanoid operators (Enforcers, Rats, Normies, VIPs, Hostages)
 * with full shadow casting, glossy helmet visor sheen, tactical vest pouches, distance-readable
 * emissive faction armbands & team stripes, modular Player Creator customization, equipped 3D
 * weapons, procedural walk/sprint/crouch/lean/panic animation, Vault Bag carry mesh, selection
 * rings, sightline cones, and Top-Down Rainbow Six waypoint overlays.
 */
export class UnitRenderer {
  private readonly scene: THREE.Scene;
  private readonly unitGroup = new THREE.Group();
  private readonly overlayGroup = new THREE.Group();
  private readonly visuals = new Map<string, UnitVisual>();
  public readonly unitHitMeshes: THREE.Object3D[] = [];

  private playerLoadout: DualFactionLoadout = cloneLoadout(DEFAULT_LOADOUT);

  // Shared unit & attachment geometries for silky-smooth 60 FPS across all units
  private readonly unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly chestGeo = new THREE.BoxGeometry(0.46, 0.42, 0.27);
  private readonly waistGeo = new THREE.BoxGeometry(0.38, 0.18, 0.23);
  private readonly pelvisGeo = new THREE.BoxGeometry(0.40, 0.14, 0.24);
  private readonly neckGeo = new THREE.CylinderGeometry(0.075, 0.085, 0.12, 8);
  private readonly headGeo = new THREE.BoxGeometry(0.30, 0.31, 0.30);
  private readonly thighGeo = new THREE.BoxGeometry(0.165, 0.42, 0.185);
  private readonly shinGeo = new THREE.BoxGeometry(0.135, 0.38, 0.155);
  private readonly bootGeo = new THREE.BoxGeometry(0.15, 0.11, 0.24);
  private readonly shoulderGeo = new THREE.BoxGeometry(0.16, 0.15, 0.17);
  private readonly upperArmGeo = new THREE.BoxGeometry(0.13, 0.30, 0.13);
  private readonly armbandGeo = new THREE.BoxGeometry(0.148, 0.075, 0.148);
  private readonly forearmGeo = new THREE.BoxGeometry(0.115, 0.28, 0.115);
  private readonly handGeo = new THREE.BoxGeometry(0.10, 0.10, 0.11);
  private readonly hitCylGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.9, 8);
  private readonly ringGeo = new THREE.RingGeometry(0.46, 0.58, 24);
  private readonly sightConeGeo: THREE.CircleGeometry;

  // Shared Top-Down waypoint overlay geometries (prevents per-frame GPU buffer churn)
  private readonly wpDiamondGeo = new THREE.PlaneGeometry(0.62, 0.62);
  private readonly wpRingGeo = new THREE.RingGeometry(0.22, 0.34, 16);
  private readonly wpChevronGeo = new THREE.ConeGeometry(0.16, 0.32, 3);
  private readonly wpGhostGeo = new THREE.BoxGeometry(0.44, 1.65, 0.32);

  // Shared PBR materials
  private readonly bootMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.78,
    metalness: 0.12,
  });
  private readonly gloveMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.72,
    metalness: 0.1,
  });
  private readonly pouchMat = new THREE.MeshStandardMaterial({
    color: 0x18202c,
    roughness: 0.74,
    metalness: 0.14,
  });
  private readonly beltBuckleMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.28,
    metalness: 0.8,
  });
  private readonly gunMetalMat = new THREE.MeshStandardMaterial({
    color: 0x263142,
    roughness: 0.36,
    metalness: 0.68,
  });
  private readonly gunDarkMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.48,
    metalness: 0.52,
  });
  private readonly gunAccentMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.34,
    metalness: 0.62,
  });
  private readonly vaultBagMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 0.65,
    roughness: 0.42,
    metalness: 0.16,
  });
  private readonly vaultStrapMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.4,
    roughness: 0.45,
  });
  private readonly hitInvisibleMat = new THREE.MeshBasicMaterial({ visible: false });
  private readonly wpDiamondMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  private readonly wpGhostMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.44,
  });
  private readonly wpHeldDashedMat = new THREE.LineDashedMaterial({
    color: 0xf97316,
    dashSize: 0.45,
    gapSize: 0.25,
  });

  // Shared material caches so customization & overlays never leak materials
  private readonly customMatCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly overlayBasicMatCache = new Map<string, THREE.MeshBasicMaterial>();
  private readonly overlayLineMatCache = new Map<number, THREE.LineBasicMaterial>();

  // Per-frame disposable line geometries (unique point arrays per unit path)
  private readonly dynamicOverlayGeos: THREE.BufferGeometry[] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.add(this.unitGroup);
    scene.add(this.overlayGroup);

    // 110-degree sightline cone geometry oriented along -Z (unit forward)
    const coneAngle = (110 * Math.PI) / 180;
    this.sightConeGeo = new THREE.CircleGeometry(7.5, 20, Math.PI / 2 - coneAngle / 2, coneAngle);
    this.sightConeGeo.rotateX(-Math.PI / 2);
  }

  public setPlayerLoadout(loadout: DualFactionLoadout): void {
    this.playerLoadout = cloneLoadout(loadout);
  }

  private getCachedCustomMat(
    color: number,
    roughness = 0.65,
    metalness = 0.12,
    emissive = 0x000000,
    emissiveIntensity = 0,
    opacity = 1
  ): THREE.MeshStandardMaterial {
    const key = `${color}_${roughness}_${metalness}_${emissive}_${emissiveIntensity}_${opacity}`;
    let mat = this.customMatCache.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        emissive,
        emissiveIntensity,
        transparent: opacity < 1,
        opacity,
      });
      this.customMatCache.set(key, mat);
    }
    return mat;
  }

  private getOverlayBasicMat(color: number, doubleSide = false, opacity = 1): THREE.MeshBasicMaterial {
    const key = `${color}_${doubleSide ? 1 : 0}_${opacity}`;
    let mat = this.overlayBasicMatCache.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color,
        side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
        transparent: opacity < 1,
        opacity,
      });
      this.overlayBasicMatCache.set(key, mat);
    }
    return mat;
  }

  private getOverlayLineMat(color: number): THREE.LineBasicMaterial {
    let mat = this.overlayLineMatCache.get(color);
    if (!mat) {
      mat = new THREE.LineBasicMaterial({ color });
      this.overlayLineMatCache.set(color, mat);
    }
    return mat;
  }

  private resolveCustomization(u: UnitState): PlayerCustomization {
    if (u.isPlayerControlled && (u.faction === 'order' || u.faction === 'outlaw')) {
      return this.playerLoadout[u.faction];
    }
    return getDeterministicAICustomization(u.id, u.faction, u.role);
  }

  private isCivilianRole(role: UnitState['role']): boolean {
    return role === 'normie' || role === 'vip' || role === 'hostage';
  }

  public sync(
    snapshot: MatchSnapshot,
    mode: CameraMode,
    time: number,
    rehearsalProgress = 0
  ): void {
    const aliveIds = new Set<string>();

    for (const u of snapshot.units) {
      aliveIds.add(u.id);
      const custom = this.resolveCustomization(u);
      const sig = customizationSignature(custom);
      const desiredWeapon: WeaponId | 'none' = this.isCivilianRole(u.role) ? 'none' : u.weaponId;
      const desiredCamo: WeaponCamoId = custom.weaponCamo ?? 'matte';

      let vis = this.visuals.get(u.id);
      if (!vis) {
        vis = this.createUnitVisual(u, custom, sig, desiredWeapon);
        this.visuals.set(u.id, vis);
        this.unitGroup.add(vis.root);
        this.unitHitMeshes.push(vis.hitMesh);
      } else {
        if (vis.customSig !== sig) {
          this.applyCustomizationToVisual(vis, custom, sig, u.role);
        }
        if (vis.weaponId !== desiredWeapon || vis.weaponCamo !== desiredCamo) {
          this.rebuildWeaponMesh(vis, desiredWeapon, desiredCamo);
        }
      }

      // Hide player's own body in FPS mode (and hide riding squad during active vehicle chase)
      const isRidingInVan =
        snapshot.chase.active && u.faction === snapshot.playerFaction && u.alive;
      const isSelfFPS = mode === 'fps' && u.isPlayerControlled;
      vis.root.visible = !isSelfFPS && !isRidingInVan;

      vis.root.position.set(u.position.x, u.position.y, u.position.z);
      vis.root.rotation.y = u.yaw;

      if (!u.alive) {
        // Dead humanoid topples flat onto the ground; extinguish emissive team stripe
        vis.rigGroup.rotation.set(-Math.PI / 2, 0, 0);
        vis.rigGroup.position.set(0, 0.18, 0.45);
        vis.torsoGroup.position.set(0, 0.90, 0);
        vis.torsoGroup.rotation.set(0, 0, 0);
        vis.leftLegPivot.rotation.set(0.12, 0, 0.18);
        vis.rightLegPivot.rotation.set(-0.08, 0, -0.22);
        vis.leftKneePivot.rotation.set(0.15, 0, 0);
        vis.rightKneePivot.rotation.set(0.22, 0, 0);
        vis.leftArmPivot.rotation.set(0.2, 0, 0.65);
        vis.rightArmPivot.rotation.set(0.3, 0, -0.55);
        vis.leftElbowPivot.rotation.set(0.25, 0, 0);
        vis.rightElbowPivot.rotation.set(0.25, 0, 0);
        vis.vaultBagMesh.visible = false;
        vis.selectionRing.visible = false;
        vis.sightCone.visible = false;
        vis.bodyMat.color.setHex(0x1f2937);
        vis.bodyMat.emissive.setHex(0x000000);
        vis.bodyMat.emissiveIntensity = 0;
        vis.pantsMat.color.setHex(0x111827);
        vis.teamStripeMat.color.setHex(0x334155);
        vis.teamStripeMat.emissive.setHex(0x000000);
        vis.teamStripeMat.emissiveIntensity = 0;
        continue;
      }

      // Reset alive rig orientation & restore glowing faction team stripe
      vis.rigGroup.rotation.set(0, 0, 0);
      vis.vaultBagMesh.visible = u.carryingObjective;
      vis.teamStripeMat.color.setHex(vis.stripeColor);
      vis.teamStripeMat.emissive.setHex(vis.stripeEmissive);
      vis.teamStripeMat.emissiveIntensity = vis.stripeIntensity;

      // Procedural stride, posture & tactical lean animation
      const horizSpeed = Math.hypot(u.velocity.x, u.velocity.z);
      const moveBlend = Math.min(1, horizSpeed / 3.6);
      const phaseOffset = (u.id.charCodeAt(u.id.length - 1) || 0) * 0.7;
      const strideFreq = u.sprinting ? 13.5 : 10.0;
      const phase = time * strideFreq + phaseOffset;

      const isCrouched = u.crouching || u.stance === 'sliding';
      const bob = Math.abs(Math.sin(phase)) * 0.045 * moveBlend;
      const leanVal = Number.isFinite(u.lean) ? u.lean : 0;

      vis.torsoGroup.position.set(leanVal * 0.14, 0.90, 0);

      if (isCrouched) {
        vis.rigGroup.position.set(0, -0.34 + bob * 0.5, 0);
        vis.torsoGroup.rotation.set(0.22, 0, -leanVal * 0.24);
        const swing = Math.sin(phase) * 0.35 * moveBlend;
        vis.leftLegPivot.rotation.set(-0.78 + swing, 0, 0);
        vis.rightLegPivot.rotation.set(-0.78 - swing, 0, 0);
        vis.leftKneePivot.rotation.set(1.28, 0, 0);
        vis.rightKneePivot.rotation.set(1.28, 0, 0);
      } else {
        vis.rigGroup.position.set(0, bob, 0);
        // Subtle tactical sprint forward lean when sprinting at speed
        const forwardLean = (u.sprinting ? 0.2 : 0.06) * moveBlend;
        vis.torsoGroup.rotation.set(forwardLean, 0, -leanVal * 0.24);
        const legSwing = Math.sin(phase) * (u.sprinting ? 0.82 : 0.58) * moveBlend;
        vis.leftLegPivot.rotation.set(legSwing, 0, 0);
        vis.rightLegPivot.rotation.set(-legSwing, 0, 0);
        vis.leftKneePivot.rotation.set(Math.max(0, -Math.sin(phase)) * 0.68 * moveBlend, 0, 0);
        vis.rightKneePivot.rotation.set(Math.max(0, Math.sin(phase)) * 0.68 * moveBlend, 0, 0);
      }

      // 3rd-person weapon recoil kick detection & smooth recovery
      if (u.fireCooldown > vis.lastFireCooldown + 0.025) {
        vis.recoilKick = 1.0;
      }
      vis.lastFireCooldown = u.fireCooldown;
      vis.recoilKick *= 0.78;
      if (vis.recoilKick < 0.01) vis.recoilKick = 0;

      // Arms, articulated elbow bend & weapon stance vs Normie / Hostage civilian poses
      if (desiredWeapon !== 'none') {
        const aimPitch = Math.max(-0.45, Math.min(0.45, u.pitch));
        const sway = Math.sin(phase) * 0.06 * moveBlend;
        const recoilPitch = vis.recoilKick * 0.14;
        // Tactical two-handed CQB ready stance aimed along -Z with crisp elbow articulation
        vis.rightArmPivot.rotation.set(1.06 + aimPitch + sway + recoilPitch, 0.12, -0.06);
        vis.rightElbowPivot.rotation.set(0.24 + recoilPitch * 0.4, 0, 0);
        vis.leftArmPivot.rotation.set(0.98 + aimPitch - sway + recoilPitch * 0.8, -0.44, 0.14);
        vis.leftElbowPivot.rotation.set(0.32, 0, 0);
        vis.weaponGroup.position.set(-0.04, -0.26, -0.06 + vis.recoilKick * 0.055);
        vis.weaponGroup.rotation.x = -Math.PI / 2 + vis.recoilKick * 0.16;
      } else {
        const isPanicked =
          u.aiState === 'NORMIE_PANIC' ||
          u.aiState === 'NORMIE_FLEE' ||
          u.aiState === 'NORMIE_COWER';
        if (u.aiState === 'NORMIE_COWER' || (u.role === 'hostage' && moveBlend < 0.15)) {
          // Hands raised over head defensively
          vis.leftArmPivot.rotation.set(2.35, -0.35, 0.35);
          vis.rightArmPivot.rotation.set(2.35, 0.35, -0.35);
          vis.leftElbowPivot.rotation.set(0.35, 0, 0);
          vis.rightElbowPivot.rotation.set(0.35, 0, 0);
        } else if (isPanicked) {
          // Panicked raised arms pumping while fleeing
          const wave = Math.sin(time * 14 + phaseOffset) * 0.32;
          vis.leftArmPivot.rotation.set(2.15 + wave, -0.15, 0.25);
          vis.rightArmPivot.rotation.set(2.15 - wave, 0.15, -0.25);
          vis.leftElbowPivot.rotation.set(0.35, 0, 0);
          vis.rightElbowPivot.rotation.set(0.35, 0, 0);
        } else {
          // Calm civilian walk arm swing
          const armSwing = Math.sin(phase) * 0.42 * moveBlend;
          vis.leftArmPivot.rotation.set(-armSwing, 0, 0.08);
          vis.rightArmPivot.rotation.set(armSwing, 0, -0.08);
          vis.leftElbowPivot.rotation.set(0.18 + Math.max(0, armSwing) * 0.35, 0, 0);
          vis.rightElbowPivot.rotation.set(0.18 + Math.max(0, -armSwing) * 0.35, 0, 0);
        }
      }

      // Hit flash feedback
      if (u.hitFlashTimer > 0) {
        vis.bodyMat.color.setHex(0xffffff);
        vis.bodyMat.emissive.setHex(0xfef08a);
        vis.bodyMat.emissiveIntensity = 1.1;
      } else {
        vis.bodyMat.color.setHex(vis.baseColor);
        vis.bodyMat.emissive.setHex(0x000000);
        vis.bodyMat.emissiveIntensity = 0;
        vis.pantsMat.color.setHex(vis.basePantsColor);
      }

      const isSelected = snapshot.selectedUnitIds.includes(u.id);
      const showTactical = mode === 'topdown';
      vis.selectionRing.visible = showTactical && (isSelected || u.isPlayerControlled);
      if (u.isPlayerControlled) {
        vis.selectionRingMat.color.setHex(0xfacc15);
      } else if (u.aiState === 'STACK_UP_DOOR') {
        vis.selectionRingMat.color.setHex(0xf97316);
      } else {
        vis.selectionRingMat.color.setHex(0x38bdf8);
      }

      // Live sightline cones for selected friendly units (and player commander) in Top-Down
      vis.sightCone.visible =
        showTactical && u.faction === snapshot.playerFaction && (isSelected || u.isPlayerControlled);
    }

    // Remove visuals for units that no longer exist (e.g. after round reset)
    for (const [id, vis] of this.visuals.entries()) {
      if (!aliveIds.has(id)) {
        this.disposeUnitVisual(vis);
        this.visuals.delete(id);
      }
    }

    // Rebuild Top-Down waypoint paths (lines, breach diamonds, animated chevrons & Ghost Rehearsal)
    this.rebuildWaypointLines(snapshot, mode, time, rehearsalProgress);
  }

  private disposeUnitVisual(vis: UnitVisual): void {
    vis.headGearGroup.clear();
    vis.outfitGroup.clear();
    vis.backGearGroup.clear();
    vis.weaponGroup.clear();
    vis.bodyMat.dispose();
    vis.pantsMat.dispose();
    vis.skinMat.dispose();
    vis.teamStripeMat.dispose();
    vis.selectionRingMat.dispose();
    vis.sightConeMat.dispose();
    this.unitGroup.remove(vis.root);
    const idx = this.unitHitMeshes.indexOf(vis.hitMesh);
    if (idx >= 0) this.unitHitMeshes.splice(idx, 1);
  }

  private createUnitVisual(
    u: UnitState,
    custom: PlayerCustomization,
    sig: string,
    weaponId: WeaponId | 'none'
  ): UnitVisual {
    const primaryNum = hexToNumber(custom.primaryColor, 0x2563eb);
    const skinNum = hexToNumber(custom.skinTone, 0xe0ac7e);
    const isCiv = this.isCivilianRole(u.role);
    const pantsNum = isCiv ? 0x334155 : 0x1e293b;
    const stripeStyle = FACTION_STRIPE_STYLE[u.faction];

    const root = new THREE.Group();
    const rigGroup = new THREE.Group();
    root.add(rigGroup);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: primaryNum,
      roughness: 0.68,
      metalness: 0.12,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: pantsNum,
      roughness: 0.78,
      metalness: 0.08,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: skinNum,
      roughness: 0.74,
      metalness: 0.02,
    });
    const teamStripeMat = new THREE.MeshStandardMaterial({
      color: stripeStyle.color,
      emissive: stripeStyle.emissive,
      emissiveIntensity: stripeStyle.intensity,
      roughness: 0.28,
      metalness: 0.18,
    });

    // 1. Pelvis & Articulated Legs (all cast & receive shadows)
    const pelvis = new THREE.Group();
    pelvis.position.set(0, 0.86, 0);
    rigGroup.add(pelvis);

    const pelvisMesh = new THREE.Mesh(this.pelvisGeo, pantsMat);
    pelvisMesh.castShadow = true;
    pelvisMesh.receiveShadow = true;
    pelvis.add(pelvisMesh);

    const buildLeg = (xOffset: number): { hip: THREE.Group; knee: THREE.Group } => {
      const hip = new THREE.Group();
      hip.position.set(xOffset, -0.04, 0);
      pelvis.add(hip);

      const thigh = new THREE.Mesh(this.thighGeo, pantsMat);
      thigh.position.set(0, -0.20, 0);
      thigh.castShadow = true;
      thigh.receiveShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.40, 0);
      hip.add(knee);

      const shin = new THREE.Mesh(this.shinGeo, pantsMat);
      shin.position.set(0, -0.19, 0);
      shin.castShadow = true;
      shin.receiveShadow = true;
      knee.add(shin);

      const boot = new THREE.Mesh(this.bootGeo, this.bootMat);
      boot.position.set(0, -0.37, -0.035);
      boot.castShadow = true;
      boot.receiveShadow = true;
      knee.add(boot);

      // Molded tactical knee pad + treaded boot sole cuff on combat operators
      if (!isCiv) {
        const kneePad = new THREE.Mesh(this.unitBoxGeo, this.pouchMat);
        kneePad.scale.set(0.155, 0.12, 0.055);
        kneePad.position.set(0, -0.02, -0.085);
        kneePad.castShadow = true;
        knee.add(kneePad);

        const tread = new THREE.Mesh(this.unitBoxGeo, this.gunDarkMat);
        tread.scale.set(0.16, 0.035, 0.255);
        tread.position.set(0, -0.415, -0.035);
        knee.add(tread);
      }

      return { hip, knee };
    };

    const leftLeg = buildLeg(-0.125);
    const rightLeg = buildLeg(0.125);

    // 2. Torso, Tactical Vest Pouches, Faction Emissive Team Stripes, Outfit, Back Gear & Vault Bag
    const torsoGroup = new THREE.Group();
    torsoGroup.position.set(0, 0.90, 0);
    rigGroup.add(torsoGroup);

    const waistMesh = new THREE.Mesh(this.waistGeo, bodyMat);
    waistMesh.position.set(0, 0.08, 0);
    waistMesh.castShadow = true;
    waistMesh.receiveShadow = true;
    torsoGroup.add(waistMesh);

    const chestMesh = new THREE.Mesh(this.chestGeo, bodyMat);
    chestMesh.position.set(0, 0.34, 0);
    chestMesh.castShadow = true;
    chestMesh.receiveShadow = true;
    torsoGroup.add(chestMesh);

    // Helper for small shared-geometry detail accents attached to torso/arms
    const addDetailBox = (
      parent: THREE.Object3D,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material
    ): void => {
      const m = new THREE.Mesh(this.unitBoxGeo, mat);
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
    };

    // High-visibility emissive faction team stripes (front chest, upper back, top shoulder IFF tabs)
    // Ensures Rats (red), Enforcers (blue), and Normies (yellow) read instantaneously at distance & Top-Down!
    addDetailBox(torsoGroup, 0.32, 0.048, 0.035, 0, 0.48, -0.155, teamStripeMat);
    addDetailBox(torsoGroup, 0.34, 0.055, 0.035, 0, 0.46, 0.155, teamStripeMat);
    addDetailBox(torsoGroup, 0.11, 0.032, 0.16, -0.17, 0.56, 0, teamStripeMat);
    addDetailBox(torsoGroup, 0.11, 0.032, 0.16, 0.17, 0.56, 0, teamStripeMat);

    // Tactical duty belt + layered MOLLE plate carrier + chest rig buckles + 3 mag pouches on combatants
    if (!isCiv) {
      addDetailBox(torsoGroup, 0.41, 0.065, 0.255, 0, 0.06, 0, this.pouchMat);
      addDetailBox(torsoGroup, 0.075, 0.055, 0.035, 0, 0.06, -0.13, this.beltBuckleMat);
      // Layered front & rear ballistic MOLLE trauma plates + quick-release shoulder buckles
      addDetailBox(torsoGroup, 0.36, 0.31, 0.045, 0, 0.34, -0.145, this.pouchMat);
      addDetailBox(torsoGroup, 0.36, 0.31, 0.045, 0, 0.34, 0.145, this.pouchMat);
      for (const bx of [-0.14, 0.14]) {
        addDetailBox(torsoGroup, 0.055, 0.055, 0.055, bx, 0.51, -0.14, this.beltBuckleMat);
      }
      // 3-cell chest magazine rig pouches
      for (const px of [-0.115, 0, 0.115]) {
        addDetailBox(torsoGroup, 0.088, 0.13, 0.068, px, 0.22, -0.178, this.pouchMat);
      }
      // Side hip IFAK & radio utility pouches
      addDetailBox(torsoGroup, 0.07, 0.11, 0.10, -0.22, 0.11, 0.02, this.pouchMat);
      addDetailBox(torsoGroup, 0.07, 0.11, 0.10, 0.22, 0.11, 0.02, this.pouchMat);
    }

    const outfitGroup = new THREE.Group();
    torsoGroup.add(outfitGroup);

    const backGearGroup = new THREE.Group();
    torsoGroup.add(backGearGroup);

    // Bright green Vault Bag carried on back (+Z)
    const vaultBagMesh = new THREE.Group();
    const bagBody = new THREE.Mesh(this.unitBoxGeo, this.vaultBagMat);
    bagBody.scale.set(0.44, 0.30, 0.24);
    bagBody.position.set(0, 0.30, 0.26);
    bagBody.castShadow = true;
    bagBody.receiveShadow = true;
    const bagStrap = new THREE.Mesh(this.unitBoxGeo, this.vaultStrapMat);
    bagStrap.scale.set(0.46, 0.06, 0.26);
    bagStrap.position.set(0, 0.30, 0.26);
    bagStrap.castShadow = true;
    vaultBagMesh.add(bagBody, bagStrap);
    vaultBagMesh.visible = false;
    torsoGroup.add(vaultBagMesh);

    // 3. Neck & Head Group
    const neckMesh = new THREE.Mesh(this.neckGeo, skinMat);
    neckMesh.position.set(0, 0.56, 0);
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
    torsoGroup.add(neckMesh);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.72, 0);
    torsoGroup.add(headGroup);

    const headMesh = new THREE.Mesh(this.headGeo, skinMat);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headGroup.add(headMesh);

    const headGearGroup = new THREE.Group();
    headGroup.add(headGearGroup);

    // 4. Articulated Left & Right Arms (with Shoulder Pauldrons, Elbow Pivots & Faction Armbands) + Weapon Mount
    const buildArm = (xOffset: number): { shoulder: THREE.Group; elbow: THREE.Group } => {
      const shoulderPivot = new THREE.Group();
      shoulderPivot.position.set(xOffset, 0.48, 0);
      torsoGroup.add(shoulderPivot);

      const shoulderPad = new THREE.Mesh(this.shoulderGeo, bodyMat);
      shoulderPad.position.set(0, -0.02, 0);
      shoulderPad.castShadow = true;
      shoulderPad.receiveShadow = true;
      shoulderPivot.add(shoulderPad);

      // Angled outer shoulder pauldron armor shell on combatants
      if (!isCiv) {
        const pauldron = new THREE.Mesh(this.unitBoxGeo, this.pouchMat);
        pauldron.scale.set(0.055, 0.14, 0.165);
        pauldron.position.set(xOffset > 0 ? 0.085 : -0.085, -0.03, 0);
        pauldron.castShadow = true;
        shoulderPivot.add(pauldron);
      }

      const upperArm = new THREE.Mesh(this.upperArmGeo, bodyMat);
      upperArm.position.set(0, -0.17, 0);
      upperArm.castShadow = true;
      upperArm.receiveShadow = true;
      shoulderPivot.add(upperArm);

      // Emissive faction armband around upper sleeve for instant IFF at distance
      const armband = new THREE.Mesh(this.armbandGeo, teamStripeMat);
      armband.position.set(0, -0.16, 0);
      armband.castShadow = true;
      shoulderPivot.add(armband);

      const elbowPivot = new THREE.Group();
      elbowPivot.position.set(0, -0.31, 0);
      shoulderPivot.add(elbowPivot);

      const forearm = new THREE.Mesh(this.forearmGeo, bodyMat);
      forearm.position.set(0, -0.13, -0.02);
      forearm.castShadow = true;
      forearm.receiveShadow = true;
      elbowPivot.add(forearm);

      const hand = new THREE.Mesh(this.handGeo, isCiv ? skinMat : this.gloveMat);
      hand.position.set(0, -0.27, -0.04);
      hand.castShadow = true;
      hand.receiveShadow = true;
      elbowPivot.add(hand);

      return { shoulder: shoulderPivot, elbow: elbowPivot };
    };

    const leftArm = buildArm(-0.30);
    const rightArm = buildArm(0.30);

    const weaponGroup = new THREE.Group();
    weaponGroup.position.set(-0.04, -0.26, -0.06);
    weaponGroup.rotation.x = -Math.PI / 2;
    rightArm.elbow.add(weaponGroup);

    // 5. Click collider, selection ring, and Top-Down sightline cone
    const hitMesh = new THREE.Mesh(this.hitCylGeo, this.hitInvisibleMat);
    hitMesh.position.y = 0.95;
    hitMesh.userData.unitId = u.id;
    root.add(hitMesh);

    const selectionRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const selectionRing = new THREE.Mesh(this.ringGeo, selectionRingMat);
    selectionRing.rotation.x = -Math.PI / 2;
    selectionRing.position.y = 0.05;
    selectionRing.visible = false;
    root.add(selectionRing);

    const sightConeMat = new THREE.MeshBasicMaterial({
      color: FACTION_LINE_COLORS[u.faction],
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sightCone = new THREE.Mesh(this.sightConeGeo, sightConeMat);
    sightCone.position.y = 0.03;
    sightCone.visible = false;
    root.add(sightCone);

    const vis: UnitVisual = {
      id: u.id,
      faction: u.faction,
      root,
      rigGroup,
      pelvis,
      torsoGroup,
      headGroup,
      headGearGroup,
      outfitGroup,
      backGearGroup,
      vaultBagMesh,
      leftLegPivot: leftLeg.hip,
      leftKneePivot: leftLeg.knee,
      rightLegPivot: rightLeg.hip,
      rightKneePivot: rightLeg.knee,
      leftArmPivot: leftArm.shoulder,
      leftElbowPivot: leftArm.elbow,
      rightArmPivot: rightArm.shoulder,
      rightElbowPivot: rightArm.elbow,
      weaponGroup,
      recoilKick: 0,
      lastFireCooldown: 0,
      hitMesh,
      selectionRing,
      sightCone,
      bodyMat,
      pantsMat,
      skinMat,
      teamStripeMat,
      selectionRingMat,
      sightConeMat,
      baseColor: primaryNum,
      basePantsColor: pantsNum,
      stripeColor: stripeStyle.color,
      stripeEmissive: stripeStyle.emissive,
      stripeIntensity: stripeStyle.intensity,
      customSig: '',
      weaponId: 'none',
      weaponCamo: custom.weaponCamo ?? 'matte',
    };

    this.applyCustomizationToVisual(vis, custom, sig, u.role);
    this.rebuildWeaponMesh(vis, weaponId, custom.weaponCamo ?? 'matte');
    return vis;
  }

  private rebuildWeaponMesh(
    vis: UnitVisual,
    weaponId: WeaponId | 'none',
    camoId: WeaponCamoId = 'matte'
  ): void {
    vis.weaponGroup.clear();
    vis.weaponId = weaponId;
    vis.weaponCamo = camoId;
    if (weaponId === 'none') {
      vis.weaponGroup.visible = false;
      return;
    }
    vis.weaponGroup.visible = true;

    const camo = WEAPON_CAMOS.find((wc) => wc.id === camoId) ?? WEAPON_CAMOS[0];
    const camoBodyMat =
      camo.id === 'matte'
        ? this.gunMetalMat
        : this.getCachedCustomMat(camo.bodyNum, 0.34, 0.52);
    const camoAccentMat =
      camo.id === 'matte'
        ? this.gunAccentMat
        : this.getCachedCustomMat(camo.accentNum, 0.28, 0.65);

    const addPart = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material
    ): void => {
      const m = new THREE.Mesh(this.unitBoxGeo, mat);
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      vis.weaponGroup.add(m);
    };

    // Weapon points along -Z in weaponGroup local space (painted with operator's Weapon Camo Finish!)
    switch (weaponId) {
      case 'pistol':
        addPart(0.055, 0.075, 0.26, 0, 0.03, -0.08, camoBodyMat);
        addPart(0.045, 0.11, 0.07, 0, -0.04, 0.02, this.gunDarkMat);
        break;
      case 'deagle':
        addPart(0.068, 0.092, 0.34, 0, 0.04, -0.11, camoAccentMat);
        addPart(0.052, 0.125, 0.08, 0, -0.045, 0.02, this.gunDarkMat);
        break;
      case 'smg':
        addPart(0.065, 0.10, 0.38, 0, 0.03, -0.10, camoBodyMat);
        addPart(0.045, 0.045, 0.18, 0, 0.03, -0.36, this.gunDarkMat);
        addPart(0.04, 0.16, 0.06, 0, -0.08, -0.14, this.gunDarkMat);
        addPart(0.05, 0.08, 0.14, 0, 0.02, 0.14, camoAccentMat);
        break;
      case 'p90':
        addPart(0.072, 0.115, 0.42, 0, 0.03, -0.06, camoBodyMat);
        addPart(0.052, 0.038, 0.28, 0, 0.10, -0.08, camoAccentMat);
        addPart(0.042, 0.042, 0.12, 0, 0.03, -0.31, this.gunDarkMat);
        break;
      case 'shotgun':
        addPart(0.075, 0.09, 0.56, 0, 0.03, -0.16, camoBodyMat);
        addPart(0.06, 0.06, 0.24, 0, -0.02, -0.24, camoAccentMat);
        addPart(0.065, 0.11, 0.22, 0, 0.0, 0.16, this.gunDarkMat);
        break;
      case 'lmg':
        addPart(0.09, 0.12, 0.62, 0, 0.03, -0.18, camoBodyMat);
        addPart(0.11, 0.15, 0.14, 0, -0.09, -0.16, camoAccentMat);
        addPart(0.048, 0.048, 0.30, 0, 0.05, -0.60, this.gunDarkMat);
        addPart(0.072, 0.11, 0.24, 0, 0.0, 0.20, camoBodyMat);
        break;
      case 'sniper':
        addPart(0.07, 0.09, 0.72, 0, 0.03, -0.24, camoBodyMat);
        addPart(0.04, 0.04, 0.34, 0, 0.04, -0.68, this.gunDarkMat);
        addPart(0.055, 0.065, 0.28, 0, 0.11, -0.14, camoAccentMat);
        addPart(0.065, 0.11, 0.26, 0, 0.0, 0.18, camoBodyMat);
        break;
      case 'carbine':
      default:
        addPart(0.068, 0.10, 0.52, 0, 0.03, -0.14, camoBodyMat);
        addPart(0.04, 0.04, 0.22, 0, 0.04, -0.46, this.gunDarkMat);
        addPart(0.045, 0.16, 0.07, 0, -0.09, -0.16, this.gunDarkMat);
        addPart(0.055, 0.09, 0.20, 0, 0.01, 0.17, this.gunDarkMat);
        addPart(0.04, 0.045, 0.10, 0, 0.095, -0.10, camoAccentMat);
        break;
    }
  }

  private applyCustomizationToVisual(
    vis: UnitVisual,
    c: PlayerCustomization,
    sig: string,
    role: UnitState['role']
  ): void {
    vis.headGearGroup.clear();
    vis.outfitGroup.clear();
    vis.backGearGroup.clear();

    vis.customSig = sig;
    vis.baseColor = hexToNumber(c.primaryColor, 0x2563eb);
    vis.basePantsColor = this.isCivilianRole(role) ? 0x334155 : 0x1e293b;
    vis.bodyMat.color.setHex(vis.baseColor);
    vis.pantsMat.color.setHex(vis.basePantsColor);

    const primary = vis.baseColor;
    const accent = hexToNumber(c.accentColor, 0x38bdf8);
    const skin = hexToNumber(c.skinTone, 0xe0ac7e);
    vis.skinMat.color.setHex(skin);

    const dark = 0x111827;
    const charcoal = 0x1f2937;
    const steel = 0x475569;

    const addBoxTo = (
      parent: THREE.Group,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      color: number,
      rotX = 0,
      rotY = 0,
      rotZ = 0,
      opacity = 1,
      finish: 'matte' | 'satin' | 'visor' | 'glow' = 'matte'
    ): void => {
      let mat: THREE.MeshStandardMaterial;
      if (finish === 'visor') {
        mat = this.getCachedCustomMat(color, 0.1, 0.88, color, 0.18, opacity);
      } else if (finish === 'glow') {
        mat = this.getCachedCustomMat(color, 0.16, 0.4, color, 1.35, opacity);
      } else if (finish === 'satin') {
        mat = this.getCachedCustomMat(color, 0.38, 0.3, 0x000000, 0, opacity);
      } else {
        mat = this.getCachedCustomMat(color, 0.68, 0.12, 0x000000, 0, opacity);
      }
      const m = new THREE.Mesh(this.unitBoxGeo, mat);
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      m.rotation.set(rotX, rotY, rotZ);
      m.castShadow = opacity >= 0.9;
      m.receiveShadow = true;
      parent.add(m);
    };

    // 1. Modular Face Style attachments (glossy helmet visor sheen & glowing optics)
    switch (c.faceStyle) {
      case 'visor':
        addBoxTo(vis.headGearGroup, 0.33, 0.11, 0.08, 0, 0.03, -0.15, 0x09111f, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.30, 0.032, 0.04, 0, 0.04, -0.18, accent, 0, 0, 0, 1, 'glow');
        break;
      case 'goggles':
        addBoxTo(vis.headGearGroup, 0.34, 0.05, 0.22, 0, 0.03, -0.05, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.12, 0.085, 0.07, -0.075, 0.03, -0.16, accent, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.12, 0.085, 0.07, 0.075, 0.03, -0.16, accent, 0, 0, 0, 1, 'visor');
        break;
      case 'quad_nods':
        addBoxTo(vis.headGearGroup, 0.32, 0.065, 0.08, 0, 0.08, -0.16, charcoal, 0, 0, 0, 1, 'satin');
        for (const ox of [-0.11, -0.036, 0.036, 0.11]) {
          addBoxTo(vis.headGearGroup, 0.05, 0.05, 0.14, ox, 0.04, -0.21, dark, 0, 0, 0, 1, 'satin');
          addBoxTo(vis.headGearGroup, 0.034, 0.034, 0.025, ox, 0.04, -0.28, 0x4ade80, 0, 0, 0, 1, 'glow');
        }
        break;
      case 'balaclava':
        addBoxTo(vis.headGearGroup, 0.32, 0.33, 0.32, 0, 0, 0, dark);
        addBoxTo(vis.headGearGroup, 0.22, 0.07, 0.04, 0, 0.03, -0.155, skin);
        addBoxTo(vis.headGearGroup, 0.05, 0.032, 0.03, -0.055, 0.03, -0.17, 0x0f172a, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.05, 0.032, 0.03, 0.055, 0.03, -0.17, 0x0f172a, 0, 0, 0, 1, 'visor');
        break;
      case 'gas_mask':
        addBoxTo(vis.headGearGroup, 0.30, 0.24, 0.08, 0, -0.02, -0.15, charcoal, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.10, 0.08, 0.05, -0.07, 0.04, -0.18, 0x38bdf8, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.10, 0.08, 0.05, 0.07, 0.04, -0.18, 0x38bdf8, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.11, 0.11, 0.10, 0, -0.07, -0.19, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.08, 0.08, 0.08, -0.13, -0.08, -0.18, steel, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.08, 0.08, 0.08, 0.13, -0.08, -0.18, steel, 0, 0, 0, 1, 'satin');
        break;
      case 'clown_mask':
        addBoxTo(vis.headGearGroup, 0.31, 0.31, 0.08, 0, 0, -0.14, 0xf8fafc, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.07, 0.07, 0.07, 0, -0.01, -0.20, 0xef4444, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.08, 0.05, 0.03, -0.075, 0.05, -0.18, accent);
        addBoxTo(vis.headGearGroup, 0.08, 0.05, 0.03, 0.075, 0.05, -0.18, accent);
        addBoxTo(vis.headGearGroup, 0.18, 0.04, 0.03, 0, -0.09, -0.18, 0xdc2626);
        break;
      case 'skull_mask':
        addBoxTo(vis.headGearGroup, 0.31, 0.31, 0.08, 0, 0, -0.14, 0xe2e8f0);
        addBoxTo(vis.headGearGroup, 0.085, 0.07, 0.04, -0.07, 0.04, -0.18, dark);
        addBoxTo(vis.headGearGroup, 0.085, 0.07, 0.04, 0.07, 0.04, -0.18, dark);
        addBoxTo(vis.headGearGroup, 0.18, 0.055, 0.03, 0, -0.09, -0.18, dark);
        break;
      case 'bandana':
        addBoxTo(vis.headGearGroup, 0.32, 0.13, 0.10, 0, -0.07, -0.14, accent);
        addBoxTo(vis.headGearGroup, 0.055, 0.032, 0.03, -0.065, 0.04, -0.16, dark);
        addBoxTo(vis.headGearGroup, 0.055, 0.032, 0.03, 0.065, 0.04, -0.16, dark);
        break;
      case 'aviators':
        addBoxTo(vis.headGearGroup, 0.11, 0.08, 0.04, -0.075, 0.03, -0.165, 0x0f172a, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.11, 0.08, 0.04, 0.075, 0.03, -0.165, 0x0f172a, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.28, 0.025, 0.03, 0, 0.065, -0.165, 0xfacc15, 0, 0, 0, 1, 'satin');
        break;
      case 'scarred':
        addBoxTo(vis.headGearGroup, 0.055, 0.032, 0.03, -0.065, 0.04, -0.16, dark);
        addBoxTo(vis.headGearGroup, 0.055, 0.032, 0.03, 0.065, 0.04, -0.16, dark);
        addBoxTo(vis.headGearGroup, 0.03, 0.15, 0.03, 0.065, 0.0, -0.162, 0x991b1b, 0, 0, 0.4);
        break;
      case 'riot_shield':
        addBoxTo(vis.headGearGroup, 0.36, 0.25, 0.04, 0, 0.01, -0.19, 0xbae6fd, 0, 0, 0, 0.58, 'visor');
        addBoxTo(vis.headGearGroup, 0.38, 0.04, 0.06, 0, 0.13, -0.17, dark, 0, 0, 0, 1, 'satin');
        break;
      case 'cyber_visor':
        addBoxTo(vis.headGearGroup, 0.34, 0.09, 0.08, 0, 0.03, -0.155, 0x09111f, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.33, 0.04, 0.04, 0, 0.03, -0.185, accent, 0, 0, 0, 1, 'glow');
        break;
      case 'hockey_mask':
        addBoxTo(vis.headGearGroup, 0.31, 0.31, 0.08, 0, 0, -0.145, 0xf1f5f9, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.07, 0.048, 0.04, -0.07, 0.04, -0.18, dark);
        addBoxTo(vis.headGearGroup, 0.07, 0.048, 0.04, 0.07, 0.04, -0.18, dark);
        addBoxTo(vis.headGearGroup, 0.14, 0.032, 0.03, 0, 0.10, -0.18, 0xdc2626);
        break;
      case 'ballistic_mask':
        addBoxTo(vis.headGearGroup, 0.32, 0.30, 0.09, 0, 0, -0.145, charcoal, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.09, 0.04, 0.04, -0.07, 0.04, -0.185, accent, 0, 0, 0, 1, 'glow');
        addBoxTo(vis.headGearGroup, 0.09, 0.04, 0.04, 0.07, 0.04, -0.185, accent, 0, 0, 0, 1, 'glow');
        break;
    }

    // 2. Modular Headgear attachments (satin polymer helmets + glossy brow visor trim)
    switch (c.headgear) {
      case 'swat_helmet':
        addBoxTo(vis.headGearGroup, 0.38, 0.19, 0.40, 0, 0.14, 0.01, charcoal, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.40, 0.05, 0.43, 0, 0.07, -0.01, primary, 0, 0, 0, 1, 'satin');
        // Glossy specular brow rim sheen + comms ear-pro cups + chinstrap
        addBoxTo(vis.headGearGroup, 0.34, 0.035, 0.05, 0, 0.10, -0.205, 0x0f172a, 0, 0, 0, 1, 'visor');
        addBoxTo(vis.headGearGroup, 0.06, 0.12, 0.13, -0.19, 0.02, 0.01, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.06, 0.12, 0.13, 0.19, 0.02, 0.01, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.33, 0.03, 0.08, 0, -0.13, -0.06, dark);
        break;
      case 'patrol_cap':
        addBoxTo(vis.headGearGroup, 0.34, 0.13, 0.35, 0, 0.14, 0.01, primary);
        addBoxTo(vis.headGearGroup, 0.31, 0.035, 0.18, 0, 0.09, -0.20, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.07, 0.055, 0.03, 0, 0.14, -0.17, 0xfacc15, 0, 0, 0, 1, 'satin');
        break;
      case 'beanie':
        addBoxTo(vis.headGearGroup, 0.34, 0.16, 0.34, 0, 0.14, 0, charcoal);
        addBoxTo(vis.headGearGroup, 0.36, 0.055, 0.36, 0, 0.09, 0, accent);
        break;
      case 'beret':
        addBoxTo(vis.headGearGroup, 0.38, 0.10, 0.36, 0.04, 0.15, 0, primary, 0, 0, -0.22);
        addBoxTo(vis.headGearGroup, 0.06, 0.045, 0.03, -0.08, 0.13, -0.18, 0xfacc15, 0, 0, 0, 1, 'satin');
        break;
      case 'boonie':
        addBoxTo(vis.headGearGroup, 0.54, 0.035, 0.54, 0, 0.10, 0, charcoal);
        addBoxTo(vis.headGearGroup, 0.33, 0.14, 0.33, 0, 0.17, 0, primary);
        break;
      case 'mohawk':
        addBoxTo(vis.headGearGroup, 0.075, 0.20, 0.36, 0, 0.19, 0, accent);
        break;
      case 'headset':
        addBoxTo(vis.headGearGroup, 0.38, 0.05, 0.08, 0, 0.17, 0, charcoal, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.07, 0.14, 0.14, -0.19, 0.02, 0, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.07, 0.14, 0.14, 0.19, 0.02, 0, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.03, 0.03, 0.16, -0.15, -0.06, -0.11, steel, 0, 0, 0, 1, 'satin');
        break;
      case 'hood':
        addBoxTo(vis.headGearGroup, 0.40, 0.30, 0.39, 0, 0.06, 0.03, primary);
        addBoxTo(vis.headGearGroup, 0.42, 0.06, 0.10, 0, 0.17, -0.14, accent);
        break;
      case 'cowboy':
        addBoxTo(vis.headGearGroup, 0.58, 0.04, 0.50, 0, 0.11, 0, 0x78350f);
        addBoxTo(vis.headGearGroup, 0.30, 0.17, 0.33, 0, 0.20, 0, 0x92400e);
        addBoxTo(vis.headGearGroup, 0.32, 0.04, 0.35, 0, 0.14, 0, accent);
        break;
      case 'specops_dome':
        addBoxTo(vis.headGearGroup, 0.37, 0.17, 0.38, 0, 0.14, 0.01, steel, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.05, 0.06, 0.24, -0.19, 0.10, -0.01, accent, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.05, 0.06, 0.24, 0.19, 0.10, -0.01, accent, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.headGearGroup, 0.26, 0.05, 0.04, 0, 0.12, -0.195, 0x0f172a, 0, 0, 0, 1, 'visor');
        break;
      case 'slick_hair':
        addBoxTo(vis.headGearGroup, 0.33, 0.11, 0.35, 0, 0.14, 0.02, dark, 0, 0, 0, 1, 'satin');
        break;
      case 'clean':
        break;
    }

    // 3. Modular Outfit attachments (local to torsoGroup, chest is y=0.13..0.55)
    switch (c.outfitStyle) {
      case 'heavy_swat':
      case 'armored_rig':
        addBoxTo(vis.outfitGroup, 0.50, 0.38, 0.33, 0, 0.33, 0, charcoal, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.outfitGroup, 0.36, 0.08, 0.08, 0, 0.42, -0.16, accent);
        addBoxTo(vis.outfitGroup, 0.34, 0.10, 0.08, 0, 0.22, -0.17, steel, 0, 0, 0, 1, 'satin');
        break;
      case 'plate_carrier':
      case 'spec_ops':
        addBoxTo(vis.outfitGroup, 0.44, 0.34, 0.32, 0, 0.33, 0, charcoal, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.outfitGroup, 0.32, 0.10, 0.07, 0, 0.23, -0.17, steel, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.outfitGroup, 0.34, 0.05, 0.05, 0, 0.42, -0.16, accent);
        break;
      case 'heist_suit':
        addBoxTo(vis.outfitGroup, 0.18, 0.30, 0.05, 0, 0.34, -0.14, 0xf8fafc);
        addBoxTo(vis.outfitGroup, 0.055, 0.24, 0.06, 0, 0.32, -0.15, accent);
        addBoxTo(vis.outfitGroup, 0.48, 0.10, 0.29, 0, 0.48, 0, dark);
        break;
      case 'street_hoodie':
      case 'tracksuit':
        addBoxTo(vis.outfitGroup, 0.48, 0.10, 0.30, 0, 0.35, 0, accent);
        addBoxTo(vis.outfitGroup, 0.06, 0.42, 0.07, -0.24, 0.30, 0, accent);
        addBoxTo(vis.outfitGroup, 0.06, 0.42, 0.07, 0.24, 0.30, 0, accent);
        break;
      case 'trench_coat':
        addBoxTo(vis.outfitGroup, 0.50, 0.12, 0.32, 0, 0.48, 0.02, charcoal);
        addBoxTo(vis.outfitGroup, 0.46, 0.32, 0.30, 0, 0.02, 0.02, charcoal);
        break;
      case 'patrol':
        addBoxTo(vis.outfitGroup, 0.44, 0.07, 0.29, 0, 0.08, 0, dark);
        addBoxTo(vis.outfitGroup, 0.08, 0.08, 0.04, -0.12, 0.40, -0.15, 0xfacc15, 0, 0, 0, 1, 'satin');
        break;
      case 'undercover':
        addBoxTo(vis.outfitGroup, 0.22, 0.34, 0.05, 0, 0.33, -0.145, dark);
        break;
    }

    // 4. Modular Back Gear (+Z on torsoGroup)
    switch (c.backGear) {
      case 'tac_pack':
        addBoxTo(vis.backGearGroup, 0.34, 0.42, 0.18, 0, 0.32, 0.21, charcoal);
        addBoxTo(vis.backGearGroup, 0.28, 0.08, 0.05, 0, 0.40, 0.30, accent);
        break;
      case 'breach_ram':
        addBoxTo(vis.backGearGroup, 0.11, 0.68, 0.11, 0, 0.34, 0.22, steel, 0, 0, 0.55, 1, 'satin');
        addBoxTo(vis.backGearGroup, 0.15, 0.11, 0.15, -0.16, 0.58, 0.22, accent, 0, 0, 0.55);
        break;
      case 'radio_rig':
        addBoxTo(vis.backGearGroup, 0.28, 0.34, 0.15, 0, 0.32, 0.20, dark, 0, 0, 0, 1, 'satin');
        addBoxTo(vis.backGearGroup, 0.028, 0.54, 0.028, 0.10, 0.72, 0.22, accent, 0, 0, 0, 1, 'glow');
        break;
      case 'duffel_rig':
        addBoxTo(vis.backGearGroup, 0.52, 0.24, 0.22, 0, 0.28, 0.23, 0x1e293b, 0, 0, 0.22);
        addBoxTo(vis.backGearGroup, 0.48, 0.05, 0.24, 0, 0.28, 0.23, accent, 0, 0, 0.22);
        break;
      case 'none':
        break;
    }
  }

  private clearDynamicOverlays(): void {
    this.overlayGroup.clear();
    while (this.dynamicOverlayGeos.length > 0) {
      this.dynamicOverlayGeos.pop()!.dispose();
    }
  }

  private rebuildWaypointLines(
    snapshot: MatchSnapshot,
    mode: CameraMode,
    time: number,
    rehearsalProgress: number
  ): void {
    this.clearDynamicOverlays();

    if (mode !== 'topdown') return;

    const unitPalette = [0x38bdf8, 0xa855f7, 0x22c55e, 0xfacc15];
    let colorIdx = 0;

    for (const u of snapshot.units) {
      if (!u.alive || u.faction !== snapshot.playerFaction || u.isPlayerControlled) continue;
      const lineColor = unitPalette[colorIdx % unitPalette.length];
      colorIdx++;

      if (u.waypoints.length === 0 && u.path.length === 0 && !u.breachTargetPos) continue;

      const pts: THREE.Vector3[] = [new THREE.Vector3(u.position.x, 0.09, u.position.z)];

      if (u.path.length > 0 && u.pathIndex < u.path.length) {
        for (let i = u.pathIndex; i < u.path.length; i++) {
          pts.push(new THREE.Vector3(u.path[i].x, 0.09, u.path[i].z));
        }
      }

      for (let i = 0; i < u.waypoints.length; i++) {
        const wp = u.waypoints[i];
        const last = pts[pts.length - 1];
        if (Math.hypot(last.x - wp.x, last.z - wp.z) > 0.25) {
          pts.push(new THREE.Vector3(wp.x, 0.09, wp.z));
        }

        // Waypoint node marker: Orange diamond for Door Breach/Stack, Circle for Move
        if (wp.kind === 'stack_door') {
          const diamond = new THREE.Mesh(this.wpDiamondGeo, this.wpDiamondMat);
          diamond.rotation.x = -Math.PI / 2;
          diamond.rotation.z = Math.PI / 4;
          diamond.position.set(wp.x, 0.11, wp.z);
          this.overlayGroup.add(diamond);
        } else {
          const node = new THREE.Mesh(
            this.wpRingGeo,
            this.getOverlayBasicMat(lineColor, true, 0.95)
          );
          node.rotation.x = -Math.PI / 2;
          node.position.set(wp.x, 0.11, wp.z);
          this.overlayGroup.add(node);
        }
      }

      if (pts.length >= 2) {
        const isHeld = u.aiState === 'STACK_UP_DOOR' || u.waypoints.some((w) => w.holdForGoCode);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        this.dynamicOverlayGeos.push(geo);

        if (isHeld) {
          const line = new THREE.Line(geo, this.wpHeldDashedMat);
          line.computeLineDistances();
          this.overlayGroup.add(line);
        } else {
          const line = new THREE.Line(geo, this.getOverlayLineMat(lineColor));
          this.overlayGroup.add(line);
        }

        // Animated chevrons flowing along path segments
        const chevMat = this.getOverlayBasicMat(isHeld ? 0xfb923c : lineColor);
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          const segLen = a.distanceTo(b);
          if (segLen < 0.7) continue;
          const count = Math.max(1, Math.floor(segLen / 2.2));
          const angle = Math.atan2(b.x - a.x, b.z - a.z);
          for (let c = 0; c < count; c++) {
            const t = (time * 0.55 + c / count) % 1;
            const px = a.x + (b.x - a.x) * t;
            const pz = a.z + (b.z - a.z) * t;
            const chev = new THREE.Mesh(this.wpChevronGeo, chevMat);
            chev.rotation.x = Math.PI / 2;
            chev.rotation.z = -angle;
            chev.position.set(px, 0.11, pz);
            this.overlayGroup.add(chev);
          }
        }

        // Ghost Rehearsal Preview ([H]): translucent holographic silhouette fast-forwarding along planned path
        if (rehearsalProgress > 0 && rehearsalProgress <= 1) {
          let totalDist = 0;
          const segLens: number[] = [];
          for (let i = 0; i < pts.length - 1; i++) {
            const len = pts[i].distanceTo(pts[i + 1]);
            segLens.push(len);
            totalDist += len;
          }
          if (totalDist > 0.1) {
            let targetD = rehearsalProgress * totalDist;
            let gx = pts[pts.length - 1].x;
            let gz = pts[pts.length - 1].z;
            for (let i = 0; i < segLens.length; i++) {
              if (targetD <= segLens[i] || i === segLens.length - 1) {
                const frac = segLens[i] > 1e-4 ? Math.min(1, targetD / segLens[i]) : 1;
                gx = pts[i].x + (pts[i + 1].x - pts[i].x) * frac;
                gz = pts[i].z + (pts[i + 1].z - pts[i].z) * frac;
                break;
              }
              targetD -= segLens[i];
            }
            const ghost = new THREE.Mesh(this.wpGhostGeo, this.wpGhostMat);
            ghost.position.set(gx, 0.85, gz);
            this.overlayGroup.add(ghost);
          }
        }
      }
    }
  }

  public dispose(): void {
    this.clearDynamicOverlays();
    for (const vis of this.visuals.values()) {
      this.disposeUnitVisual(vis);
    }
    this.visuals.clear();
    this.scene.remove(this.unitGroup);
    this.scene.remove(this.overlayGroup);

    this.unitBoxGeo.dispose();
    this.chestGeo.dispose();
    this.waistGeo.dispose();
    this.pelvisGeo.dispose();
    this.neckGeo.dispose();
    this.headGeo.dispose();
    this.thighGeo.dispose();
    this.shinGeo.dispose();
    this.bootGeo.dispose();
    this.shoulderGeo.dispose();
    this.upperArmGeo.dispose();
    this.armbandGeo.dispose();
    this.forearmGeo.dispose();
    this.handGeo.dispose();
    this.hitCylGeo.dispose();
    this.ringGeo.dispose();
    this.sightConeGeo.dispose();
    this.wpDiamondGeo.dispose();
    this.wpRingGeo.dispose();
    this.wpChevronGeo.dispose();
    this.wpGhostGeo.dispose();

    this.bootMat.dispose();
    this.gloveMat.dispose();
    this.pouchMat.dispose();
    this.beltBuckleMat.dispose();
    this.gunMetalMat.dispose();
    this.gunDarkMat.dispose();
    this.gunAccentMat.dispose();
    this.vaultBagMat.dispose();
    this.vaultStrapMat.dispose();
    this.hitInvisibleMat.dispose();
    this.wpDiamondMat.dispose();
    this.wpGhostMat.dispose();
    this.wpHeldDashedMat.dispose();

    for (const m of this.customMatCache.values()) m.dispose();
    for (const m of this.overlayBasicMatCache.values()) m.dispose();
    for (const m of this.overlayLineMatCache.values()) m.dispose();
    this.customMatCache.clear();
    this.overlayBasicMatCache.clear();
    this.overlayLineMatCache.clear();
  }
}
