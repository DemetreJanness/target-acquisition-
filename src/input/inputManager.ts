import * as THREE from 'three';
import type { NetClient } from '../net/netClient';
import type { CameraController } from '../render/cameraController';
import type { UnitRenderer } from '../render/unitRenderer';
import type { WorldVisuals } from '../render/worldBuilder';
import type { TacticalSimulation } from '../sim/gameLoop';
import type { InputIntent, Vec2 } from '../sim/types';
import { loadSettings, type GameSettings } from './keybinds';

export interface RadialWheelState {
  open: boolean;
  cursorX: number;
  cursorY: number;
  lockedDoorId: string | null;
  lockedDoorLabel: string | null;
  lockedPoint: Vec2 | null;
}

export interface InputCallbacks {
  onToggleMode: () => void;
  onResetRound: () => void;
  onToggleTournament: () => void;
  onToggleServerBrowser: () => void;
  onToggleBuyMenu: () => void;
  onCycleMapSeed: () => void;
  onGhostRehearsal: () => void;
  onUnlockAudio: () => void;
  onRadialCommit?: (state: RadialWheelState) => void;
}

/**
 * Clean input intent collector handling:
 * - FPS Pointer Lock mouse look, WASD/sprint/crouch, fire, reload, contextual commands
 * - Top-Down WASD/Arrow camera pan, wheel zoom, ground/door/unit raycasting & shift-chained waypoints
 * - Non-conflicting global & debug hotkeys
 */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private settings: GameSettings = loadSettings();

  public pointerLocked = false;
  public hoveredDoorId: string | null = null;
  public menuOpen = false;
  public extraModalOpen = false;
  public tournamentOpen = false;
  public serverBrowserOpen = false;
  public buyMenuOpen = false;

  private yaw = 0;
  private pitch = 0;
  private crouchToggle = false;
  private crouchJustPressed = false;
  private jumpPressed = false;
  private fireHeld = false;
  private fireJustPressed = false;
  private reloadPressed = false;
  private interactPressed = false;
  private squadOrderPressed = false;
  private goCodePressed = false;
  private regroupPressed = false;
  private seatSwapPressed = false;
  private flashbangPressed = false;
  private smokePressed = false;
  private c4Pressed = false;
  private adsHeld = false;
  private draggingLook = false;

  // Hold-[F] Radial Squad Command Wheel state
  private fHoldStartMs: number | null = null;
  private radialOpen = false;
  private radialCursorX = 0;
  private radialCursorY = 0;
  private radialLockedDoorId: string | null = null;
  private radialLockedDoorLabel: string | null = null;
  private radialLockedPoint: Vec2 | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sim: TacticalSimulation,
    private readonly netClient: NetClient,
    private readonly cameraCtrl: CameraController,
    private readonly getWorldVisuals: () => WorldVisuals,
    private readonly unitRenderer: UnitRenderer,
    private readonly callbacks: InputCallbacks
  ) {
    this.syncAimFromCommander();
    this.bindEvents();
  }

  public syncAimFromCommander(): void {
    const cmd = this.sim.getCommander();
    this.yaw = cmd.yaw;
    this.pitch = cmd.pitch;
    this.crouchToggle = cmd.crouching;
  }

  public applySettings(next: GameSettings): void {
    this.settings = next;
  }

  public getRadialState(): RadialWheelState {
    if (
      this.fHoldStartMs !== null &&
      !this.radialOpen &&
      !this.isModalOpen() &&
      performance.now() - this.fHoldStartMs >= 180
    ) {
      this.radialOpen = true;
      this.radialCursorX = 0;
      this.radialCursorY = 0;
    }
    return {
      open: this.radialOpen,
      cursorX: this.radialCursorX,
      cursorY: this.radialCursorY,
      lockedDoorId: this.radialLockedDoorId,
      lockedDoorLabel: this.radialLockedDoorLabel,
      lockedPoint: this.radialLockedPoint,
    };
  }

  public releasePointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  public requestPointerLock(): void {
    if (this.cameraCtrl.mode === 'fps' && !this.isModalOpen()) {
      this.canvas.requestPointerLock?.();
    }
  }

  private isModalOpen(): boolean {
    return (
      this.menuOpen ||
      this.extraModalOpen ||
      this.tournamentOpen ||
      this.serverBrowserOpen ||
      this.buyMenuOpen
    );
  }

  private isTypingInForm(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private bindEvents(): void {
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked) {
        this.fireHeld = false;
        this.adsHeld = false;
      }
    });

    window.addEventListener('keydown', (e) => {
      this.callbacks.onUnlockAudio();

      if (this.isTypingInForm(e)) {
        if (e.code === 'Escape' && this.serverBrowserOpen) {
          this.callbacks.onToggleServerBrowser();
        }
        return;
      }

      const kb = this.settings.keybinds;

      if (e.code === kb.toggleView) {
        e.preventDefault();
        if (!this.isModalOpen()) this.callbacks.onToggleMode();
        return;
      }

      if (e.code === 'F5') {
        if (this.menuOpen || this.extraModalOpen) return;
        e.preventDefault();
        this.callbacks.onResetRound();
        this.syncAimFromCommander();
        return;
      }

      if (e.code === kb.serverBrowser && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleServerBrowser();
        return;
      }

      if (e.code === 'KeyT' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleTournament();
        return;
      }

      if (e.code === kb.buyMenu && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleBuyMenu();
        return;
      }

      if (this.buyMenuOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.callbacks.onToggleBuyMenu();
        }
        return;
      }

      if (this.serverBrowserOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.callbacks.onToggleServerBrowser();
        }
        return;
      }

      if (this.tournamentOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.callbacks.onToggleTournament();
        }
        return;
      }

      // Block gameplay hotkeys & movement while AAA Menu or Creator/Ranks/Guide/Install is open
      if (this.menuOpen || this.extraModalOpen) {
        return;
      }

      if (e.code === 'BracketLeft' && !e.repeat) {
        if (this.netClient.isConnected()) {
          this.netClient.sendTacticalCmd({ cmd: 'moral_shift', delta: -15, reason: 'Debug Moral Shift (-15)' });
        } else {
          this.sim.adjustMoralStanding(-15, 'Debug Moral Shift (-15)');
        }
        return;
      }
      if (e.code === 'BracketRight' && !e.repeat) {
        if (this.netClient.isConnected()) {
          this.netClient.sendTacticalCmd({ cmd: 'moral_shift', delta: +15, reason: 'Debug Moral Shift (+15)' });
        } else {
          this.sim.adjustMoralStanding(+15, 'Debug Moral Shift (+15)');
        }
        return;
      }
      if (e.code === 'KeyP' && !e.repeat) {
        if (this.netClient.isConnected()) {
          this.netClient.sendTacticalCmd({ cmd: 'swap_faction' });
        } else {
          this.sim.swapPlayerFaction();
          this.syncAimFromCommander();
        }
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) {
        this.callbacks.onCycleMapSeed();
        this.syncAimFromCommander();
        return;
      }

      this.keys.add(e.code);

      if (!e.repeat) {
        if (e.code === kb.squad1) this.dispatchSelectSlot(1);
        else if (e.code === kb.squad2) this.dispatchSelectSlot(2);
        else if (e.code === kb.squad3) this.dispatchSelectSlot(3);
        else if (e.code === kb.squadAll || e.code === 'Backquote') this.dispatchSelectSlot(0);

        if (e.code === kb.goCode) this.goCodePressed = true;
        if (e.code === kb.regroup) this.regroupPressed = true;
        if (e.code === kb.reload) this.reloadPressed = true;
        if (e.code === kb.interact) this.interactPressed = true;
        if (e.code === kb.squadOrder) {
          const snap = this.netClient.getLatestSnapshot() ?? this.sim.getSnapshot();
          this.fHoldStartMs = performance.now();
          this.radialOpen = false;
          this.radialCursorX = 0;
          this.radialCursorY = 0;
          this.radialLockedDoorId = snap.aimedDoorId ?? null;
          this.radialLockedDoorLabel = snap.aimedDoorLabel ?? null;
          this.radialLockedPoint = snap.aimedPoint ? { ...snap.aimedPoint } : null;
        }
        if (e.code === kb.seatSwap) this.seatSwapPressed = true;

        if (this.cameraCtrl.mode === 'fps') {
          if (e.code === kb.crouchSlide) {
            const isSprinting =
              this.keys.has(kb.sprint) ||
              this.keys.has('ShiftLeft') ||
              this.keys.has('ShiftRight');
            if (!isSprinting) {
              this.crouchToggle = !this.crouchToggle;
            }
            this.crouchJustPressed = true;
          }
          if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
            this.crouchJustPressed = true;
          }
          if (e.code === kb.jumpVault) {
            e.preventDefault();
            this.jumpPressed = true;
          }
          if (e.code === kb.flashbang) {
            this.flashbangPressed = true;
          }
          if (e.code === kb.smoke) {
            this.smokePressed = true;
          }
          if (e.code === kb.c4Breach) {
            this.c4Pressed = true;
          }
        } else {
          // Top-Down planning hotkeys
          if (e.code === 'KeyH') this.callbacks.onGhostRehearsal();
          if (e.code === 'KeyC') {
            if (this.netClient.isConnected()) this.netClient.sendTacticalCmd({ cmd: 'clear_paths' });
            else this.sim.clearSelectedPaths();
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === this.settings.keybinds.squadOrder && this.fHoldStartMs !== null) {
        const wasRadial =
          this.radialOpen || performance.now() - this.fHoldStartMs >= 180;
        const commitState: RadialWheelState = {
          open: false,
          cursorX: this.radialCursorX,
          cursorY: this.radialCursorY,
          lockedDoorId: this.radialLockedDoorId,
          lockedDoorLabel: this.radialLockedDoorLabel,
          lockedPoint: this.radialLockedPoint,
        };
        this.fHoldStartMs = null;
        this.radialOpen = false;
        this.radialCursorX = 0;
        this.radialCursorY = 0;
        if (wasRadial) {
          this.callbacks.onRadialCommit?.(commitState);
        } else if (!this.isModalOpen()) {
          this.squadOrderPressed = true;
        }
      }
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.fireHeld = false;
      this.adsHeld = false;
      this.draggingLook = false;
      this.fHoldStartMs = null;
      this.radialOpen = false;
      this.radialCursorX = 0;
      this.radialCursorY = 0;
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    this.canvas.addEventListener('wheel', (e) => {
      if (this.isModalOpen()) return;
      if (this.cameraCtrl.mode === 'topdown') {
        e.preventDefault();
        this.cameraCtrl.zoomTopDown(e.deltaY);
      }
    }, { passive: false });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.isModalOpen()) return;
      this.callbacks.onUnlockAudio();

      if (this.cameraCtrl.mode === 'fps') {
        if (e.button === 1) {
          e.preventDefault();
          this.dispatchCycleSquadmate();
          return;
        }
        if (!this.pointerLocked) {
          this.requestPointerLock();
          if (e.button === 2) {
            this.draggingLook = true;
            this.adsHeld = true;
          }
          return;
        }
        if (e.button === 0) {
          this.fireHeld = true;
          this.fireJustPressed = true;
        } else if (e.button === 2) {
          this.adsHeld = true;
        }
        return;
      }

      // In Hot Pursuit Gunner seat (even if mode is topdown), RMB zooms/ADS instead of floor waypoint
      const chaseSnap = this.sim.getSnapshot().chase;
      if (chaseSnap.active && chaseSnap.seat === 'gunner' && e.button === 2) {
        this.adsHeld = true;
        return;
      }

      // Top-Down mouse commands
      this.adsHeld = false;
      this.updatePointerNDC(e);
      if (e.button === 0) {
        this.handleTopDownLeftClick();
      } else if (e.button === 2) {
        this.handleTopDownRightClick(e.shiftKey);
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fireHeld = false;
      if (e.button === 2) {
        this.draggingLook = false;
        this.adsHeld = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isModalOpen()) return;

      // While Hold-[F] Radial Wheel is open, route raw pointer movement into 2D radial cursor without releasing lock!
      if (this.radialOpen) {
        this.radialCursorX += e.movementX * 0.85;
        this.radialCursorY += e.movementY * 0.85;
        const dist = Math.hypot(this.radialCursorX, this.radialCursorY);
        const maxR = 126;
        if (dist > maxR) {
          this.radialCursorX = (this.radialCursorX / dist) * maxR;
          this.radialCursorY = (this.radialCursorY / dist) * maxR;
        }
        return;
      }

      if (this.cameraCtrl.mode === 'fps') {
        if (this.pointerLocked || this.draggingLook) {
          let sens = 0.0022 * this.settings.mouseSensitivity;
          if (this.adsHeld) {
            const cmd = this.sim.getCommander();
            sens *=
              cmd?.weaponId === 'sniper'
                ? this.settings.adsSensitivity * 0.52
                : this.settings.adsSensitivity;
          }
          const ySign = this.settings.invertY ? 1 : -1;
          this.yaw -= e.movementX * sens;
          this.pitch += e.movementY * sens * ySign;
          this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch));
        }
        this.hoveredDoorId = null;
        return;
      }

      // Top-Down hover detection for orange doors (reveals left/right Stack-Up Anchor markers)
      this.updatePointerNDC(e);
      this.raycaster.setFromCamera(this.pointerNdc, this.cameraCtrl.camera);
      const doorHits = this.raycaster.intersectObjects(this.getWorldVisuals().doorHitMeshes, false);
      this.hoveredDoorId =
        doorHits.length > 0 ? (doorHits[0].object.userData.doorId as string) : null;
    });
  }

  private updatePointerNDC(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private dispatchSelect(mode: 'all' | 'mate1' | 'mate2' | 'unit', unitId?: string): void {
    if (this.netClient.isConnected()) {
      this.netClient.sendTacticalCmd({ cmd: 'select', mode, unitId });
    } else {
      this.sim.selectUnits(mode, unitId);
    }
  }

  private dispatchSelectSlot(slot: number): void {
    if (!this.netClient.isConnected()) {
      this.sim.selectSquadmateBySlot(slot);
      return;
    }
    if (slot === 0) {
      this.netClient.sendTacticalCmd({ cmd: 'select', mode: 'all' });
      return;
    }
    const snap = this.netClient.getLatestSnapshot() ?? this.sim.getSnapshot();
    const cmdId = this.netClient.state.assignedUnitId ?? snap.commanderId;
    const sq = snap.squads.find((s) => s.memberIds.includes(cmdId)) ?? snap.squads[0];
    const mates = sq ? sq.memberIds.filter((id) => id !== cmdId) : [];
    const targetId = mates[slot - 1];
    if (targetId) {
      this.netClient.sendTacticalCmd({ cmd: 'select', mode: 'unit', unitId: targetId });
    }
  }

  private dispatchCycleSquadmate(): void {
    if (!this.netClient.isConnected()) {
      this.sim.cycleSelectedSquadmate();
      return;
    }
    const snap = this.netClient.getLatestSnapshot() ?? this.sim.getSnapshot();
    const cmdId = this.netClient.state.assignedUnitId ?? snap.commanderId;
    const sq = snap.squads.find((s) => s.memberIds.includes(cmdId)) ?? snap.squads[0];
    const aliveMates = sq
      ? sq.memberIds
          .filter((id) => id !== cmdId)
          .filter((id) => snap.units.find((u) => u.id === id)?.alive)
      : [];
    if (aliveMates.length === 0) return;
    if (snap.selectedUnitId === 'all' || snap.selectedUnitIds.length > 1) {
      this.netClient.sendTacticalCmd({ cmd: 'select', mode: 'unit', unitId: aliveMates[0] });
      return;
    }
    const curIdx = aliveMates.indexOf(snap.selectedUnitIds[0] ?? '');
    if (curIdx >= 0 && curIdx < aliveMates.length - 1) {
      this.netClient.sendTacticalCmd({ cmd: 'select', mode: 'unit', unitId: aliveMates[curIdx + 1] });
    } else {
      this.netClient.sendTacticalCmd({ cmd: 'select', mode: 'all' });
    }
  }

  private handleTopDownLeftClick(): void {
    this.raycaster.setFromCamera(this.pointerNdc, this.cameraCtrl.camera);
    const hits = this.raycaster.intersectObjects(this.unitRenderer.unitHitMeshes, false);
    if (hits.length > 0) {
      const uid = hits[0].object.userData.unitId as string;
      this.dispatchSelect('unit', uid);
    }
  }

  private handleTopDownRightClick(shiftKey: boolean): void {
    this.raycaster.setFromCamera(this.pointerNdc, this.cameraCtrl.camera);

    // Priority 1: Orange Door -> Stack-Up Anchor order!
    const wv = this.getWorldVisuals();
    const doorHits = this.raycaster.intersectObjects(wv.doorHitMeshes, false);
    if (doorHits.length > 0) {
      const doorId = doorHits[0].object.userData.doorId as string;
      if (this.netClient.isConnected()) {
        this.netClient.sendTacticalCmd({ cmd: 'stack_door', doorId, chainShift: shiftKey });
      } else {
        this.sim.issueDoorStackOrder(doorId, shiftKey);
      }
      return;
    }

    // Priority 2: Ground floor -> Move Waypoint!
    const groundHits = this.raycaster.intersectObject(wv.groundPlane, false);
    if (groundHits.length > 0) {
      const pt = groundHits[0].point;
      if (this.netClient.isConnected()) {
        this.netClient.sendTacticalCmd({
          cmd: 'move_waypoint',
          pos: { x: pt.x, z: pt.z },
          chainShift: shiftKey,
        });
      } else {
        this.sim.issueMoveWaypoint({ x: pt.x, z: pt.z }, shiftKey, false);
      }
    }
  }

  /**
   * Pans Top-Down camera smoothly using WASD or Arrow keys.
   */
  public updateTopDownCamera(dt: number): void {
    if (this.cameraCtrl.mode !== 'topdown' || this.isModalOpen()) return;
    const kb = this.settings.keybinds;
    let dx = 0;
    let dz = 0;
    if (this.keys.has(kb.moveLeft) || this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has(kb.moveRight) || this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has(kb.moveForward) || this.keys.has('ArrowUp')) dz -= 1;
    if (this.keys.has(kb.moveBack) || this.keys.has('ArrowDown')) dz += 1;
    if (dx !== 0 || dz !== 0) {
      this.cameraCtrl.panTopDown(dx, dz, dt);
    }
  }

  /**
   * Samples & consumes one-shot triggers into a clean deterministic `InputIntent` for `sim.step()`.
   */
  public consumeIntent(): InputIntent {
    const kb = this.settings.keybinds;
    const forward =
      (this.keys.has(kb.moveForward) ? 1 : 0) - (this.keys.has(kb.moveBack) ? 1 : 0);
    const right =
      (this.keys.has(kb.moveRight) ? 1 : 0) - (this.keys.has(kb.moveLeft) ? 1 : 0);
    const crouchHeld =
      this.keys.has('ControlLeft') || this.keys.has('ControlRight');

    const blocked = this.isModalOpen();
    const inFps = this.cameraCtrl.mode === 'fps';
    const inChase = this.sim.getSnapshot().chase.active;
    const inGunner = inChase && this.sim.getSnapshot().chase.seat === 'gunner';
    if (!inFps && !inGunner) {
      this.adsHeld = false;
    }
    const leanLeft = inFps && !blocked && this.keys.has(kb.leanLeft);
    const leanRight =
      inFps &&
      !blocked &&
      (this.keys.has('KeyN') || (!inChase && this.keys.has(kb.leanRight)));
    const leanInput: -1 | 0 | 1 =
      leanLeft && !leanRight ? -1 : leanRight && !leanLeft ? 1 : 0;

    const intent: InputIntent = {
      moveForward: blocked ? 0 : forward,
      moveRight: blocked ? 0 : right,
      yaw: this.yaw,
      pitch: this.pitch,
      sprint:
        this.keys.has(kb.sprint) ||
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight'),
      crouch: crouchHeld || this.crouchToggle,
      crouchJustPressed: !blocked && this.crouchJustPressed,
      jumpPressed: !blocked && this.jumpPressed,
      handbrake: this.keys.has(kb.jumpVault) || this.keys.has('Space'),
      fireHeld: !blocked && this.fireHeld,
      fireJustPressed: !blocked && this.fireJustPressed,
      reloadPressed: !blocked && this.reloadPressed,
      interactPressed: !blocked && this.interactPressed,
      squadOrderPressed: !blocked && this.squadOrderPressed,
      goCodePressed: !blocked && this.goCodePressed,
      regroupPressed: !blocked && this.regroupPressed,
      seatSwapPressed: !blocked && this.seatSwapPressed,
      flashbangPressed: !blocked && this.flashbangPressed,
      smokePressed: !blocked && this.smokePressed,
      c4Pressed: !blocked && this.c4Pressed,
      adsHeld: !blocked && (inFps || inGunner) && this.adsHeld,
      leanInput,
      aimDoorId: this.hoveredDoorId,
    };

    // Reset one-shot edge flags
    this.fireJustPressed = false;
    this.reloadPressed = false;
    this.interactPressed = false;
    this.squadOrderPressed = false;
    this.goCodePressed = false;
    this.regroupPressed = false;
    this.seatSwapPressed = false;
    this.flashbangPressed = false;
    this.smokePressed = false;
    this.c4Pressed = false;
    this.crouchJustPressed = false;
    this.jumpPressed = false;

    return intent;
  }
}
