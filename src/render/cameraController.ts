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

  // Need-for-Speed Driver chase cam spring, slow-mo cinematic orbit & FOV surge state
  private chaseCamInitialized = false;
  private chaseCamPos = new THREE.Vector3();
  private chaseCamVel = new THREE.Vector3();
  private chaseCamYaw = 0;
  private driftLookAhead = 0;
  private lastChaseGear = 1;
  private gearShiftPulse = 0;
  private wasChaseBoosting = false;
  private nosSurgePulse = 0;
  private bustOrbitElapsed = 0;
  private readonly chaseDesiredPos = new THREE.Vector3();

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
    this.chaseCamVel.set(0, 0, 0);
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
        // Need-for-Speed dynamic chase cam:
        // - Smooth speed-reactive critically-damped spring
        // - Subtle drift look-ahead yaw into S-curve apexes
        // - Crisp 6-speed gear-shift, NOS ignition & big-air FOV surge
        this.weaponRig.visible = false;
        const safeDt = Math.min(0.05, Math.max(0.001, dt));
        const speedAbs = Math.abs(chaseVan.speed);
        const speedNorm = Math.min(1, speedAbs / 38);

        // Gear upshift & NOS ignition pulses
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
        this.gearShiftPulse *= Math.exp(-safeDt * 8.5);
        this.nosSurgePulse *= Math.exp(-safeDt * 4.5);

        // Dynamic speed + NOS + gear-shift + big-air FOV surge (72 -> ~100 deg)
        const targetFov =
          72 +
          speedNorm * 13.5 +
          (chaseVan.boosting ? 10.5 : 0) +
          this.nosSurgePulse * 4.5 +
          this.gearShiftPulse * 2.4 +
          Math.min(5.0, jumpY * 1.4);
        if (Math.abs(this.camera.fov - targetFov) > 0.08) {
          const fovRate = targetFov > this.camera.fov ? 12.0 : 6.5;
          this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, safeDt * fovRate);
          this.camera.updateProjectionMatrix();
        }

        // Smooth chase yaw lag (looser during drifts so the car's tail whips visibly in front of camera)
        if (!this.chaseCamInitialized) {
          this.chaseCamYaw = chaseVan.yaw;
          this.driftLookAhead = 0;
        } else {
          let yawErr = chaseVan.yaw - this.chaseCamYaw;
          while (yawErr > Math.PI) yawErr -= Math.PI * 2;
          while (yawErr < -Math.PI) yawErr += Math.PI * 2;
          const yawFollowRate = chaseVan.drifting ? 4.6 : 7.8;
          this.chaseCamYaw += yawErr * Math.min(1, safeDt * yawFollowRate);
        }

        // Subtle drift look-ahead yaw into turn/slide apex
        const rawLookAhead =
          chaseVan.steerAngle * 0.14 + Math.max(-1, Math.min(1, chaseVan.lateralSpeed / 14)) * 0.18;
        const clampedLookAhead = Math.max(-0.24, Math.min(0.24, rawLookAhead));
        this.driftLookAhead += (clampedLookAhead - this.driftLookAhead) * Math.min(1, safeDt * 7.5);

        const shake = snapshot.chase.cameraShake + (chaseVan.boosting ? 0.12 : 0);
        const sx = shake > 0 ? Math.sin(snapshot.timeSeconds * 55) * shake * 0.28 : 0;
        const sy = shake > 0 ? Math.cos(snapshot.timeSeconds * 48) * shake * 0.2 : 0;

        // Speed-reactive pullback, NOS crouch height & ramp airtime elevation
        const backDist =
          7.4 +
          speedNorm * 2.25 +
          (chaseVan.boosting ? 1.25 : 0) +
          this.gearShiftPulse * 0.38 +
          Math.min(1.6, jumpY * 0.35);
        const camHeight =
          3.65 + speedNorm * 0.38 - (chaseVan.boosting ? 0.24 : 0) + jumpY * 0.72;
        const backX = Math.sin(this.chaseCamYaw) * backDist;
        const backZ = Math.cos(this.chaseCamYaw) * backDist;
        // Subtle lateral spring offset into drift for clearer apex sightline
        const rightX = Math.cos(this.chaseCamYaw);
        const rightZ = -Math.sin(this.chaseCamYaw);
        const latOffset = -this.driftLookAhead * 2.2;

        this.chaseDesiredPos.set(
          chaseVan.position.x + backX + rightX * latOffset,
          camHeight,
          chaseVan.position.z + backZ + rightZ * latOffset
        );

        if (!this.chaseCamInitialized) {
          this.chaseCamPos.copy(this.chaseDesiredPos);
          this.chaseCamVel.set(0, 0, 0);
          this.chaseCamInitialized = true;
        } else {
          // Critically-damped spring for silky speed-reactive chase feel
          const omega = 13.5 + speedNorm * 4.0;
          const exp = Math.exp(-omega * safeDt);
          const dx = this.chaseCamPos.x - this.chaseDesiredPos.x;
          const dy = this.chaseCamPos.y - this.chaseDesiredPos.y;
          const dz = this.chaseCamPos.z - this.chaseDesiredPos.z;
          const tx = (this.chaseCamVel.x + omega * dx) * safeDt;
          const ty = (this.chaseCamVel.y + omega * dy) * safeDt;
          const tz = (this.chaseCamVel.z + omega * dz) * safeDt;
          this.chaseCamVel.set(
            (this.chaseCamVel.x - omega * tx) * exp,
            (this.chaseCamVel.y - omega * ty) * exp,
            (this.chaseCamVel.z - omega * tz) * exp
          );
          this.chaseCamPos.set(
            this.chaseDesiredPos.x + (dx + tx) * exp,
            this.chaseDesiredPos.y + (dy + ty) * exp,
            this.chaseDesiredPos.z + (dz + tz) * exp
          );
        }

        this.camera.position.set(
          this.chaseCamPos.x + sx,
          this.chaseCamPos.y + sy,
          this.chaseCamPos.z
        );
        this.camera.up.set(0, 1, 0);
        const lookYaw = this.chaseCamYaw + this.driftLookAhead;
        this.camera.lookAt(
          chaseVan.position.x - Math.sin(lookYaw) * 12.0,
          1.35 + jumpY * 0.85,
          chaseVan.position.z - Math.cos(lookYaw) * 12.0
        );
        // Subtle horizon bank matching chassis roll during drifts
        this.camera.rotateZ(-chaseVan.bodyRoll * 0.24);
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

      const targetKick = cmd && cmd.fireCooldown > 0.06 ? 0.044 * (1 - 0.5 * gunnerAds) : 0;
      this.recoilKickZ += (targetKick - this.recoilKickZ) * Math.min(1, dt * 28);
      const rumbleScale = 1 - 0.75 * gunnerAds;
      const rumble =
        snapshot.chase.cameraShake > 0
          ? Math.sin(snapshot.timeSeconds * 42) * snapshot.chase.cameraShake * 0.006 * rumbleScale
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
