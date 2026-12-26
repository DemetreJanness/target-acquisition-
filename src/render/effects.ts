import * as THREE from 'three';
import type { ActiveBullet, C4ChargeEvent, MatchSnapshot, ProjectileEvent, SmokeGrenadeEvent } from '../sim/types';
import type { WeaponId } from '../sim/weapons';

interface ActiveTracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  createdAt: number;
  duration: number;
  baseOpacity: number;
}

interface ActiveMuzzleBurst {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  createdAt: number;
  duration: number;
  baseScale: number;
}

interface ActiveSpark {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  baseScale: number;
  createdAt: number;
  duration: number;
}

interface ActiveShellCasing {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rvx: number;
  rvy: number;
  rvz: number;
  bounces: number;
  createdAt: number;
  duration: number;
}

interface ActiveDustPuff {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  vx: number;
  vy: number;
  vz: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
  rotSpeed: number;
  createdAt: number;
  duration: number;
}

interface SmokePuffDef {
  obj: THREE.Object3D;
  sprite?: THREE.Sprite;
  isBlob: boolean;
  ox: number;
  oy: number;
  oz: number;
  scaleMult: number;
  phase: number;
  rotSpeed: number;
  // Reactive bullet & explosion parting state
  partTimer: number;
  partDuration: number;
  partStrength: number;
  pushX: number;
  pushY: number;
  pushZ: number;
}

interface ActiveSmokeVisual {
  group: THREE.Group;
  canister: THREE.Mesh;
  canisterMat: THREE.MeshStandardMaterial;
  cloudGroup: THREE.Group;
  puffs: SmokePuffDef[];
  puffMats: THREE.SpriteMaterial[];
  blobMats: THREE.MeshLambertMaterial[];
}

function createSoftPuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, size, size);

  // Layered soft radial puffs for an organic volumetric smoke/dust look
  const lobes = [
    { x: 64, y: 64, r: 58, a: 0.72 },
    { x: 48, y: 56, r: 38, a: 0.45 },
    { x: 80, y: 60, r: 36, a: 0.42 },
    { x: 62, y: 78, r: 36, a: 0.42 },
    { x: 64, y: 46, r: 32, a: 0.38 },
  ];
  for (const l of lobes) {
    const grad = ctx.createRadialGradient(l.x, l.y, l.r * 0.12, l.x, l.y, l.r);
    grad.addColorStop(0, `rgba(255, 255, 255, ${l.a})`);
    grad.addColorStop(0.5, `rgba(235, 242, 250, ${l.a * 0.55})`);
    grad.addColorStop(1, 'rgba(200, 215, 230, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMuzzleStarTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Bright core glow
  const core = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  core.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  core.addColorStop(0.28, 'rgba(255, 240, 170, 0.92)');
  core.addColorStop(0.65, 'rgba(251, 146, 60, 0.35)');
  core.addColorStop(1, 'rgba(251, 146, 60, 0.0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // Crisp 4-point muzzle star flares
  ctx.save();
  ctx.translate(64, 64);
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 4);
    const spike = ctx.createLinearGradient(-56, 0, 56, 0);
    spike.addColorStop(0, 'rgba(255, 220, 120, 0)');
    spike.addColorStop(0.5, 'rgba(255, 255, 240, 0.95)');
    spike.addColorStop(1, 'rgba(255, 220, 120, 0)');
    ctx.fillStyle = spike;
    ctx.fillRect(-56, -5, 112, 10);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBulletHoleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft radial charcoal scorch halo
  const halo = ctx.createRadialGradient(32, 32, 4, 32, 32, 28);
  halo.addColorStop(0, 'rgba(6, 9, 15, 0.96)');
  halo.addColorStop(0.32, 'rgba(15, 23, 42, 0.78)');
  halo.addColorStop(0.68, 'rgba(30, 41, 59, 0.28)');
  halo.addColorStop(1, 'rgba(30, 41, 59, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(32, 32, 28, 0, Math.PI * 2);
  ctx.fill();

  // Crisp dark impact crater center + chipped plaster rim
  ctx.fillStyle = '#020617';
  ctx.beginPath();
  ctx.arc(32, 32, 7.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    ctx.beginPath();
    ctx.moveTo(32 + Math.cos(a) * 8, 32 + Math.sin(a) * 8);
    ctx.lineTo(32 + Math.cos(a) * 17, 32 + Math.sin(a) * 17);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-impact tactical combat & pursuit VFX (60fps budgeted, shared geometries/textures):
 * - Weapon-distinct & hit-zone-distinct volumetric hitscan tracers
 * - 3D starburst muzzle flashes + smoothly decaying player & AI dynamic muzzle lights (bloom-ready)
 * - Bouncing metallic brass / red shotgun shell-casing particles
 * - Billboard impact dust puffs (wall hits, wall-bangs, and vehicle tire drift smoke)
 * - Volumetric layered billboard-sprite smoke grenade clouds (`snapshot.smokes`)
 * - Flashbang canisters/detonations + Hot Pursuit NOS trail & drift sparks
 */
export class EffectsRenderer {
  private readonly scene: THREE.Scene;
  private readonly group = new THREE.Group();
  private readonly seenProjectileIds = new Set<string>();
  private readonly seenShatterIds = new Set<string>();
  private readonly tracers: ActiveTracer[] = [];
  private readonly muzzleBursts: ActiveMuzzleBurst[] = [];
  private readonly sparks: ActiveSpark[] = [];
  private readonly casings: ActiveShellCasing[] = [];
  private readonly dustPuffs: ActiveDustPuff[] = [];
  private readonly bulletDecals: THREE.Mesh[] = [];
  private bulletDecalCursor = 0;
  private readonly prevVehicleSpeeds = new Map<string, number>();
  private readonly flashMeshes = new Map<string, THREE.Mesh>();
  private readonly smokeVisuals = new Map<string, ActiveSmokeVisual>();
  private readonly c4Visuals = new Map<
    string,
    {
      group: THREE.Group;
      satchel: THREE.Group;
      ledMat: THREE.MeshBasicMaterial;
      blastSphere: THREE.Mesh;
      blastMat: THREE.MeshBasicMaterial;
      shockRing: THREE.Mesh;
      shockMat: THREE.MeshBasicMaterial;
      burstSpawned: boolean;
    }
  >();

  private readonly muzzleLight = new THREE.PointLight(0xfef08a, 0, 12, 1.8);
  private readonly aiMuzzleLight = new THREE.PointLight(0xfef08a, 0, 10, 1.8);
  private readonly flashLight = new THREE.PointLight(0xffffff, 0, 20, 1.4);
  private readonly nosLight = new THREE.PointLight(0x38bdf8, 0, 12, 1.8);
  private readonly c4Light = new THREE.PointLight(0xf97316, 0, 22, 1.5);

  private muzzleTimer = 0;
  private muzzleMaxDuration = 0.05;
  private muzzlePeakIntensity = 0;
  private aiMuzzleTimer = 0;
  private aiMuzzleMaxDuration = 0.045;
  private aiMuzzlePeakIntensity = 0;
  private vehicleFxAccum = 0;

  // Shared geometries & procedural textures
  private readonly unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  private readonly canisterGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.24, 8);
  private readonly flashSphereGeo = new THREE.SphereGeometry(1.0, 14, 10);
  private readonly smokeBlobGeo = new THREE.IcosahedronGeometry(0.55, 1);
  private readonly shockRingGeo = new THREE.RingGeometry(0.65, 1.0, 28);
  private readonly glassShardGeo = new THREE.ConeGeometry(0.085, 0.24, 3);
  private readonly bulletDecalGeo = new THREE.PlaneGeometry(0.18, 0.18);
  private readonly casingGeo: THREE.CylinderGeometry;
  private readonly muzzlePlaneGeo = new THREE.PlaneGeometry(1, 1);
  private readonly puffTex: THREE.CanvasTexture;
  private readonly muzzleStarTex: THREE.CanvasTexture;
  private readonly bulletHoleTex: THREE.CanvasTexture;
  private readonly bulletDecalMat: THREE.MeshBasicMaterial;

  // Shared shell casing & glass shard materials
  private readonly brassCasingMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.26,
    metalness: 0.86,
  });
  private readonly shotgunShellMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.42,
    metalness: 0.25,
  });
  private readonly glassShardMat = new THREE.MeshPhysicalMaterial({
    color: 0xe0f2fe,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.45,
    roughness: 0.06,
    metalness: 0.2,
    transparent: true,
    opacity: 0.84,
    clearcoat: 1.0,
  });

  // Pooled flying ballistic projectile tracers (fast gold/white vs penetrated dim orange-amber)
  private readonly ballisticPool: THREE.Mesh[] = [];
  private readonly seenPenetratedBullets = new Set<string>();
  private readonly ballisticFastMat = new THREE.MeshBasicMaterial({
    color: 0xfffbeb,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private readonly ballisticPenetratedMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  private readonly tmpStart = new THREE.Vector3();
  private readonly tmpEnd = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.casingGeo = new THREE.CylinderGeometry(0.013, 0.013, 0.052, 6);
    this.casingGeo.rotateX(Math.PI / 2);
    this.puffTex = createSoftPuffTexture();
    this.muzzleStarTex = createMuzzleStarTexture();
    this.bulletHoleTex = createBulletHoleTexture();
    this.bulletDecalMat = new THREE.MeshBasicMaterial({
      map: this.bulletHoleTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    scene.add(this.group);
    scene.add(this.muzzleLight);
    scene.add(this.aiMuzzleLight);
    scene.add(this.flashLight);
    scene.add(this.nosLight);
    scene.add(this.c4Light);
  }

  public update(snapshot: MatchSnapshot, dt: number): void {
    const now = snapshot.timeSeconds;
    const safeDt = Math.min(0.05, Math.max(0.001, dt));

    // Build quick shooter weapon & suppressor lookup for distinct tracer/muzzle/casing styling
    const shooterWeapons = new Map<string, WeaponId>();
    const shooterSuppressed = new Map<string, boolean>();
    for (const u of snapshot.units) {
      shooterWeapons.set(u.id, u.weaponId);
      shooterSuppressed.set(u.id, Boolean(u.attachments?.suppressor));
    }

    // Track per-frame shotgun pellet de-duplication so 1 shotgun blast spawns 1 muzzle flash & 1 shell
    const shotBurstSeenThisFrame = new Set<string>();

    // Spawn tracers, muzzle flashes, shell casings & impact bursts/dust for newly emitted hitscan events
    for (const p of snapshot.recentProjectiles) {
      if (this.seenProjectileIds.has(p.id)) continue;
      this.seenProjectileIds.add(p.id);

      const weaponId: WeaponId = shooterWeapons.get(p.shooterId) ?? 'carbine';
      const suppressed = shooterSuppressed.get(p.shooterId) ?? false;
      this.spawnTracer(p, weaponId, now);
      this.spawnImpactBurst(p, weaponId, now);
      this.applyBulletPartingToSmokes(p);

      const burstKey = `${p.shooterId}_${p.tick}`;
      if (!shotBurstSeenThisFrame.has(burstKey)) {
        shotBurstSeenThisFrame.add(burstKey);
        this.spawnMuzzleBurst(p, weaponId, now, suppressed);
        this.spawnShellCasing(p, weaponId, now);

        const isCmd = p.shooterId === snapshot.commanderId;
        const targetLight = isCmd ? this.muzzleLight : this.aiMuzzleLight;
        targetLight.position.set(p.origin.x, p.origin.y - 0.08, p.origin.z);

        let peak = 5.4;
        let dur = 0.05;
        let hex = 0xfef08a;
        if (suppressed) {
          hex = 0xbae6fd;
          peak = isCmd ? 2.1 : 1.4;
          dur = 0.028;
        } else if (weaponId === 'sniper' || weaponId === 'shotgun') {
          hex = 0xfde047;
          peak = isCmd ? 8.5 : 5.8;
          dur = 0.068;
        } else if (weaponId === 'smg') {
          hex = 0xbae6fd;
          peak = isCmd ? 3.2 : 2.2;
          dur = 0.038;
        } else {
          hex = 0xfef08a;
          peak = isCmd ? 5.8 : 3.8;
          dur = 0.05;
        }
        targetLight.color.setHex(hex);
        targetLight.intensity = peak;
        if (isCmd) {
          this.muzzlePeakIntensity = peak;
          this.muzzleMaxDuration = dur;
          this.muzzleTimer = dur;
        } else {
          this.aiMuzzlePeakIntensity = peak;
          this.aiMuzzleMaxDuration = dur;
          this.aiMuzzleTimer = dur;
        }
      }
    }

    // Keep seen set bounded
    if (this.seenProjectileIds.size > 240) {
      this.seenProjectileIds.clear();
      for (const p of snapshot.recentProjectiles) this.seenProjectileIds.add(p.id);
    }

    // Smooth quadratic decay on player & AI muzzle flash dynamic lights
    if (this.muzzleTimer > 0) {
      this.muzzleTimer = Math.max(0, this.muzzleTimer - safeDt);
      const frac = this.muzzleMaxDuration > 0 ? this.muzzleTimer / this.muzzleMaxDuration : 0;
      this.muzzleLight.intensity = this.muzzlePeakIntensity * frac * frac;
    } else {
      this.muzzleLight.intensity = 0;
    }

    if (this.aiMuzzleTimer > 0) {
      this.aiMuzzleTimer = Math.max(0, this.aiMuzzleTimer - safeDt);
      const frac = this.aiMuzzleMaxDuration > 0 ? this.aiMuzzleTimer / this.aiMuzzleMaxDuration : 0;
      this.aiMuzzleLight.intensity = this.aiMuzzlePeakIntensity * frac * frac;
    } else {
      this.aiMuzzleLight.intensity = 0;
    }

    // Update 3D starburst muzzle flash bursts
    for (let i = this.muzzleBursts.length - 1; i >= 0; i--) {
      const mb = this.muzzleBursts[i];
      const age = now - mb.createdAt;
      if (age >= mb.duration || age < 0) {
        this.group.remove(mb.group);
        mb.mat.dispose();
        this.muzzleBursts.splice(i, 1);
      } else {
        const frac = 1 - age / mb.duration;
        mb.mat.opacity = frac;
        mb.group.scale.setScalar(mb.baseScale * (0.65 + (1 - frac) * 0.65));
      }
    }

    // Update bouncing brass & shotgun shell casings
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      const age = now - c.createdAt;
      if (age >= c.duration || age < 0) {
        this.group.remove(c.mesh);
        this.casings.splice(i, 1);
      } else {
        c.vy -= 11.5 * safeDt;
        c.mesh.position.x += c.vx * safeDt;
        c.mesh.position.y += c.vy * safeDt;
        c.mesh.position.z += c.vz * safeDt;

        if (c.mesh.position.y <= 0.025) {
          c.mesh.position.y = 0.025;
          if (c.bounces < 2 && Math.abs(c.vy) > 0.6) {
            c.vy = -c.vy * 0.42;
            c.vx *= 0.62;
            c.vz *= 0.62;
            c.rvx *= 0.55;
            c.rvy *= 0.55;
            c.rvz *= 0.55;
            c.bounces++;
          } else {
            c.vy = 0;
            c.vx *= 0.85;
            c.vz *= 0.85;
            c.rvx *= 0.7;
            c.rvy *= 0.7;
            c.rvz *= 0.7;
          }
        }

        c.mesh.rotation.x += c.rvx * safeDt;
        c.mesh.rotation.y += c.rvy * safeDt;
        c.mesh.rotation.z += c.rvz * safeDt;

        // Shrink cleanly in the final 0.2s so casings disappear naturally
        const rem = c.duration - age;
        if (rem < 0.2) {
          c.mesh.scale.setScalar(Math.max(0.05, rem / 0.2));
        }
      }
    }

    // Update billboard impact dust puffs & tire smoke
    for (let i = this.dustPuffs.length - 1; i >= 0; i--) {
      const dp = this.dustPuffs[i];
      const age = now - dp.createdAt;
      if (age >= dp.duration || age < 0) {
        this.group.remove(dp.sprite);
        dp.mat.dispose();
        this.dustPuffs.splice(i, 1);
      } else {
        const t = age / dp.duration;
        dp.vx *= 1 - Math.min(0.9, safeDt * 3.2);
        dp.vz *= 1 - Math.min(0.9, safeDt * 3.2);
        dp.sprite.position.x += dp.vx * safeDt;
        dp.sprite.position.y = Math.max(0.08, dp.sprite.position.y + dp.vy * safeDt);
        dp.sprite.position.z += dp.vz * safeDt;
        const sc = dp.startScale + (dp.endScale - dp.startScale) * Math.sqrt(t);
        dp.sprite.scale.set(sc, sc, 1);
        dp.mat.rotation += dp.rotSpeed * safeDt;
        dp.mat.opacity = dp.baseOpacity * (1 - t) * (1 - t * 0.35);
      }
    }

    // Sync pooled flying ballistic tracers (`snapshot.activeBullets`)
    this.syncActiveBullets(snapshot.activeBullets ?? [], now);

    // Sync tactical smoke grenade canisters & dense 3D volumetric reactive clouds (`snapshot.smokes`)
    this.updateSmokeVolumes(snapshot.smokes ?? [], safeDt, now);

    // Sync planted C4 breaching charges & dramatic fiery blast shockwave VFX (`snapshot.c4Events`)
    this.updateC4Charges(snapshot.c4Events ?? [], now);

    // Spawn 3D sparkling glass shard bursts & cover splinter debris for `shatterEvents`
    const shatterEvents = (
      snapshot as MatchSnapshot & {
        shatterEvents?: Array<{ id: string; kind: string; position: { x: number; y: number; z: number } }>;
      }
    ).shatterEvents;
    if (shatterEvents && shatterEvents.length > 0) {
      for (const ev of shatterEvents) {
        if (this.seenShatterIds.has(ev.id)) continue;
        this.seenShatterIds.add(ev.id);
        if (ev.kind === 'glass') {
          this.spawnGlassShatterBurst(ev.position.x, ev.position.y, ev.position.z, now);
        } else {
          this.spawnCoverDebrisBurst(ev.position.x, ev.position.y, ev.position.z, now);
        }
      }
      if (this.seenShatterIds.size > 120) {
        this.seenShatterIds.clear();
        for (const ev of shatterEvents) this.seenShatterIds.add(ev.id);
      }
    }

    // Apply radial blast clearing to nearby smoke clouds on fresh C4 / Flashbang detonations!
    for (const c4 of snapshot.c4Events ?? []) {
      if (c4.detonated && c4.detonateAge < 0.08) {
        this.applyExplosionToSmokes(c4.position, Math.max(4.5, c4.blastRadius || 4.5), 1.45, 2.2);
      }
    }
    for (const fb of snapshot.flashbangs) {
      if (fb.detonated && fb.detonateAge < 0.08) {
        this.applyExplosionToSmokes(fb.position, Math.max(3.5, fb.radius * 0.75), 1.15, 1.4);
      }
    }

    // Subtle vehicle drift tire sparks, drift smoke & NOS trail glow during Hot Pursuit
    this.updateVehicleChaseFx(snapshot, safeDt, now);

    // Expire tracers with smooth opacity fade
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      const age = now - tr.createdAt;
      if (age >= tr.duration || age < 0) {
        this.group.remove(tr.mesh);
        tr.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        const frac = 1 - age / tr.duration;
        tr.mat.opacity = tr.baseOpacity * frac;
      }
    }

    // Sync tactical flashbang canisters & detonation flashes
    const activeFbIds = new Set<string>();
    let maxFlashIntensity = 0;
    for (const fb of snapshot.flashbangs) {
      activeFbIds.add(fb.id);
      let m = this.flashMeshes.get(fb.id);
      if (!m) {
        m = new THREE.Mesh(
          this.canisterGeo,
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 1 })
        );
        this.group.add(m);
        this.flashMeshes.set(fb.id, m);
      }
      m.position.set(fb.position.x, fb.position.y, fb.position.z);
      const mat = m.material as THREE.MeshBasicMaterial;
      if (fb.detonated) {
        if (m.geometry !== this.flashSphereGeo) m.geometry = this.flashSphereGeo;
        const t = Math.min(1, fb.detonateAge / 0.45);
        m.scale.setScalar(0.8 + t * fb.radius * 0.65);
        mat.color.setHex(0xffffff);
        mat.opacity = Math.max(0, (1 - t) * 0.85);
        if (1 - t > maxFlashIntensity) {
          maxFlashIntensity = 1 - t;
          this.flashLight.position.set(fb.position.x, fb.position.y + 0.6, fb.position.z);
        }
      } else {
        m.scale.setScalar(1);
        mat.color.setHex(0x38bdf8);
        mat.opacity = 1;
      }
    }
    this.flashLight.intensity = maxFlashIntensity * 14;

    for (const [id, m] of this.flashMeshes.entries()) {
      if (!activeFbIds.has(id)) {
        this.group.remove(m);
        (m.material as THREE.Material).dispose();
        this.flashMeshes.delete(id);
      }
    }

    // Update & expire velocity-driven impact sparks & chase particles
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      const age = now - sp.createdAt;
      if (age >= sp.duration || age < 0) {
        this.group.remove(sp.mesh);
        sp.mat.dispose();
        this.sparks.splice(i, 1);
      } else {
        sp.vy -= sp.gravity * safeDt;
        sp.mesh.position.x += sp.vx * safeDt;
        sp.mesh.position.y = Math.max(0.03, sp.mesh.position.y + sp.vy * safeDt);
        sp.mesh.position.z += sp.vz * safeDt;
        const frac = 1 - age / sp.duration;
        sp.mesh.scale.setScalar(Math.max(0.15, sp.baseScale * frac));
        sp.mat.opacity = frac;
      }
    }
  }

  private applyBulletPartingToSmokes(p: ProjectileEvent): void {
    if (this.smokeVisuals.size === 0) return;
    const ax = p.origin.x;
    const ay = p.origin.y;
    const az = p.origin.z;
    const abx = p.end.x - ax;
    const aby = p.end.y - ay;
    const abz = p.end.z - az;
    const abLenSq = abx * abx + aby * aby + abz * abz;
    if (abLenSq < 1e-4) return;

    const partRadius = 1.25;
    const partRadiusSq = partRadius * partRadius;

    for (const vis of this.smokeVisuals.values()) {
      if (!vis.cloudGroup.visible) continue;
      const gx = vis.group.position.x;
      const gy = vis.group.position.y;
      const gz = vis.group.position.z;

      for (let i = 0; i < vis.puffs.length; i++) {
        const pf = vis.puffs[i];
        const wx = gx + pf.obj.position.x;
        const wy = gy + pf.obj.position.y;
        const wz = gz + pf.obj.position.z;

        const t = Math.max(
          0,
          Math.min(1, ((wx - ax) * abx + (wy - ay) * aby + (wz - az) * abz) / abLenSq)
        );
        const cx = ax + abx * t;
        const cy = ay + aby * t;
        const cz = az + abz * t;
        const dx = wx - cx;
        const dy = wy - cy;
        const dz = wz - cz;
        const dSq = dx * dx + dy * dy + dz * dz;

        if (dSq < partRadiusSq) {
          const dist = Math.sqrt(dSq) || 0.01;
          const strength = Math.max(0.55, 1 - dist / partRadius);
          pf.partDuration = 1.1;
          pf.partTimer = Math.max(pf.partTimer, 1.1);
          pf.partStrength = Math.max(pf.partStrength, strength * 0.92);
          pf.pushX = (dx / dist) * 1.25;
          pf.pushY = (dy / dist) * 0.85;
          pf.pushZ = (dz / dist) * 1.25;
        }
      }
    }
  }

  private applyExplosionToSmokes(
    epicenter: { x: number; y: number; z: number },
    blastRadius: number,
    duration: number,
    pushDist: number
  ): void {
    const maxRange = blastRadius + 3.8;
    const maxRangeSq = maxRange * maxRange;

    for (const vis of this.smokeVisuals.values()) {
      if (!vis.cloudGroup.visible) continue;
      const gx = vis.group.position.x;
      const gy = vis.group.position.y;
      const gz = vis.group.position.z;

      for (let i = 0; i < vis.puffs.length; i++) {
        const pf = vis.puffs[i];
        const wx = gx + pf.obj.position.x;
        const wy = gy + pf.obj.position.y;
        const wz = gz + pf.obj.position.z;
        const dx = wx - epicenter.x;
        const dy = wy - epicenter.y;
        const dz = wz - epicenter.z;
        const dSq = dx * dx + dy * dy + dz * dz;

        if (dSq < maxRangeSq) {
          const dist = Math.sqrt(dSq) || 0.01;
          const falloff = Math.max(0.35, 1 - dist / maxRange);
          pf.partDuration = duration;
          pf.partTimer = duration;
          pf.partStrength = Math.min(0.96, 0.72 + falloff * 0.25);
          pf.pushX = (dx / dist) * pushDist * falloff;
          pf.pushY = Math.max(0.2, (dy / dist) * pushDist * 0.55 * falloff);
          pf.pushZ = (dz / dist) * pushDist * falloff;
        }
      }
    }
  }

  private updateSmokeVolumes(smokes: SmokeGrenadeEvent[], dt: number, now: number): void {
    const activeIds = new Set<string>();

    for (const sm of smokes) {
      activeIds.add(sm.id);
      let vis = this.smokeVisuals.get(sm.id);
      if (!vis) {
        vis = this.createSmokeVisual(sm);
        this.smokeVisuals.set(sm.id, vis);
        this.group.add(vis.group);
      }

      vis.group.position.set(sm.position.x, sm.position.y, sm.position.z);

      if (!sm.deployed) {
        vis.canister.visible = true;
        vis.canister.rotation.x = now * 11;
        vis.canister.rotation.z = now * 8;
        vis.cloudGroup.visible = false;
      } else {
        vis.canister.visible = false;
        vis.cloudGroup.visible = true;

        const dur = Math.max(1, sm.duration || 12);
        const age = Math.max(0, sm.age || 0);
        const expandT = Math.min(1, age / 0.55);
        const smoothExpand = 1 - Math.pow(1 - expandT, 3);
        const fadeOutStart = Math.max(0.6, dur - 2.2);
        const fadeT = age > fadeOutStart ? Math.max(0, 1 - (age - fadeOutStart) / 2.2) : 1;
        const r = Math.max(1.8, sm.radius || 3.6);

        // Gently billow, rotate & apply reactive bullet/explosion parting to all 32 volumetric puffs
        for (let i = 0; i < vis.puffs.length; i++) {
          const pf = vis.puffs[i];
          let partFactor = 0;
          if (pf.partTimer > 0) {
            pf.partTimer = Math.max(0, pf.partTimer - dt);
            const norm = pf.partDuration > 0 ? pf.partTimer / pf.partDuration : 0;
            // Fast punch open, smooth slow billow-back recovery
            partFactor = Math.pow(norm, 0.65) * pf.partStrength;
            if (pf.partTimer <= 0) pf.partStrength = 0;
          }

          const swirlX = Math.sin(now * 0.6 + pf.phase) * 0.2;
          const swirlZ = Math.cos(now * 0.55 + pf.phase * 1.3) * 0.2;
          const driftY = Math.sin(now * 0.78 + pf.phase) * 0.14;

          pf.obj.position.set(
            (pf.ox * r + swirlX) * smoothExpand + pf.pushX * partFactor,
            Math.max(0.28, (pf.oy * r * 0.64 + driftY) * smoothExpand + 0.22 + pf.pushY * partFactor),
            (pf.oz * r + swirlZ) * smoothExpand + pf.pushZ * partFactor
          );

          const shrink = Math.max(0.14, 1 - partFactor * 0.82);
          if (pf.isBlob) {
            const blobSc = r * pf.scaleMult * (0.38 + 0.62 * smoothExpand) * shrink;
            pf.obj.scale.set(blobSc, blobSc * 0.88, blobSc);
            pf.obj.rotation.set(
              pf.phase + now * pf.rotSpeed * 0.5,
              pf.phase * 1.3 + now * pf.rotSpeed,
              0
            );
          } else if (pf.sprite) {
            const puffSize =
              r * pf.scaleMult * (0.42 + 0.58 * smoothExpand) * (1 + (1 - fadeT) * 0.25) * shrink;
            pf.sprite.scale.set(puffSize, puffSize, 1);
            pf.sprite.material.rotation = pf.phase + now * pf.rotSpeed;
          }
        }

        // Semi-translucent, readable atmospheric smoke (0.42–0.58) so edge silhouettes read cleanly
        const alpha = expandT * fadeT;
        vis.blobMats[0].opacity = 0.54 * alpha;
        vis.blobMats[1].opacity = 0.48 * alpha;
        vis.blobMats[2].opacity = 0.42 * alpha;
        vis.puffMats[0].opacity = 0.58 * alpha;
        vis.puffMats[1].opacity = 0.5 * alpha;
        vis.puffMats[2].opacity = 0.42 * alpha;
      }
    }

    for (const [id, vis] of this.smokeVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(vis.group);
        vis.canisterMat.dispose();
        for (const m of vis.puffMats) m.dispose();
        for (const m of vis.blobMats) m.dispose();
        this.smokeVisuals.delete(id);
      }
    }
  }

  private createSmokeVisual(sm: SmokeGrenadeEvent): ActiveSmokeVisual {
    const group = new THREE.Group();

    const canisterMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      emissive: 0x94a3b8,
      emissiveIntensity: 0.35,
      roughness: 0.45,
      metalness: 0.5,
    });
    const canister = new THREE.Mesh(this.canisterGeo, canisterMat);
    canister.castShadow = true;
    group.add(canister);

    const cloudGroup = new THREE.Group();
    cloudGroup.visible = false;
    group.add(cloudGroup);

    // Three ambient-lit semi-translucent tonal tiers for atmospheric 3D volumetric blobs
    const tintUpper =
      sm.throwerFaction === 'order' ? 0xdbeafe : sm.throwerFaction === 'outlaw' ? 0xe5e7eb : 0xe2e8f0;
    const blobMats = [
      new THREE.MeshLambertMaterial({ color: tintUpper, transparent: true, opacity: 0, depthWrite: false }),
      new THREE.MeshLambertMaterial({ color: 0xb4c2d3, transparent: true, opacity: 0, depthWrite: false }),
      new THREE.MeshLambertMaterial({ color: 0x8695a8, transparent: true, opacity: 0, depthWrite: false }),
    ];

    const puffMats = [
      new THREE.SpriteMaterial({
        map: this.puffTex,
        color: tintUpper,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
      new THREE.SpriteMaterial({
        map: this.puffTex,
        color: 0xb8c4d4,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
      new THREE.SpriteMaterial({
        map: this.puffTex,
        color: 0x8b99ad,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    ];

    // Deterministic dense 32-puff dome: 20 solid shaded 3D icosahedron blobs + 12 soft perimeter sprites
    let seed = 0;
    for (let i = 0; i < sm.id.length; i++) seed = (seed * 31 + sm.id.charCodeAt(i)) >>> 0;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const puffs: SmokePuffDef[] = [];
    const blobCount = 14;
    const spriteCount = 14;

    for (let i = 0; i < blobCount; i++) {
      let ox = 0;
      let oy = 0.4;
      let oz = 0;
      let scaleMult = 0.5;
      let matIdx = 1;

      if (i < 4) {
        // Soft central core
        const ang = (i / 4) * Math.PI * 2 + rand() * 0.4;
        const dist = 0.1 + rand() * 0.22;
        ox = Math.cos(ang) * dist;
        oz = Math.sin(ang) * dist;
        oy = 0.28 + rand() * 0.42;
        scaleMult = 0.56 + rand() * 0.16;
        matIdx = 0;
      } else if (i < 10) {
        // Mid billowing ring
        const ang = ((i - 4) / 6) * Math.PI * 2 + (rand() - 0.5) * 0.25;
        const dist = 0.44 + rand() * 0.22;
        ox = Math.cos(ang) * dist;
        oz = Math.sin(ang) * dist;
        oy = 0.18 + rand() * 0.32;
        scaleMult = 0.5 + rand() * 0.16;
        matIdx = i % 2 === 0 ? 1 : 2;
      } else {
        // Upper crown
        const ang = ((i - 10) / 4) * Math.PI * 2 + rand() * 0.5;
        const dist = 0.2 + rand() * 0.26;
        ox = Math.cos(ang) * dist;
        oz = Math.sin(ang) * dist;
        oy = 0.65 + rand() * 0.25;
        scaleMult = 0.48 + rand() * 0.14;
        matIdx = 0;
      }

      const blob = new THREE.Mesh(this.smokeBlobGeo, blobMats[matIdx]);
      cloudGroup.add(blob);
      puffs.push({
        obj: blob,
        isBlob: true,
        ox,
        oy,
        oz,
        scaleMult,
        phase: rand() * Math.PI * 2,
        rotSpeed: (rand() > 0.5 ? 1 : -1) * (0.2 + rand() * 0.3),
        partTimer: 0,
        partDuration: 0.55,
        partStrength: 0,
        pushX: 0,
        pushY: 0,
        pushZ: 0,
      });
    }

    for (let i = 0; i < spriteCount; i++) {
      const ang = (i / spriteCount) * Math.PI * 2 + (rand() - 0.5) * 0.3;
      const dist = 0.55 + rand() * 0.26;
      const ox = Math.cos(ang) * dist;
      const oz = Math.sin(ang) * dist;
      const oy = 0.22 + rand() * 0.55;
      const scaleMult = 0.85 + rand() * 0.25;
      const matIdx = i % 3;

      const sprite = new THREE.Sprite(puffMats[matIdx]);
      cloudGroup.add(sprite);
      puffs.push({
        obj: sprite,
        sprite,
        isBlob: false,
        ox,
        oy,
        oz,
        scaleMult,
        phase: rand() * Math.PI * 2,
        rotSpeed: (rand() > 0.5 ? 1 : -1) * (0.14 + rand() * 0.2),
        partTimer: 0,
        partDuration: 0.55,
        partStrength: 0,
        pushX: 0,
        pushY: 0,
        pushZ: 0,
      });
    }

    return { group, canister, canisterMat, cloudGroup, puffs, puffMats, blobMats };
  }

  private spawnMuzzleBurst(
    p: ProjectileEvent,
    weaponId: WeaponId,
    now: number,
    suppressed = false
  ): void {
    if (this.muzzleBursts.length >= 24) return;

    this.tmpDir
      .set(p.end.x - p.origin.x, p.end.y - p.origin.y, p.end.z - p.origin.z)
      .normalize();

    let color = 0xfef08a;
    let baseScale = 0.34;
    let duration = 0.045;
    if (suppressed) {
      // Subtler tight cyan-white suppressed flash instead of a fiery starburst
      color = 0xbae6fd;
      baseScale = 0.17;
      duration = 0.026;
    } else if (weaponId === 'sniper' || weaponId === 'deagle') {
      color = 0xfde047;
      baseScale = weaponId === 'sniper' ? 0.58 : 0.48;
      duration = weaponId === 'sniper' ? 0.06 : 0.052;
    } else if (weaponId === 'shotgun' || weaponId === 'lmg') {
      color = 0xfdba74;
      baseScale = weaponId === 'shotgun' ? 0.52 : 0.44;
      duration = 0.055;
    } else if (weaponId === 'smg' || weaponId === 'p90') {
      color = weaponId === 'smg' ? 0xbae6fd : 0xfef08a;
      baseScale = weaponId === 'smg' ? 0.22 : 0.28;
      duration = 0.034;
    } else if (weaponId === 'pistol') {
      color = 0xfef08a;
      baseScale = 0.26;
      duration = 0.038;
    }

    const mat = new THREE.MeshBasicMaterial({
      map: this.muzzleStarTex,
      color,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const grp = new THREE.Group();
    const p1 = new THREE.Mesh(this.muzzlePlaneGeo, mat);
    const p2 = new THREE.Mesh(this.muzzlePlaneGeo, mat);
    p2.rotation.y = Math.PI / 2;
    const p3 = new THREE.Mesh(this.muzzlePlaneGeo, mat);
    p3.rotation.x = Math.PI / 2;
    grp.add(p1, p2, p3);

    // Place slightly ahead of muzzle origin
    grp.position.set(
      p.origin.x + this.tmpDir.x * 0.28,
      p.origin.y - 0.08 + this.tmpDir.y * 0.28,
      p.origin.z + this.tmpDir.z * 0.28
    );
    grp.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    grp.scale.setScalar(baseScale);

    this.group.add(grp);
    this.muzzleBursts.push({ group: grp, mat, createdAt: now, duration, baseScale });
  }

  private spawnShellCasing(p: ProjectileEvent, weaponId: WeaponId, now: number): void {
    if (this.casings.length >= 64) {
      const oldest = this.casings.shift();
      if (oldest) this.group.remove(oldest.mesh);
    }

    this.tmpDir
      .set(p.end.x - p.origin.x, 0, p.end.z - p.origin.z)
      .normalize();
    if (this.tmpDir.lengthSq() < 0.01) this.tmpDir.set(0, 0, -1);
    this.tmpRight.crossVectors(this.tmpDir, this.tmpUp).normalize();

    const mat = weaponId === 'shotgun' ? this.shotgunShellMat : this.brassCasingMat;
    const mesh = new THREE.Mesh(this.casingGeo, mat);
    mesh.position.set(
      p.origin.x + this.tmpRight.x * 0.16,
      Math.max(0.4, p.origin.y - 0.14),
      p.origin.z + this.tmpRight.z * 0.16
    );
    const scale = weaponId === 'shotgun' ? 1.45 : weaponId === 'sniper' ? 1.35 : 1.0;
    mesh.scale.setScalar(scale);

    const sideSpd = 1.45 + Math.random() * 1.1;
    const backSpd = 0.35 + Math.random() * 0.45;
    const vx = this.tmpRight.x * sideSpd - this.tmpDir.x * backSpd + (Math.random() - 0.5) * 0.45;
    const vy = 1.25 + Math.random() * 0.95;
    const vz = this.tmpRight.z * sideSpd - this.tmpDir.z * backSpd + (Math.random() - 0.5) * 0.45;

    this.group.add(mesh);
    this.casings.push({
      mesh,
      vx,
      vy,
      vz,
      rvx: (Math.random() - 0.5) * 24,
      rvy: (Math.random() - 0.5) * 24,
      rvz: (Math.random() - 0.5) * 24,
      bounces: 0,
      createdAt: now,
      duration: 0.85 + Math.random() * 0.35,
    });
  }

  private spawnDustPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: number,
    startScale: number,
    endScale: number,
    baseOpacity: number,
    duration: number,
    now: number
  ): void {
    if (this.dustPuffs.length >= 64) {
      const oldest = this.dustPuffs.shift();
      if (oldest) {
        this.group.remove(oldest.sprite);
        oldest.mat.dispose();
      }
    }

    const mat = new THREE.SpriteMaterial({
      map: this.puffTex,
      color,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      rotation: Math.random() * Math.PI * 2,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(startScale, startScale, 1);

    this.group.add(sprite);
    this.dustPuffs.push({
      sprite,
      mat,
      vx,
      vy,
      vz,
      startScale,
      endScale,
      baseOpacity,
      rotSpeed: (Math.random() - 0.5) * 2.2,
      createdAt: now,
      duration,
    });
  }

  private spawnTracer(p: ProjectileEvent, weaponId: WeaponId, now: number): void {
    this.tmpStart.set(p.origin.x, p.origin.y - 0.08, p.origin.z);
    this.tmpEnd.set(p.end.x, p.end.y, p.end.z);
    const length = this.tmpStart.distanceTo(this.tmpEnd);
    if (length < 0.05) return;

    const isHeadshot = p.hitZone === 'head';
    let color: number;
    let thickness: number;
    let duration: number;
    let opacity = 0.94;

    if (weaponId === 'sniper') {
      color = isHeadshot ? 0xfef08a : p.shooterFaction === 'order' ? 0xe0f2fe : 0xfde047;
      thickness = isHeadshot ? 0.058 : 0.046;
      duration = 0.21;
      opacity = 0.98;
    } else if (weaponId === 'deagle') {
      color = isHeadshot ? 0xfef08a : 0xfbbf24;
      thickness = isHeadshot ? 0.044 : 0.034;
      duration = 0.14;
      opacity = 0.96;
    } else if (weaponId === 'lmg') {
      color = isHeadshot ? 0xfef08a : p.shooterFaction === 'order' ? 0x93c5fd : 0xfb923c;
      thickness = 0.028;
      duration = 0.11;
      opacity = 0.92;
    } else if (isHeadshot) {
      color = 0xfef08a;
      thickness = 0.034;
      duration = 0.13;
    } else if (weaponId === 'shotgun') {
      color = p.shooterFaction === 'order' ? 0xfdba74 : 0xfb923c;
      thickness = 0.022;
      duration = 0.075;
      opacity = 0.86;
    } else if (weaponId === 'smg' || weaponId === 'p90') {
      color = p.shooterFaction === 'order' ? 0x93c5fd : 0xfca5a5;
      thickness = weaponId === 'p90' ? 0.015 : 0.013;
      duration = 0.068;
      opacity = 0.84;
    } else if (weaponId === 'pistol') {
      color = p.shooterFaction === 'order' ? 0x7dd3fc : 0xfca5a5;
      thickness = 0.016;
      duration = 0.08;
    } else {
      color = p.shooterFaction === 'order' ? 0x7dd3fc : 0xfca5a5;
      thickness = 0.02;
      duration = 0.095;
    }

    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(this.unitBoxGeo, mat);
    this.tmpMid.addVectors(this.tmpStart, this.tmpEnd).multiplyScalar(0.5);
    mesh.position.copy(this.tmpMid);
    mesh.lookAt(this.tmpEnd);
    mesh.scale.set(thickness, thickness, length);

    this.group.add(mesh);
    this.tracers.push({ mesh, mat, createdAt: now, duration, baseOpacity: opacity });
  }

  private spawnImpactBurst(p: ProjectileEvent, weaponId: WeaponId, now: number): void {
    // Incoming direction reversed for ricochet kickback & dust blowback
    this.tmpDir
      .set(p.origin.x - p.end.x, p.origin.y - p.end.y, p.origin.z - p.end.z)
      .normalize();

    if (p.hitZone === 'head') {
      // Unmistakable 2-frame white-gold headshot core flash + 4 crisp starburst chips
      this.spawnSparkChip(p.end.x, p.end.y, p.end.z, 0, 0.3, 0, 0, 0xffffff, 2.1, 0.045, now);
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.6;
        const spd = 2.6 + Math.random() * 2.2;
        this.spawnSparkChip(
          p.end.x,
          p.end.y,
          p.end.z,
          Math.cos(ang) * spd,
          1.4 + Math.random() * 1.8,
          Math.sin(ang) * spd,
          9.0,
          i % 2 === 0 ? 0xfacc15 : 0xfef08a,
          1.25,
          0.085,
          now
        );
      }
      return;
    }

    if (p.hitZone === 'body') {
      const count = p.killed ? 4 : 2;
      const coreScale = p.killed ? 1.55 : 1.15;
      this.spawnSparkChip(p.end.x, p.end.y, p.end.z, 0, 0.2, 0, 0, 0xef4444, coreScale, 0.04, now);
      for (let i = 0; i < count; i++) {
        const spd = 1.6 + Math.random() * 1.9;
        this.spawnSparkChip(
          p.end.x,
          p.end.y,
          p.end.z,
          this.tmpDir.x * spd + (Math.random() - 0.5) * 2.4,
          0.6 + Math.random() * 1.5,
          this.tmpDir.z * spd + (Math.random() - 0.5) * 2.4,
          10.0,
          p.killed && i === 0 ? 0xfca5a5 : 0xef4444,
          0.95,
          0.075,
          now
        );
      }
      // Subtle drywall/wood dust puff on wall-banged body hits
      if (p.wallBanged) {
        this.spawnDustPuff(
          p.end.x,
          p.end.y,
          p.end.z,
          this.tmpDir.x * 0.7,
          0.45,
          this.tmpDir.z * 0.7,
          0xcbd5e1,
          0.22,
          0.78,
          0.42,
          0.36,
          now
        );
      }
      return;
    }

    // World/wall impact: crisp flash + ricochet sparks + billowing concrete dust puffs
    const ricochetCount = weaponId === 'shotgun' ? 1 : weaponId === 'sniper' ? 4 : 2;
    this.spawnSparkChip(
      p.end.x,
      p.end.y,
      p.end.z,
      0,
      0,
      0,
      0,
      weaponId === 'sniper' ? 0xffffff : 0xfde68a,
      weaponId === 'sniper' ? 1.6 : 1.05,
      0.04,
      now
    );
    for (let i = 0; i < ricochetCount; i++) {
      const spd = 2.0 + Math.random() * 2.4;
      this.spawnSparkChip(
        p.end.x,
        p.end.y,
        p.end.z,
        this.tmpDir.x * spd + (Math.random() - 0.5) * 2.0,
        0.9 + Math.random() * 1.6,
        this.tmpDir.z * spd + (Math.random() - 0.5) * 2.0,
        12.0,
        0xfde68a,
        0.75,
        0.075,
        now
      );
    }

    // Pooled bullet-impact scorch/hole decal snapped flush to wall/cover/floor (64-slot ring buffer)
    this.spawnBulletDecal(p, weaponId);

    // Concrete/plaster impact dust puffs (1 per shotgun pellet, 2-3 for rifles/snipers)
    const puffCount = weaponId === 'shotgun' ? 1 : weaponId === 'sniper' ? 3 : 2;
    const dustBaseSize = weaponId === 'sniper' ? 0.34 : 0.22;
    const dustEndSize = weaponId === 'sniper' ? 1.25 : 0.82;
    for (let i = 0; i < puffCount; i++) {
      const kick = 0.55 + Math.random() * 0.9;
      this.spawnDustPuff(
        p.end.x + this.tmpDir.x * 0.08 + (Math.random() - 0.5) * 0.08,
        Math.max(0.1, p.end.y + (Math.random() - 0.5) * 0.08),
        p.end.z + this.tmpDir.z * 0.08 + (Math.random() - 0.5) * 0.08,
        this.tmpDir.x * kick + (Math.random() - 0.5) * 0.65,
        0.35 + Math.random() * 0.55,
        this.tmpDir.z * kick + (Math.random() - 0.5) * 0.65,
        i === 0 ? 0xcbd5e1 : 0x94a3b8,
        dustBaseSize,
        dustEndSize + Math.random() * 0.25,
        0.48,
        0.34 + Math.random() * 0.2,
        now
      );
    }
  }

  private updateVehicleChaseFx(snapshot: MatchSnapshot, dt: number, now: number): void {
    if (!snapshot.chase.active || snapshot.roundOver) {
      this.nosLight.intensity = 0;
      return;
    }

    this.vehicleFxAccum += dt;
    const shouldEmit = this.vehicleFxAccum >= 0.032;
    if (shouldEmit) {
      this.vehicleFxAccum = 0;
    }

    let anyBoosting = false;

    for (const v of snapshot.chase.vehicles) {
      if (!v.alive) continue;
      if (v.kind !== 'getaway_van' && v.kind !== 'interceptor') continue;

      const fwdX = -Math.sin(v.yaw);
      const fwdZ = -Math.cos(v.yaw);
      const rightX = Math.cos(v.yaw);
      const rightZ = -Math.sin(v.yaw);
      const rearDist = v.length * 0.48;
      const halfTrack = v.width * 0.36;

      if (v.boosting && v.kind === 'getaway_van') {
        anyBoosting = true;
        const rearX = v.position.x - fwdX * (rearDist + 0.35);
        const rearZ = v.position.z - fwdZ * (rearDist + 0.35);
        this.nosLight.position.set(rearX, Math.max(0.75, v.position.y + 0.75), rearZ);
        this.nosLight.intensity = 7.2;

        if (shouldEmit && this.sparks.length < 140) {
          for (const side of [-1, 1]) {
            const ex = v.position.x - fwdX * rearDist + rightX * (halfTrack * 0.55 * side);
            const ez = v.position.z - fwdZ * rearDist + rightZ * (halfTrack * 0.55 * side);
            this.spawnSparkChip(
              ex,
              Math.max(0.38, v.position.y + 0.38),
              ez,
              -fwdX * 5.5 + (Math.random() - 0.5) * 0.7,
              0.2 + Math.random() * 0.4,
              -fwdZ * 5.5 + (Math.random() - 0.5) * 0.7,
              0,
              Math.random() > 0.35 ? 0x38bdf8 : 0xe0f2fe,
              2.3,
              0.14,
              now
            );
          }
        }
      }

      if (shouldEmit && v.drifting && Math.abs(v.speed) > 6 && this.sparks.length < 140) {
        for (const side of [-1, 1]) {
          const wx = v.position.x - fwdX * (rearDist * 0.85) + rightX * (halfTrack * side);
          const wz = v.position.z - fwdZ * (rearDist * 0.85) + rightZ * (halfTrack * side);
          this.spawnSparkChip(
            wx,
            0.12,
            wz,
            -fwdX * 2.5 + rightX * side * 1.4 + (Math.random() - 0.5) * 1.2,
            0.8 + Math.random() * 1.3,
            -fwdZ * 2.5 + rightZ * side * 1.4 + (Math.random() - 0.5) * 1.2,
            9.5,
            Math.random() > 0.4 ? 0xfbbf24 : 0xf97316,
            1.1,
            0.12,
            now
          );
        }
        // Bright billowing dual-wheel tire smoke puffs during hard drifts
        for (const side of [-1, 1]) {
          if (Math.random() < 0.72) {
            const wx = v.position.x - fwdX * (rearDist * 0.9) + rightX * (halfTrack * side);
            const wz = v.position.z - fwdZ * (rearDist * 0.9) + rightZ * (halfTrack * side);
            this.spawnDustPuff(
              wx,
              0.24,
              wz,
              -fwdX * 1.4 + rightX * side * 0.95,
              0.68,
              -fwdZ * 1.4 + rightZ * side * 0.95,
              0xe2e8f0,
              0.55,
              2.15,
              0.46,
              0.52,
              now
            );
          }
        }
      }

      // Metallic spark showers on highway guardrail scrapes!
      if (shouldEmit && Math.abs(v.position.x) > 19.3 && Math.abs(v.speed) > 8 && this.sparks.length < 155) {
        const wallSign = v.position.x > 0 ? 1 : -1;
        const sx = v.position.x + wallSign * (v.width * 0.52);
        const sz = v.position.z;
        for (let i = 0; i < 4; i++) {
          this.spawnSparkChip(
            sx,
            0.48 + Math.random() * 0.35,
            sz + (Math.random() - 0.5) * 1.4,
            -wallSign * (1.2 + Math.random() * 2.2) - fwdX * (3.5 + Math.random() * 3.0),
            1.0 + Math.random() * 2.0,
            -fwdZ * (3.5 + Math.random() * 3.0) + (Math.random() - 0.5) * 1.5,
            10.5,
            i === 0 ? 0xffffff : i % 2 === 0 ? 0xfef08a : 0xf97316,
            1.25,
            0.16 + Math.random() * 0.08,
            now
          );
        }
      }

      // Metallic collision / PIT ram spark burst on sudden speed drop or impact flash
      const prevSpd = this.prevVehicleSpeeds.get(v.id) ?? v.speed;
      const spdDrop = Math.abs(prevSpd - v.speed);
      this.prevVehicleSpeeds.set(v.id, v.speed);
      if ((spdDrop > 5.5 || (v.hitFlashTimer > 0.07 && shouldEmit)) && this.sparks.length < 155) {
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
          const spd = 2.8 + Math.random() * 4.2;
          this.spawnSparkChip(
            v.position.x + Math.cos(ang) * (v.width * 0.45),
            0.65 + Math.random() * 0.4,
            v.position.z + Math.sin(ang) * (v.length * 0.35),
            Math.cos(ang) * spd - fwdX * 2.2,
            1.6 + Math.random() * 2.6,
            Math.sin(ang) * spd - fwdZ * 2.2,
            11.0,
            i % 3 === 0 ? 0xffffff : 0xfbbf24,
            1.35,
            0.2 + Math.random() * 0.1,
            now
          );
        }
      }
    }

    if (!anyBoosting) {
      this.nosLight.intensity = 0;
    }
  }

  private spawnGlassShatterBurst(x: number, y: number, z: number, now: number): void {
    // Crisp specular white-cyan shatter flash + 16 spinning sparkling 3D glass shards
    this.spawnSparkChip(x, y, z, 0, 0.2, 0, 0, 0xe0f2fe, 2.2, 0.06, now);
    for (let i = 0; i < 16; i++) {
      if (this.casings.length >= 96) {
        const oldest = this.casings.shift();
        if (oldest) this.group.remove(oldest.mesh);
      }
      const mesh = new THREE.Mesh(this.glassShardGeo, this.glassShardMat);
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.9,
        Math.max(0.35, y + (Math.random() - 0.5) * 0.8),
        z + (Math.random() - 0.5) * 0.9
      );
      mesh.scale.setScalar(0.65 + Math.random() * 0.9);
      const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.0 + Math.random() * 3.8;
      this.group.add(mesh);
      this.casings.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 1.4 + Math.random() * 2.8,
        vz: Math.sin(ang) * spd,
        rvx: (Math.random() - 0.5) * 28,
        rvy: (Math.random() - 0.5) * 28,
        rvz: (Math.random() - 0.5) * 28,
        bounces: 0,
        createdAt: now,
        duration: 0.75 + Math.random() * 0.45,
      });
    }
  }

  private spawnCoverDebrisBurst(x: number, y: number, z: number, now: number): void {
    // Chunky concrete/wood splinters + 4 billowing destruction dust puffs
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.2 + Math.random() * 3.6;
      this.spawnSparkChip(
        x + (Math.random() - 0.5) * 0.6,
        Math.max(0.3, y),
        z + (Math.random() - 0.5) * 0.6,
        Math.cos(ang) * spd,
        1.8 + Math.random() * 2.8,
        Math.sin(ang) * spd,
        11.5,
        i % 2 === 0 ? 0x64748b : 0x94a3b8,
        1.4 + Math.random() * 0.8,
        0.3 + Math.random() * 0.2,
        now
      );
    }
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
      this.spawnDustPuff(
        x + Math.cos(ang) * 0.35,
        Math.max(0.35, y),
        z + Math.sin(ang) * 0.35,
        Math.cos(ang) * 1.4,
        0.75 + Math.random() * 0.7,
        Math.sin(ang) * 1.4,
        0x94a3b8,
        0.55,
        2.2,
        0.58,
        0.7,
        now
      );
    }
  }

  private spawnBulletDecal(p: ProjectileEvent, weaponId: WeaponId): void {
    const MAX_DECALS = 64;
    let mesh = this.bulletDecals[this.bulletDecalCursor];
    if (!mesh) {
      mesh = new THREE.Mesh(this.bulletDecalGeo, this.bulletDecalMat);
      this.group.add(mesh);
      this.bulletDecals[this.bulletDecalCursor] = mesh;
    }
    this.bulletDecalCursor = (this.bulletDecalCursor + 1) % MAX_DECALS;

    // Snap decal normal to dominant incoming axis (all CQB walls/cover/floors are axis-aligned)
    let nx = 0;
    let ny = 0;
    let nz = 0;
    if (p.end.y <= 0.08) {
      ny = 1;
    } else if (Math.abs(this.tmpDir.x) >= Math.abs(this.tmpDir.z)) {
      nx = this.tmpDir.x >= 0 ? 1 : -1;
    } else {
      nz = this.tmpDir.z >= 0 ? 1 : -1;
    }

    mesh.position.set(p.end.x + nx * 0.016, Math.max(0.02, p.end.y + ny * 0.016), p.end.z + nz * 0.016);
    mesh.lookAt(mesh.position.x + nx, mesh.position.y + ny, mesh.position.z + nz);
    mesh.rotateZ(Math.random() * Math.PI * 2);

    const scale =
      weaponId === 'sniper' || weaponId === 'deagle'
        ? 1.45
        : weaponId === 'lmg' || weaponId === 'shotgun'
          ? 1.25
          : 0.92;
    mesh.scale.setScalar(scale);
  }

  private spawnSparkChip(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    gravity: number,
    color: number,
    baseScale: number,
    duration: number,
    now: number
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.sparkGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(baseScale);
    this.group.add(mesh);
    this.sparks.push({ mesh, mat, vx, vy, vz, gravity, baseScale, createdAt: now, duration });
  }

  private updateC4Charges(c4Events: C4ChargeEvent[], now: number): void {
    const activeIds = new Set<string>();
    let maxBlastLight = 0;
    let blinkLight = 0;

    for (const c4 of c4Events) {
      activeIds.add(c4.id);
      let vis = this.c4Visuals.get(c4.id);
      if (!vis) {
        const group = new THREE.Group();
        const satchel = new THREE.Group();
        const body = new THREE.Mesh(
          this.unitBoxGeo,
          new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.2 })
        );
        body.scale.set(0.28, 0.16, 0.22);
        const ledMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
        const led = new THREE.Mesh(this.unitBoxGeo, ledMat);
        led.scale.set(0.07, 0.07, 0.07);
        led.position.set(0, 0.1, 0);
        satchel.add(body, led);
        group.add(satchel);

        const blastMat = new THREE.MeshBasicMaterial({
          color: 0xf97316,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const blastSphere = new THREE.Mesh(this.flashSphereGeo, blastMat);
        blastSphere.visible = false;
        group.add(blastSphere);

        const shockMat = new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const shockRing = new THREE.Mesh(this.shockRingGeo, shockMat);
        shockRing.rotation.x = -Math.PI / 2;
        shockRing.position.y = 0.08;
        shockRing.visible = false;
        group.add(shockRing);

        this.group.add(group);
        vis = { group, satchel, ledMat, blastSphere, blastMat, shockRing, shockMat, burstSpawned: false };
        this.c4Visuals.set(c4.id, vis);
      }

      vis.group.position.set(c4.position.x, c4.position.y, c4.position.z);

      if (!c4.detonated) {
        vis.satchel.visible = true;
        vis.blastSphere.visible = false;
        vis.shockRing.visible = false;
        // Blink rate accelerates sharply as fuse approaches 0!
        const fracRem = Math.max(0.05, c4.fuseTimer / Math.max(0.1, c4.fuseDuration));
        const blinkFreq = 6 + (1 - fracRem) * 26;
        const on = Math.sin(now * blinkFreq * Math.PI) > 0;
        vis.ledMat.color.setHex(on ? 0xff2222 : 0x450a0a);
        if (on && 2.2 > blinkLight && maxBlastLight === 0) {
          blinkLight = 2.2;
          this.c4Light.color.setHex(0xef4444);
          this.c4Light.position.set(c4.position.x, c4.position.y + 0.3, c4.position.z);
        }
      } else {
        vis.satchel.visible = false;
        const t = Math.min(1, c4.detonateAge / 0.55);
        vis.blastSphere.visible = t < 1;
        vis.shockRing.visible = t < 1;
        const rad = Math.max(2.5, c4.blastRadius || 4.5);
        vis.blastSphere.scale.setScalar(0.5 + Math.sqrt(t) * rad * 0.72);
        vis.blastMat.color.setHex(t < 0.22 ? 0xfef08a : 0xf97316);
        vis.blastMat.opacity = Math.max(0, (1 - t) * 0.85);

        vis.shockRing.scale.setScalar(0.4 + t * rad * 1.15);
        vis.shockMat.opacity = Math.max(0, (1 - t) * 0.82);

        const intensity = (1 - t) * 22;
        if (intensity > maxBlastLight) {
          maxBlastLight = intensity;
          this.c4Light.color.setHex(0xfb923c);
          this.c4Light.position.set(c4.position.x, c4.position.y + 0.8, c4.position.z);
        }

        if (!vis.burstSpawned) {
          vis.burstSpawned = true;
          // 14 flying concrete/wood blast debris sparks + 6 billowing blast smoke/dust puffs!
          for (let i = 0; i < 14; i++) {
            const ang = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
            const spd = 3.5 + Math.random() * 5.2;
            this.spawnSparkChip(
              c4.position.x,
              Math.max(0.4, c4.position.y),
              c4.position.z,
              Math.cos(ang) * spd,
              2.2 + Math.random() * 3.8,
              Math.sin(ang) * spd,
              11.0,
              i % 3 === 0 ? 0xfef08a : i % 3 === 1 ? 0xf97316 : 0x94a3b8,
              1.6 + Math.random() * 0.8,
              0.28 + Math.random() * 0.22,
              now
            );
          }
          for (let i = 0; i < 6; i++) {
            const ang = (i / 6) * Math.PI * 2 + Math.random() * 0.5;
            const spd = 1.2 + Math.random() * 2.0;
            this.spawnDustPuff(
              c4.position.x + Math.cos(ang) * 0.4,
              Math.max(0.4, c4.position.y),
              c4.position.z + Math.sin(ang) * 0.4,
              Math.cos(ang) * spd,
              0.9 + Math.random() * 1.1,
              Math.sin(ang) * spd,
              i % 2 === 0 ? 0x94a3b8 : 0x475569,
              0.7,
              2.9 + Math.random() * 0.8,
              0.65,
              0.85 + Math.random() * 0.35,
              now
            );
          }
        }
      }
    }

    this.c4Light.intensity = maxBlastLight > 0 ? maxBlastLight : blinkLight;

    for (const [id, vis] of this.c4Visuals.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(vis.group);
        vis.satchel.children.forEach((ch) => {
          const mt = (ch as THREE.Mesh).material;
          if (mt && !Array.isArray(mt)) mt.dispose();
        });
        vis.blastMat.dispose();
        vis.shockMat.dispose();
        this.c4Visuals.delete(id);
      }
    }
  }

  private syncActiveBullets(bullets: ActiveBullet[], now: number): void {
    const maxPool = 96;
    const count = Math.min(bullets.length, maxPool);

    while (this.ballisticPool.length < count) {
      const mesh = new THREE.Mesh(this.unitBoxGeo, this.ballisticFastMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.ballisticPool.push(mesh);
    }

    for (let i = 0; i < count; i++) {
      const b = bullets[i];
      const mesh = this.ballisticPool[i];
      this.tmpEnd.set(b.position.x, b.position.y, b.position.z);
      this.tmpStart.set(b.prevPosition.x, b.prevPosition.y, b.prevPosition.z);

      this.tmpDir.subVectors(this.tmpEnd, this.tmpStart);
      let segLen = this.tmpDir.length();
      if (segLen < 0.001) {
        this.tmpDir.set(b.velocity.x, b.velocity.y, b.velocity.z);
        if (this.tmpDir.lengthSq() < 0.0001) {
          mesh.visible = false;
          continue;
        }
        this.tmpDir.normalize();
      } else {
        this.tmpDir.divideScalar(segLen);
      }

      // Fast bullets draw a sleek bright gold-white streak; penetrated bullets visibly shorten & dim to orange-amber
      const minStreak = b.penetrated
        ? Math.max(0.35, Math.min(1.05, b.speed * 0.0085))
        : Math.max(0.65, Math.min(2.3, b.speed * 0.0115));
      const streakLen = Math.max(segLen, minStreak);

      this.tmpMid.copy(this.tmpEnd).addScaledVector(this.tmpDir, -streakLen * 0.5);
      mesh.position.copy(this.tmpMid);
      mesh.lookAt(this.tmpEnd);
      const thickness = b.penetrated ? 0.022 : 0.017;
      mesh.scale.set(thickness, thickness, streakLen);
      mesh.material = b.penetrated ? this.ballisticPenetratedMat : this.ballisticFastMat;
      mesh.visible = true;

      // Emit a subtle amber penetration spark burst the first frame a bullet punches through cover
      if (b.penetrated && !this.seenPenetratedBullets.has(b.id)) {
        this.seenPenetratedBullets.add(b.id);
        this.spawnPenetrationSparks(b.prevPosition.x, b.prevPosition.y, b.prevPosition.z, now);
      }
    }

    for (let i = count; i < this.ballisticPool.length; i++) {
      this.ballisticPool[i].visible = false;
    }

    if (this.seenPenetratedBullets.size > 160) {
      this.seenPenetratedBullets.clear();
      for (let i = 0; i < count; i++) {
        if (bullets[i].penetrated) this.seenPenetratedBullets.add(bullets[i].id);
      }
    }
  }

  private spawnPenetrationSparks(x: number, y: number, z: number, now: number): void {
    const sparkCount = 4;
    for (let i = 0; i < sparkCount; i++) {
      if (this.sparks.length >= 120) break;
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xfb923c : 0xfde047,
        transparent: true,
        opacity: 0.92,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      const scale = 0.55 + Math.random() * 0.45;
      mesh.scale.setScalar(scale);
      this.group.add(mesh);
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 3.4;
      this.sparks.push({
        mesh,
        mat,
        vx: Math.cos(ang) * spd,
        vy: 0.8 + Math.random() * 2.2,
        vz: Math.sin(ang) * spd,
        gravity: 9.8,
        baseScale: scale,
        createdAt: now,
        duration: 0.16 + Math.random() * 0.12,
      });
    }
  }

  public dispose(): void {
    for (const tr of this.tracers) {
      this.group.remove(tr.mesh);
      tr.mat.dispose();
    }
    this.tracers.length = 0;

    for (const mb of this.muzzleBursts) {
      this.group.remove(mb.group);
      mb.mat.dispose();
    }
    this.muzzleBursts.length = 0;

    for (const sp of this.sparks) {
      this.group.remove(sp.mesh);
      sp.mat.dispose();
    }
    this.sparks.length = 0;

    for (const c of this.casings) {
      this.group.remove(c.mesh);
    }
    this.casings.length = 0;

    for (const dp of this.dustPuffs) {
      this.group.remove(dp.sprite);
      dp.mat.dispose();
    }
    this.dustPuffs.length = 0;

    for (const dec of this.bulletDecals) {
      this.group.remove(dec);
    }
    this.bulletDecals.length = 0;
    this.prevVehicleSpeeds.clear();

    for (const m of this.flashMeshes.values()) {
      this.group.remove(m);
      (m.material as THREE.Material).dispose();
    }
    this.flashMeshes.clear();

    for (const vis of this.smokeVisuals.values()) {
      this.group.remove(vis.group);
      vis.canisterMat.dispose();
      for (const m of vis.puffMats) m.dispose();
      for (const m of vis.blobMats) m.dispose();
    }
    this.smokeVisuals.clear();

    for (const vis of this.c4Visuals.values()) {
      this.group.remove(vis.group);
      vis.satchel.children.forEach((ch) => {
        const mt = (ch as THREE.Mesh).material;
        if (mt && !Array.isArray(mt)) mt.dispose();
      });
      vis.blastMat.dispose();
      vis.shockMat.dispose();
    }
    this.c4Visuals.clear();

    for (const m of this.ballisticPool) {
      this.group.remove(m);
    }
    this.ballisticPool.length = 0;
    this.seenPenetratedBullets.clear();

    this.scene.remove(this.group);
    this.scene.remove(this.muzzleLight);
    this.scene.remove(this.aiMuzzleLight);
    this.scene.remove(this.flashLight);
    this.scene.remove(this.nosLight);
    this.scene.remove(this.c4Light);

    this.unitBoxGeo.dispose();
    this.sparkGeo.dispose();
    this.canisterGeo.dispose();
    this.flashSphereGeo.dispose();
    this.smokeBlobGeo.dispose();
    this.shockRingGeo.dispose();
    this.glassShardGeo.dispose();
    this.bulletDecalGeo.dispose();
    this.casingGeo.dispose();
    this.muzzlePlaneGeo.dispose();
    this.puffTex.dispose();
    this.muzzleStarTex.dispose();
    this.bulletHoleTex.dispose();
    this.bulletDecalMat.dispose();
    this.brassCasingMat.dispose();
    this.shotgunShellMat.dispose();
    this.glassShardMat.dispose();
    this.ballisticFastMat.dispose();
    this.ballisticPenetratedMat.dispose();
  }
}
