import * as THREE from 'three';
import type { NetClient } from '../net/netClient';
import type { CameraController } from '../render/cameraController';
import type { UnitRenderer } from '../render/unitRenderer';
import type { WorldVisuals } from '../render/worldBuilder';
import type { TacticalSimulation } from '../sim/gameLoop';
import type { InputIntent } from '../sim/types';

export interface InputCallbacks {
  onToggleMode: () => void;
  onResetRound: () => void;
  onToggleTournament: () => void;
  onToggleServerBrowser: () => void;
  onToggleBuyMenu: () => void;
  onCycleMapSeed: () => void;
  onGhostRehearsal: () => void;
  onUnlockAudio: () => void;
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
  private draggingLook = false;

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

      if (e.code === 'Tab') {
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

      if (e.code === 'KeyB' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleServerBrowser();
        return;
      }

      if (e.code === 'KeyT' && !e.repeat) {
        e.preventDefault();
        this.callbacks.onToggleTournament();
        return;
      }

      if (e.code === 'KeyU' && !e.repeat) {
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
        if (e.code === 'KeyG') this.goCodePressed = true;
        if (e.code === 'KeyQ') this.regroupPressed = true;
        if (e.code === 'KeyR') this.reloadPressed = true;
        if (e.code === 'KeyE') this.interactPressed = true;
        if (e.code === 'KeyF') this.squadOrderPressed = true;
        if (e.code === 'KeyV') this.seatSwapPressed = true;

        if (this.cameraCtrl.mode === 'fps') {
          if (e.code === 'KeyC') {
            const isSprinting =
              this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
            if (!isSprinting) {
              this.crouchToggle = !this.crouchToggle;
            }
            this.crouchJustPressed = true;
          }
          if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
            this.crouchJustPressed = true;
          }
          if (e.code === 'Space') {
            e.preventDefault();
            this.jumpPressed = true;
          }
          if (e.code === 'KeyX') {
            this.flashbangPressed = true;
          }
          if (e.code === 'KeyH') {
            this.smokePressed = true;
          }
        } else {
          // Top-Down planning hotkeys
          if (e.code === 'Digit1') this.dispatchSelect('all');
          if (e.code === 'Digit2') this.dispatchSelect('mate1');
          if (e.code === 'Digit3') this.dispatchSelect('mate2');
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
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.fireHeld = false;
      this.draggingLook = false;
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
        if (!this.pointerLocked) {
          this.requestPointerLock();
          // Also allow firing immediately or dragging look if pointer lock isn't active yet
          if (e.button === 2) {
            this.draggingLook = true;
          }
          return;
        }
        if (e.button === 0) {
          this.fireHeld = true;
          this.fireJustPressed = true;
        }
        return;
      }

      // Top-Down mouse commands
      this.updatePointerNDC(e);
      if (e.button === 0) {
        this.handleTopDownLeftClick();
      } else if (e.button === 2) {
        this.handleTopDownRightClick(e.shiftKey);
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fireHeld = false;
      if (e.button === 2) this.draggingLook = false;
    });

    window.addEventListener('mousemove', (e) => {
      if (this.isModalOpen()) return;

      if (this.cameraCtrl.mode === 'fps') {
        if (this.pointerLocked || this.draggingLook) {
          const sens = 0.0022;
          this.yaw -= e.movementX * sens;
          this.pitch -= e.movementY * sens;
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
    let dx = 0;
    let dz = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dz += 1;
    if (dx !== 0 || dz !== 0) {
      this.cameraCtrl.panTopDown(dx, dz, dt);
    }
  }

  /**
   * Samples & consumes one-shot triggers into a clean deterministic `InputIntent` for `sim.step()`.
   */
  public consumeIntent(): InputIntent {
    const forward =
      (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const right =
      (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const crouchHeld =
      this.keys.has('ControlLeft') || this.keys.has('ControlRight');

    const blocked = this.isModalOpen();
    const inFps = this.cameraCtrl.mode === 'fps';
    const inChase = this.sim.getSnapshot().chase.active;
    const leanLeft = inFps && !blocked && this.keys.has('KeyZ');
    const leanRight =
      inFps && !blocked && (this.keys.has('KeyN') || (!inChase && this.keys.has('KeyV')));
    const leanInput: -1 | 0 | 1 =
      leanLeft && !leanRight ? -1 : leanRight && !leanLeft ? 1 : 0;

    const intent: InputIntent = {
      moveForward: blocked ? 0 : forward,
      moveRight: blocked ? 0 : right,
      yaw: this.yaw,
      pitch: this.pitch,
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      crouch: crouchHeld || this.crouchToggle,
      crouchJustPressed: !blocked && this.crouchJustPressed,
      jumpPressed: !blocked && this.jumpPressed,
      handbrake: this.keys.has('Space'),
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
    this.crouchJustPressed = false;
    this.jumpPressed = false;

    return intent;
  }
}
