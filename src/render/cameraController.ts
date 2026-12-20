import * as THREE from 'three';
import type { CameraMode, MatchSnapshot } from '../sim/types';

/**
 * Dual-Mode Camera Controller (`Tab` toggle):
 * - Top-Down Tactical Blueprint Camera (WASD/Arrow pan + wheel zoom, crisp high-angle overview)
 * - First-Person Commander Camera (smooth stand/crouch eye height, recoil kick, greybox weapon viewmodel)
 * Never resets or teleports units on toggle.
 */
export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'topdown';

  private topDownTarget = new THREE.Vector3(0, 0, 2);
  private topDownHeight = 36;
  private baseFov = 74;
  private currentEyeY = 1.56;
  private currentRoll = 0;
  private currentLean = 0;

  // Dynamic Driver chase cam smooth follow, slow-mo cinematic orbit & capped FOV state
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

  // Minimal flat-greybox FPS carbine viewmodel attached to camera
  private readonly weaponRig = new THREE.Group();
  private recoilKickZ = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.08, 460);
    this.camera.rotation.order = 'YXZ';
    this.buildGreyboxWeaponViewmodel();
    this.camera.add(this.weaponRig);
  }

  private buildGreyboxWeaponViewmodel(): void {
    const gunBodyMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const gunAccentMat = new THREE.MeshLambertMaterial({ color: 0x475569 });
    const sightMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.085, 0.36), gunBodyMat);
    receiver.position.set(0.22, -0.21, -0.44);
    this.weaponRig.add(receiver);

    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.24), gunAccentMat);
    barrel.position.set(0.22, -0.19, -0.68);
    this.weaponRig.add(barrel);

    const optic = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.034, 0.07), gunAccentMat);
    optic.position.set(0.22, -0.155, -0.42);
    this.weaponRig.add(optic);

    const dot = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.008), sightMat);
    dot.position.set(0.22, -0.155, -0.38);
    this.weaponRig.add(dot);

    this.weaponRig.visible = false;
  }

  public setMode(nextMode: CameraMode, snapshot: MatchSnapshot): void {
    this.mode = nextMode;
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
    if (this.mode === 'fps') {
      this.camera.fov = clamped;
      this.camera.updateProjectionMatrix();
    }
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
    const chaseVan = snapshot.chase.active
      ? snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van')
      : undefined;

    if (chaseVan) {
      if (this.mode === 'topdown') {
        this.chaseCamInitialized = false;
        this.weaponRig.visible = false;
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
        // Planted, rock-steady Highway Chase Camera:
        // - Smooth exponential follow keeping car centered in lower third with level horizon
        // - Tamed micro-bump impact shake (~80% reduced, zero continuous speed/NOS jitter)
        // - Clean capped FOV surge (base 64° -> max 78° under NOS)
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

    if (this.mode === 'topdown') {
      this.weaponRig.visible = false;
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

    // Hide greybox viewmodel while scoped into the AWP overlay so sight picture stays crystal clear
    this.weaponRig.visible = cmd.alive && !(isSniper && adsBlend > 0.55);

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

    // Subtle procedural weapon kick, ADS center-pull & 75% head-bob/sway dampening while ADS
    const bobScale = 1 - 0.75 * adsBlend;
    const targetKick = cmd.fireCooldown > 0.06 ? 0.048 * (1 - 0.4 * adsBlend) : 0;
    this.recoilKickZ += (targetKick - this.recoilKickZ) * Math.min(1, dt * 26);
    const speed = Math.hypot(cmd.velocity.x, cmd.velocity.z);
    const bob = speed > 0.2 ? Math.sin(snapshot.timeSeconds * 11) * 0.008 * bobScale : 0;
    this.weaponRig.position.set(
      -0.14 * adsBlend,
      bob + 0.045 * adsBlend - (cmd.reloading ? 0.09 : 0),
      this.recoilKickZ
    );
    this.weaponRig.rotation.x = cmd.reloading ? -0.45 : cmd.recoilPitch * 0.65 * bobScale;
  }
}
