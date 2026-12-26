import './style.css';
import './ui/aaaTheme.css';
import * as THREE from 'three';
import { InputManager } from './input/inputManager';
import {
  loadSettings,
  saveSettings,
  subscribeSettings,
  type GameSettings,
} from './input/keybinds';
import { NetClient } from './net/netClient';
import type { ChatChannel, ChatMessage } from './net/protocol';
import { VoiceChatManager } from './net/voiceChat';
import { TacticalAudio } from './render/audio';
import { CameraController } from './render/cameraController';
import { EffectsRenderer } from './render/effects';
import { setupGraphics, type GraphicsQuality } from './render/lighting';
import { UnitRenderer } from './render/unitRenderer';
import { buildGreyboxWorld } from './render/worldBuilder';
import { DEFAULT_LOADOUT, type DualFactionLoadout } from './sim/customization';
import { FIXED_DT, TacticalSimulation } from './sim/gameLoop';
import { MAP_CATALOG } from './sim/modularMap';
import { getScenario } from './sim/scenarios';
import type { ScenarioId } from './sim/types';
import { AAAMenu } from './ui/aaaMenu';
import { PlayerCreatorPanel } from './ui/creatorPanel';
import { TacticalHUD } from './ui/hud';
import { SettingsPanel } from './ui/settingsPanel';
import { TutorialGuidePanel } from './ui/tutorialPanel';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function bootstrap(): void {
  const canvas = document.getElementById('viewport') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root') as HTMLElement;

  // 1. Headless deterministic simulation (zero Three.js dependency)
  const sim = new TacticalSimulation('heist_extract');
  sim.onGetawayTriggered((payload) => {
    console.info('[OnGetawayTriggered]', JSON.stringify(payload));
  });

  // 2. Thin Three.js presentation layer
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f172a);

  const cameraCtrl = new CameraController(window.innerWidth / window.innerHeight);
  scene.add(cameraCtrl.camera);

  let gameSettings: GameSettings = loadSettings();
  const graphics = setupGraphics(
    renderer,
    scene,
    cameraCtrl.camera,
    gameSettings.graphicsQuality
  );
  const setGraphicsQuality = (q: GraphicsQuality): void => {
    graphics.setQuality(q);
    gameSettings = saveSettings({ ...gameSettings, graphicsQuality: q });
  };

  const worldVisualsInit = buildGreyboxWorld(scene, sim.map);
  let worldVisuals = worldVisualsInit;
  const unitRenderer = new UnitRenderer(scene);
  let activeLoadout: DualFactionLoadout = DEFAULT_LOADOUT;
  unitRenderer.setPlayerLoadout(activeLoadout);
  const syncActiveWeaponCamo = (faction: string = sim.getSnapshot().playerFaction): void => {
    const key = faction === 'order' ? 'order' : 'outlaw';
    const camo = activeLoadout[key]?.weaponCamo ?? 'matte';
    cameraCtrl.setWeaponCamo(camo);
  };
  syncActiveWeaponCamo();
  const effects = new EffectsRenderer(scene);
  const audio = new TacticalAudio();
  const netClient = new NetClient();
  const voiceChat = new VoiceChatManager(netClient);
  const localChatMessages: ChatMessage[] = [];

  const seedPresets = MAP_CATALOG.map((m) => m.seed);
  let seedIdx = Math.max(0, seedPresets.indexOf(sim.map.seed));
  let ghostRehearsalTimer = 0;
  const GHOST_REHEARSAL_DURATION = 2.5;

  const triggerGhostRehearsal = (): void => {
    ghostRehearsalTimer = GHOST_REHEARSAL_DURATION;
  };

  const triggerDoubleOrNothing = (): void => {
    worldVisuals.dispose();
    sim.startDoubleOrNothing();
    const idx = seedPresets.indexOf(sim.map.seed);
    if (idx >= 0) seedIdx = idx;
    worldVisuals = buildGreyboxWorld(scene, sim.map);
    input.syncAimFromCommander();
  };

  const rebuildMapWithSeed = (seed: number, sendToServer = true): void => {
    const idx = seedPresets.indexOf(seed);
    if (idx >= 0) seedIdx = idx;
    worldVisuals.dispose();
    sim.loadMapSeed(seed);
    worldVisuals = buildGreyboxWorld(scene, sim.map);
    if (sendToServer && netClient.isConnected()) {
      netClient.sendTacticalCmd({ cmd: 'map_seed', seed });
    }
    input.syncAimFromCommander();
  };

  const cycleMapSeed = (): void => {
    seedIdx = (seedIdx + 1) % seedPresets.length;
    rebuildMapWithSeed(seedPresets[seedIdx], true);
  };

  netClient.setCallbacks({
    onMapSeedSync: (seed) => {
      if (sim.map.seed !== seed) {
        rebuildMapWithSeed(seed, false);
      }
    },
    onSnapshotAudio: (snap) => {
      audio.playEvents(snap.recentAudio);
    },
    onStateChanged: () => {
      hud?.forceBrowserRefresh();
      hud?.forceRanksRefresh();
      creatorPanel?.setSignedInStatus(
        !netClient.state.isGuest && Boolean(netClient.state.accountProfile)
      );
    },
  });

  // Start in Top-Down Planning Mode so the full blueprint & squads read immediately
  cameraCtrl.setMode('topdown', sim.getSnapshot());

  // 3. Input & HUD
  let hud: TacticalHUD;
  let creatorPanel: PlayerCreatorPanel;
  let tutorialPanel: TutorialGuidePanel;
  let settingsPanel: SettingsPanel;
  let aaaMenu: AAAMenu;
  let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  let pwaInstalled =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(display-mode: standalone)').matches);

  const toggleMode = (): void => {
    const snap = netClient.isConnected()
      ? (netClient.getLatestSnapshot() ?? sim.getSnapshot())
      : sim.getSnapshot();
    // Always stay in FPS during active Highway Chase / Getaway transition (use [C] for Cockpit <-> Chase Cam!)
    if (snap.chase.active || (snap.getawayTransitionTimer ?? 0) > 0) {
      if (cameraCtrl.mode !== 'fps') {
        cameraCtrl.setMode('fps', snap);
        input.syncAimFromCommander();
      }
      return;
    }
    const nextMode = cameraCtrl.mode === 'topdown' ? 'fps' : 'topdown';
    cameraCtrl.setMode(nextMode, sim.getSnapshot());
    if (nextMode === 'topdown') {
      input.releasePointerLock();
    } else {
      input.syncAimFromCommander();
    }
  };

  const resetRound = (): void => {
    if (netClient.isConnected()) {
      netClient.sendTacticalCmd({ cmd: 'reset' });
    } else {
      sim.resetRound();
      input.syncAimFromCommander();
    }
  };

  const launchScenario = (id: ScenarioId): void => {
    if (netClient.isConnected()) {
      netClient.sendTacticalCmd({ cmd: 'launch_scenario', scenarioId: id });
    } else {
      sim.tournament.selectScenarioImmediate(id);
      const sc = getScenario(id);
      sim.resetRound(id, sc.attackerFactionDefault);
      input.syncAimFromCommander();
    }
  };

  const syncInputModalFlags = (): void => {
    input.menuOpen = Boolean(aaaMenu?.isOpen());
    input.extraModalOpen = Boolean(
      creatorPanel?.isVisible() ||
        tutorialPanel?.isVisible() ||
        settingsPanel?.isOpen() ||
        hud?.isRanksVisible() ||
        hud?.isInstallVisible()
    );
  };

  const toggleSettings = (): void => {
    const next = !settingsPanel.isOpen();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
      creatorPanel?.setVisible(false);
      tutorialPanel?.setVisible(false);
      hud.setInstallVisible(false);
      hud.setRanksVisible(false);
      hud.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      hud.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
    }
    settingsPanel.setOpen(next);
    syncInputModalFlags();
  };

  const applyGameSettings = (next: GameSettings): void => {
    gameSettings = next;
    graphics.setQuality(next.graphicsQuality);
    graphics.applyOptions({
      resolutionScale: next.resolutionScale,
      shadowQuality: next.shadowQuality,
      bloomEnabled: next.bloomEnabled,
      volumetricsEnabled: next.volumetricsEnabled,
      antiAliasing: next.antiAliasing,
      brightness: next.brightness,
    });
    cameraCtrl.setBaseFov(next.fov);
    audio.setMasterVolume(next.masterVolume);
    voiceChat.setMasterVolume(next.masterVolume);
    input.applySettings(next);
    hud?.applySettings(next);
    settingsPanel?.sync(next);
  };

  const toggleTournament = (): void => {
    const next = !hud.isTournamentVisible();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
    }
    hud.setTournamentVisible(next);
    input.tournamentOpen = next;
    if (next) {
      creatorPanel?.setVisible(false);
      tutorialPanel?.setVisible(false);
      settingsPanel?.setOpen(false);
      hud.setInstallVisible(false);
      hud.setRanksVisible(false);
      hud.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      hud.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
    }
    syncInputModalFlags();
  };

  const toggleServerBrowser = (): void => {
    const next = !hud.isServerBrowserVisible();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
    }
    hud.setServerBrowserVisible(next);
    input.serverBrowserOpen = next;
    if (next) {
      creatorPanel?.setVisible(false);
      tutorialPanel?.setVisible(false);
      settingsPanel?.setOpen(false);
      hud.setInstallVisible(false);
      hud.setRanksVisible(false);
      hud.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
      void netClient.refreshServerList();
    }
    syncInputModalFlags();
  };

  const toggleBuyMenu = (): void => {
    const next = !hud.isBuyMenuVisible();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
    }
    hud.setBuyMenuVisible(next);
    input.buyMenuOpen = next;
    if (next) {
      creatorPanel?.setVisible(false);
      tutorialPanel?.setVisible(false);
      settingsPanel?.setOpen(false);
      hud.setInstallVisible(false);
      hud.setRanksVisible(false);
      hud.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      input.releasePointerLock();
    }
    syncInputModalFlags();
  };

  const toggleCreator = (): void => {
    const next = !creatorPanel.isVisible();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
    }
    creatorPanel.setVisible(next);
    if (next) {
      tutorialPanel?.setVisible(false);
      hud.setInstallVisible(false);
      hud.setRanksVisible(false);
      hud.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      hud.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
    }
    syncInputModalFlags();
  };

  const toggleRanks = (): void => {
    const next = !hud.isRanksVisible();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
    }
    hud.setRanksVisible(next);
    if (next) {
      creatorPanel?.setVisible(false);
      tutorialPanel?.setVisible(false);
      settingsPanel?.setOpen(false);
      hud.setInstallVisible(false);
      hud.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      hud.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
      void netClient.fetchConfig();
      void netClient.fetchLeaderboard();
    }
    syncInputModalFlags();
  };

  const toggleGuide = (): void => {
    const next = !tutorialPanel.isVisible();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
    }
    tutorialPanel.setVisible(next);
    if (next) {
      creatorPanel?.setVisible(false);
      hud.setInstallVisible(false);
      hud.setRanksVisible(false);
      hud.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      hud.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
    }
    syncInputModalFlags();
  };

  const setMenuOpen = (open: boolean): void => {
    aaaMenu?.setOpen(open);
    hud?.setMenuOpen(open);
    if (open) {
      creatorPanel?.setVisible(false);
      tutorialPanel?.setVisible(false);
      settingsPanel?.setOpen(false);
      hud?.setInstallVisible(false);
      hud?.setRanksVisible(false);
      hud?.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud?.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      hud?.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
    }
    syncInputModalFlags();
  };

  const toggleInstall = (): void => {
    const next = !hud.isInstallVisible();
    if (next) {
      aaaMenu?.setOpen(false);
      hud.setMenuOpen(false);
    }
    hud.setInstallVisible(next);
    if (next) {
      creatorPanel?.setVisible(false);
      tutorialPanel?.setVisible(false);
      hud.setRanksVisible(false);
      hud.setTournamentVisible(false);
      input.tournamentOpen = false;
      hud.setServerBrowserVisible(false);
      input.serverBrowserOpen = false;
      hud.setBuyMenuVisible(false);
      input.buyMenuOpen = false;
      input.releasePointerLock();
    }
    syncInputModalFlags();
  };

  const triggerPwaInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredInstallPrompt) return 'unavailable';
    const promptEvt = deferredInstallPrompt;
    deferredInstallPrompt = null;
    try {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (choice.outcome === 'accepted') {
        pwaInstalled = true;
      }
      hud.setInstallState({ canPrompt: false, installed: pwaInstalled });
      return choice.outcome;
    } catch {
      hud.setInstallState({ canPrompt: false, installed: pwaInstalled });
      return 'unavailable';
    }
  };

  const input = new InputManager(canvas, sim, netClient, cameraCtrl, () => worldVisuals, unitRenderer, {
    onToggleMode: toggleMode,
    onResetRound: resetRound,
    onToggleTournament: toggleTournament,
    onToggleServerBrowser: toggleServerBrowser,
    onToggleBuyMenu: toggleBuyMenu,
    onCycleMapSeed: cycleMapSeed,
    onGhostRehearsal: triggerGhostRehearsal,
    onUnlockAudio: () => audio.unlock(),
    onRadialCommit: (radialState) => {
      const snap = netClient.isConnected()
        ? (netClient.getLatestSnapshot() ?? sim.getSnapshot())
        : sim.getSnapshot();
      const target = hud.resolveRadialTarget(
        snap,
        radialState.cursorX,
        radialState.cursorY
      );
      if (target === 'cancel') return;
      if (netClient.isConnected()) {
        netClient.sendCaptainOrder(
          target,
          radialState.lockedDoorId,
          radialState.lockedPoint
        );
      } else {
        sim.issueOrderToUnit(
          snap.commanderId,
          target,
          radialState.lockedDoorId,
          radialState.lockedPoint
        );
      }
    },
  });

  hud = new TacticalHUD(hudRoot, sim, {
    onToggleMode: toggleMode,
    onResetRound: resetRound,
    onLaunchScenario: launchScenario,
    onToggleTournament: toggleTournament,
    onCycleMapSeed: cycleMapSeed,
    onSetMapSeed: (s) => rebuildMapWithSeed(s, true),
    onToggleServerBrowser: toggleServerBrowser,
    onRefreshServers: () => void netClient.refreshServerList(),
    onJoinServer: (roomId, playerName) => netClient.joinServer(roomId, playerName),
    onHostServer: (cfg) => netClient.hostServer(cfg),
    onDisconnectServer: () => netClient.disconnect(),
    onSetHostAddress: (addr) => netClient.setHostAddress(addr),
    onSpectatorPower: (power) => {
      if (netClient.isConnected()) {
        netClient.sendTacticalCmd({ cmd: 'spectator_power', power });
      } else {
        sim.applySpectatorPower(power);
      }
    },
    onGhostRehearsal: triggerGhostRehearsal,
    onDoubleOrNothing: triggerDoubleOrNothing,
    onToggleBuyMenu: toggleBuyMenu,
    onToggleCreator: toggleCreator,
    onToggleRanks: toggleRanks,
    onToggleGuide: toggleGuide,
    onToggleInstall: toggleInstall,
    onOpenMenu: () => setMenuOpen(true),
    onOpenSettings: toggleSettings,
    onOpenKeybinds: () => {
      if (!settingsPanel.isOpen()) {
        toggleSettings();
      }
      settingsPanel.openTab('controls');
    },
    onTriggerPwaInstall: triggerPwaInstall,
    onSignInGoogle: (tokenOrName) => void netClient.signInWithGoogle(tokenOrName),
    onPlayAsGuest: () => netClient.playAsGuest(),
    onRefreshLeaderboard: () => void netClient.fetchLeaderboard(),
    onGetInviteLink: (roomId) => netClient.getInviteLink(roomId),
    onBuyWeapon: (id) => {
      audio.unlock();
      audio.playPurchaseConfirm();
      if (netClient.isConnected()) {
        netClient.sendTacticalCmd({
          cmd: 'buy_weapon',
          weaponId: id,
        } as unknown as Parameters<typeof netClient.sendTacticalCmd>[0]);
      } else {
        sim.buyOrEquipWeapon(id);
      }
    },
    onBuyGear: (kind) => {
      audio.unlock();
      audio.playPurchaseConfirm();
      if (netClient.isConnected()) {
        netClient.sendTacticalCmd({
          cmd: 'buy_gear',
          kind,
        } as unknown as Parameters<typeof netClient.sendTacticalCmd>[0]);
      } else {
        sim.buyGear(kind);
      }
    },
    onToggleAttachment: (kind) => {
      audio.unlock();
      audio.playPurchaseConfirm();
      if (netClient.isConnected()) {
        netClient.sendToggleAttachment(kind);
      } else {
        sim.toggleAttachment(kind);
      }
    },
    onToggleRecon: () => {
      sim.toggleReconMode();
    },
    onSelectUnits: (mode, unitId) => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'select', mode, unitId });
      else sim.selectUnits(mode, unitId);
    },
    onGoCode: () => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'go_code' });
      else sim.triggerGoCode();
    },
    onRegroup: () => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'regroup' });
      else sim.issueRegroupOrder();
    },
    onClearPaths: () => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'clear_paths' });
      else sim.clearSelectedPaths();
    },
    onSwapFaction: () => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'swap_faction' });
      else {
        sim.swapPlayerFaction();
        input.syncAimFromCommander();
      }
    },
    onAdjustMoral: (delta, reason) => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'moral_shift', delta, reason });
      else sim.adjustMoralStanding(delta, reason);
    },
    onTournamentVote: (scenarioId) => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'vote', scenarioId });
      else sim.tournament.castHumanVote(scenarioId);
    },
    onCompleteRound: () => {
      if (netClient.isConnected()) netClient.sendTacticalCmd({ cmd: 'complete_round' });
      else sim.tournament.completeRound();
    },
    onReadyUp: (ready) => {
      if (netClient.isConnected()) {
        netClient.sendReadyUp(ready);
      } else {
        sim.setPlayerReady(sim.getSnapshot().commanderId, ready);
      }
    },
    onSwitchTeam: (faction) => {
      if (netClient.isConnected()) {
        netClient.sendSwitchTeam(faction);
      } else if (sim.getSnapshot().playerFaction !== faction) {
        sim.swapPlayerFaction();
        input.syncAimFromCommander();
      }
    },
    onCaptainOrderResponse: (response) => {
      if (netClient.isConnected()) {
        netClient.sendOrderResponse(response);
      } else {
        sim.respondToCaptainOrder(sim.getSnapshot().commanderId, response);
      }
    },
    onToggleMic: () => {
      const st = voiceChat.getLocalState();
      if (!st.micEnabled && !st.listenOnly) {
        void voiceChat.enableMic();
      } else {
        voiceChat.toggleMute();
      }
    },
    onToggleVoiceChannel: () => {
      voiceChat.toggleChannel();
    },
    onSendChat: (channel: ChatChannel, text: string) => {
      if (netClient.isConnected()) {
        netClient.sendChat(channel, text);
      } else {
        const snap = sim.getSnapshot();
        const cmd = snap.units.find((u) => u.id === snap.commanderId);
        localChatMessages.push({
          id: `local_${Date.now()}_${localChatMessages.length}`,
          senderClientId: 'local',
          senderUnitId: snap.commanderId,
          senderCallsign: cmd?.callsign ?? 'YOU',
          faction: snap.playerFaction,
          channel,
          text,
          ts: Date.now(),
        });
        if (localChatMessages.length > 50) localChatMessages.shift();
      }
    },
    onPointerLockRequest: () => input.requestPointerLock(),
  });

  creatorPanel = new PlayerCreatorPanel(
    document.body,
    activeLoadout,
    (nextLoadout) => {
      activeLoadout = nextLoadout;
      unitRenderer.setPlayerLoadout(nextLoadout);
      syncActiveWeaponCamo();
    },
    () => {
      creatorPanel.setVisible(false);
      syncInputModalFlags();
    }
  );

  tutorialPanel = new TutorialGuidePanel(document.body, () => {
    tutorialPanel.setVisible(false);
    syncInputModalFlags();
  });

  settingsPanel = new SettingsPanel(document.body, {
    onClose: () => {
      syncInputModalFlags();
    },
    onSettingsChanged: (next) => {
      applyGameSettings(next);
    },
  });
  subscribeSettings((next) => applyGameSettings(next));
  applyGameSettings(gameSettings);

  aaaMenu = new AAAMenu(document.body, {
    onDeploy: () => {
      setMenuOpen(false);
    },
    onQuickMatch: () => {
      const snap = sim.getSnapshot();
      const callsign = netClient.state.accountProfile?.name ?? 'OPERATIVE';
      void netClient
        .quickMatch({
          preferredScenario: snap.scenario.id,
          callsign,
          faction: snap.playerFaction,
        })
        .then((res) => {
          if (res) {
            setMenuOpen(false);
          } else {
            setMenuOpen(false);
            if (!hud.isServerBrowserVisible()) toggleServerBrowser();
          }
        });
    },
    onOpenServers: () => {
      setMenuOpen(false);
      if (!hud.isServerBrowserVisible()) toggleServerBrowser();
    },
    onOpenCreator: () => {
      setMenuOpen(false);
      if (!creatorPanel.isVisible()) toggleCreator();
    },
    onOpenLeaderboard: () => {
      setMenuOpen(false);
      if (!hud.isRanksVisible()) toggleRanks();
    },
    onOpenGuide: () => {
      setMenuOpen(false);
      if (!tutorialPanel.isVisible()) toggleGuide();
    },
    onOpenSettings: () => {
      setMenuOpen(false);
      if (!settingsPanel.isOpen()) toggleSettings();
    },
    onSelectMap: (seed) => {
      rebuildMapWithSeed(seed, true);
    },
    onSelectFaction: (faction) => {
      if (sim.getSnapshot().playerFaction !== faction) {
        if (netClient.isConnected()) {
          netClient.sendTacticalCmd({ cmd: 'swap_faction' });
        } else {
          sim.swapPlayerFaction();
        }
      }
    },
    onInstallPWA: () => {
      if (deferredInstallPrompt) {
        void triggerPwaInstall();
      } else {
        toggleInstall();
      }
    },
    canInstallPWA: () => Boolean(deferredInstallPrompt),
    isAppInstalled: () => pwaInstalled,
    onSetGraphicsQuality: setGraphicsQuality,
    getGraphicsQuality: () => graphics.getQuality(),
    onSelectScenario: launchScenario,
  });
  hud.setMenuOpen(aaaMenu.isOpen());
  syncInputModalFlags();

  // Capture PWA beforeinstallprompt & appinstalled lifecycle events
  hud.setInstallState({ canPrompt: Boolean(deferredInstallPrompt), installed: pwaInstalled });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    hud.setInstallState({ canPrompt: true, installed: false });
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    pwaInstalled = true;
    hud.setInstallState({ canPrompt: false, installed: true });
  });

  // Restore saved Google session (if any) & auto-join `?room=<roomId>` invite links on page load
  void netClient
    .fetchConfig()
    .then(() => netClient.restoreSavedSession())
    .then(() => {
      const inviteRoomId = netClient.getRoomIdFromUrl();
      if (inviteRoomId && !netClient.isConnected()) {
        const callsign = netClient.state.accountProfile?.name ?? 'OPERATIVE';
        netClient.joinServer(inviteRoomId, callsign);
      }
    });

  window.addEventListener('keydown', (e) => {
    if (settingsPanel?.isListeningForKey()) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) {
      return;
    }
    const kb = gameSettings.keybinds;
    if ((e.code === kb.ping || e.code === 'KeyJ') && !e.repeat && !aaaMenu.isOpen()) {
      e.preventDefault();
      if (netClient.isConnected()) {
        netClient.sendPing();
      } else {
        sim.dropTacticalPing(sim.getSnapshot().commanderId);
      }
      return;
    }
    if (e.code === kb.reconToggle && !e.repeat && !aaaMenu.isOpen()) {
      const snap = sim.getSnapshot();
      const canLiveDrone =
        snap.phase === 'live' &&
        !snap.chase.active &&
        ((snap.playerDrones ?? 0) > 0 || Boolean(snap.reconState?.active));
      if ((snap.phase === 'planning' && !snap.chase.active) || canLiveDrone) {
        e.preventDefault();
        sim.toggleReconMode();
        return;
      }
    }
    if ((e.code === kb.regroup || e.code === kb.interact) && !e.repeat && !aaaMenu.isOpen()) {
      const snap = sim.getSnapshot();
      if (snap.phase === 'planning' && snap.reconState?.active && snap.reconState.mode === 'cctv') {
        e.preventDefault();
        sim.cycleCctvCamera(e.code === kb.interact ? 1 : -1);
        return;
      }
    }
    if (e.code === kb.chaseCam && !e.repeat && !aaaMenu.isOpen()) {
      const snap = netClient.isConnected()
        ? (netClient.getLatestSnapshot() ?? sim.getSnapshot())
        : sim.getSnapshot();
      if (snap.chase.active) {
        e.preventDefault();
        cameraCtrl.toggleChaseCamMode();
        return;
      }
    }
    if (e.code === 'F1' && !e.repeat) {
      e.preventDefault();
      toggleGuide();
    } else if (e.code === 'F3' && !e.repeat) {
      e.preventDefault();
      hud.toggleDebugTelemetry();
    } else if (e.code === kb.readyUp && !e.repeat) {
      const snap = netClient.isConnected()
        ? (netClient.getLatestSnapshot() ?? sim.getSnapshot())
        : sim.getSnapshot();
      if (snap.phase === 'planning') {
        e.preventDefault();
        const myId = netClient.state.assignedUnitId ?? snap.commanderId;
        const nextReady = !snap.readyPlayerIds.includes(myId);
        if (netClient.isConnected()) netClient.sendReadyUp(nextReady);
        else sim.setPlayerReady(myId, nextReady);
      }
    } else if (e.code === kb.voiceMute && !e.repeat && !aaaMenu.isOpen()) {
      e.preventDefault();
      const st = voiceChat.getLocalState();
      if (!st.micEnabled && !st.listenOnly) void voiceChat.enableMic();
      else voiceChat.toggleMute();
    } else if (e.code === kb.voiceChannel && !e.repeat && !aaaMenu.isOpen()) {
      e.preventDefault();
      voiceChat.toggleChannel();
    } else if (e.code === kb.pushToTalk && !e.repeat && !aaaMenu.isOpen()) {
      const st = voiceChat.getLocalState();
      if (!st.micEnabled && !st.listenOnly) void voiceChat.enableMic();
      voiceChat.setPushToTalkHeld(true);
    } else if (e.code === kb.textChat && !e.repeat && !aaaMenu.isOpen()) {
      e.preventDefault();
      input.releasePointerLock();
      hud.openChatInput();
    } else if ((e.code === 'KeyY' || e.code === 'KeyN' || e.code === kb.flashlight) && !e.repeat && !aaaMenu.isOpen()) {
      const snap = netClient.isConnected()
        ? (netClient.getLatestSnapshot() ?? sim.getSnapshot())
        : sim.getSnapshot();
      const myId = netClient.state.assignedUnitId ?? snap.commanderId;
      const pendingOrder = snap.captainOrders.find(
        (o) => o.targetUnitId === myId && o.status === 'pending'
      );
      if (pendingOrder && (e.code === 'KeyY' || e.code === 'KeyN')) {
        e.preventDefault();
        const resp = e.code === 'KeyY' ? 'roger' : 'declined';
        if (netClient.isConnected()) netClient.sendOrderResponse(resp);
        else sim.respondToCaptainOrder(myId, resp);
      } else if (e.code === kb.flashlight) {
        e.preventDefault();
        if (netClient.isConnected()) netClient.sendToggleAttachment('flashlight');
        else sim.toggleAttachment('flashlight');
      }
    } else if (e.code === kb.creator && !e.repeat) {
      e.preventDefault();
      toggleCreator();
    } else if (e.code === kb.ranks && !e.repeat) {
      e.preventDefault();
      toggleRanks();
    } else if (e.code === 'Escape') {
      if (settingsPanel.isOpen()) {
        e.preventDefault();
        settingsPanel.setOpen(false);
        syncInputModalFlags();
      } else if (hud.isInstallVisible()) {
        e.preventDefault();
        hud.setInstallVisible(false);
        syncInputModalFlags();
      } else if (tutorialPanel.isVisible()) {
        e.preventDefault();
        tutorialPanel.setVisible(false);
        syncInputModalFlags();
      } else if (creatorPanel.isVisible()) {
        e.preventDefault();
        creatorPanel.setVisible(false);
        syncInputModalFlags();
      } else if (hud.isRanksVisible()) {
        e.preventDefault();
        hud.setRanksVisible(false);
        syncInputModalFlags();
      } else if (
        !input.pointerLocked &&
        !hud.isServerBrowserVisible() &&
        !hud.isTournamentVisible() &&
        !hud.isBuyMenuVisible()
      ) {
        e.preventDefault();
        setMenuOpen(!aaaMenu.isOpen());
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === gameSettings.keybinds.pushToTalk) {
      voiceChat.setPushToTalkHeld(false);
    }
  });

  const syncViewportResolution = (): void => {
    const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1280);
    const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 720);
    graphics.resize(w, h);
    cameraCtrl.onResize(w, h);
  };

  window.addEventListener('resize', syncViewportResolution);
  document.addEventListener('fullscreenchange', () => {
    syncViewportResolution();
    // Some browsers settle native fullscreen dimensions 1-2 frames after fullscreenchange
    requestAnimationFrame(syncViewportResolution);
    setTimeout(syncViewportResolution, 120);
  });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncViewportResolution());
    ro.observe(document.documentElement);
  }

  // Expose simulation hook on window for quick DevTools inspection / verification
  (window as unknown as { __TACTICAL_SIM__: TacticalSimulation }).__TACTICAL_SIM__ = sim;

  // 4. Fixed-timestep 60Hz accumulator loop
  let lastTime = performance.now();
  let accumulator = 0;
  let lastHitAudioTick = -1;
  let lastPlayerGear = 1;
  let lastNosBoosting = false;
  let sirenYelpTimer = 0;
  let lastCountdownAudioPhase: string = 'planning';
  let lastCountdownAudioSec = -1;
  let deployDiveTriggered = false;

  const frame = (now: number): void => {
    // Tactile delegated UI hover/click audio across menus, settings & shop (#290)
  const uiAudioSelector =
    '.aaa-btn, .aaa-nav-btn, .aaa-menu-tab, .aaa-menu-deploy-btn, .aaa-menu-fac-btn, .aaa-gfx-btn, .aaa-menu-inst-btn, .ta-keycap-btn, .ta-quality-card, .buy-item-btn, .aaa-att-btn, .mini-btn';
  let lastHoveredUiBtn: Element | null = null;
  document.addEventListener('pointerover', (e) => {
    const target = e.target as Element | null;
    const btn = target?.closest?.(uiAudioSelector) ?? null;
    if (btn && btn !== lastHoveredUiBtn) {
      lastHoveredUiBtn = btn;
      audio.playUiHover();
    } else if (!btn) {
      lastHoveredUiBtn = null;
    }
  });
  document.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    const btn = target?.closest?.(uiAudioSelector) ?? null;
    if (btn) {
      audio.unlock();
      if (!btn.classList.contains('buy-item-btn') && !btn.classList.contains('aaa-att-btn')) {
        audio.playUiClick();
      }
    }
  });

  requestAnimationFrame(frame);
    const frameDt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    accumulator += frameDt;

    input.updateTopDownCamera(frameDt);

    // Step deterministic simulation locally (SOLO, paused while AAA Title Menu is open) OR send intents to authoritative WS server (ONLINE)
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 5) {
      const intent = input.consumeIntent();
      if (netClient.isConnected()) {
        netClient.sendInput(cameraCtrl.mode, intent);
      } else if (!aaaMenu.isOpen()) {
        const preSnap = sim.getSnapshot();
        if (
          !preSnap.roundOver &&
          preSnap.reconState?.active &&
          preSnap.reconState.mode === 'drone'
        ) {
          const verticalInput = (intent.fireHeld ? 1 : 0) - (intent.adsHeld ? 1 : 0);
          sim.stepReconDrone(intent.moveForward, intent.moveRight, intent.yaw, FIXED_DT, verticalInput, intent.pitch);
          sim.step({ ...intent, moveForward: 0, moveRight: 0, fireHeld: false, fireJustPressed: false, adsHeld: false }, cameraCtrl.mode);
        } else {
          sim.step(intent, cameraCtrl.mode);
        }
        const stepSnap = sim.getSnapshot();
        audio.playEvents(stepSnap.recentAudio);
      }
      accumulator -= FIXED_DT;
      steps++;
    }

    const remoteSnap = netClient.isConnected() ? netClient.getLatestSnapshot() : null;
    const snapshot = remoteSnap
      ? {
          ...remoteSnap,
          commanderId: netClient.state.assignedUnitId ?? remoteSnap.commanderId,
        }
      : sim.getSnapshot();

    // Release pointer lock automatically once the Round Complete summary screen appears so buttons are immediately clickable
    if (snapshot.roundOver && !snapshot.finalKillReplay?.active && input.pointerLocked) {
      input.releasePointerLock();
    }

    // Waiting spectators stay in Top-Down; active Getaway Chase always forces FPS Cockpit/Chase Cam!
    if (netClient.isConnected() && netClient.state.isSpectator && cameraCtrl.mode !== 'topdown') {
      cameraCtrl.setMode('topdown', snapshot);
      input.releasePointerLock();
    } else if (
      (snapshot.chase.active || (snapshot.getawayTransitionTimer ?? 0) > 0) &&
      cameraCtrl.mode !== 'fps' &&
      !(netClient.isConnected() && netClient.state.isSpectator)
    ) {
      cameraCtrl.setMode('fps', snapshot);
      input.syncAimFromCommander();
    }

    // Juicy procedural hit-confirm, turbo BOV / gear-shift pop & police siren yelp cues (#167)
    if (
      snapshot.lastHitKind &&
      typeof snapshot.lastHitTick === 'number' &&
      snapshot.lastHitTick > lastHitAudioTick
    ) {
      lastHitAudioTick = snapshot.lastHitTick;
      audio.playHitConfirm(snapshot.lastHitKind);
    } else if (snapshot.tick < lastHitAudioTick) {
      lastHitAudioTick = -1;
    }

    // At 5 seconds left in Planning, smoothly swoop from Top-Down into FPS right before BREACH! (#235)
    if (snapshot.phase !== 'planning') {
      deployDiveTriggered = false;
    } else if (
      !deployDiveTriggered &&
      snapshot.planningTimer <= 5.0 &&
      snapshot.planningTimer > 0 &&
      !(netClient.isConnected() && netClient.state.isSpectator)
    ) {
      deployDiveTriggered = true;
      if (snapshot.reconState?.active) {
        sim.toggleReconMode();
      }
      if (cameraCtrl.mode === 'topdown') {
        cameraCtrl.beginDeployDiveToFps();
        input.syncAimFromCommander();
      }
    }

    // 10-second round-start countdown audio pips & BREACH GO chord (#215)
    if (lastCountdownAudioPhase === 'planning' && snapshot.phase === 'live') {
      audio.playCountdownTick(0);
      lastCountdownAudioSec = -1;
    } else if (
      snapshot.phase === 'planning' &&
      snapshot.planningTimer <= 10 &&
      snapshot.planningTimer > 0
    ) {
      const sec = Math.ceil(snapshot.planningTimer);
      if (sec !== lastCountdownAudioSec) {
        lastCountdownAudioSec = sec;
        audio.playCountdownTick(sec);
      }
    } else if (snapshot.phase !== 'planning') {
      lastCountdownAudioSec = -1;
    }
    lastCountdownAudioPhase = snapshot.phase;

    if (snapshot.chase.active && !snapshot.roundOver) {
      const playerVeh =
        snapshot.chase.vehicles.find((v) => v.id === snapshot.chase.playerVehicleId) ??
        snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van');
      if (playerVeh) {
        if (playerVeh.gear > lastPlayerGear && Math.abs(playerVeh.speed) > 10) {
          audio.playGearShiftPop(false);
        }
        if (!playerVeh.boosting && lastNosBoosting) {
          audio.playGearShiftPop(true);
        }
        lastPlayerGear = playerVeh.gear;
        lastNosBoosting = playerVeh.boosting;
      }
      if (snapshot.chase.playerChaseRole === 'interceptor') {
        sirenYelpTimer -= frameDt;
        if (sirenYelpTimer <= 0 && playerVeh && Math.abs(playerVeh.speed) > 12) {
          audio.playSirenYelp();
          sirenYelpTimer = 3.6;
        }
      }
    } else {
      lastPlayerGear = 1;
      lastNosBoosting = false;
      sirenYelpTimer = 0.6;
    }

    const renderTime = now / 1000;
    let rehearsalProgress = 0;
    if (ghostRehearsalTimer > 0) {
      ghostRehearsalTimer = Math.max(0, ghostRehearsalTimer - frameDt);
      rehearsalProgress = 1 - ghostRehearsalTimer / GHOST_REHEARSAL_DURATION;
    }

    worldVisuals.update(snapshot, input.hoveredDoorId, renderTime);
    unitRenderer.sync(snapshot, cameraCtrl.mode, renderTime, rehearsalProgress);
    effects.update(snapshot, frameDt);
    cameraCtrl.update(snapshot, frameDt);
    audio.updateEngineAudio(snapshot);
    const musicMood: 'menu' | 'stealth' | 'alarm' | 'chase' = aaaMenu.isOpen()
      ? 'menu'
      : snapshot.chase.active
        ? 'chase'
        : snapshot.objective.alarmTriggered || snapshot.bombState?.planted
          ? 'alarm'
          : 'stealth';
    audio.updateMusicMood(musicMood, frameDt);

    graphics.render(frameDt);

    hud.update(
      snapshot,
      cameraCtrl.mode,
      cameraCtrl.camera,
      input.pointerLocked,
      window.innerWidth,
      window.innerHeight,
      netClient.state,
      cameraCtrl.chaseCamMode
    );
    hud.updateRadialWheel(snapshot, input.getRadialState());
    const cmdUnit = snapshot.units.find((u) => u.id === snapshot.commanderId);
    if (cmdUnit) {
      syncActiveWeaponCamo(snapshot.playerFaction);
      voiceChat.setLocalFaction(snapshot.playerFaction);
      voiceChat.updateSpatialPositions(cmdUnit.position, cmdUnit.yaw, snapshot.units);
    }
    hud.updateComms(
      voiceChat.getLocalState(),
      voiceChat.getPeers(),
      netClient.isConnected() ? netClient.state.chatMessages : localChatMessages
    );
    tutorialPanel.update(snapshot, cameraCtrl.mode);
    if (aaaMenu.isOpen()) {
      const prof = netClient.state.accountProfile;
      aaaMenu.update(
        snapshot,
        {
          connected: netClient.state.status === 'connected',
          roomName: netClient.state.roomName,
          playerCount: netClient.state.playerCount,
          serverCount: netClient.state.availableServers.length,
          rttMs: netClient.state.rttMs,
          inviteLink: netClient.getInviteLink(),
        },
        {
          signedIn: !netClient.state.isGuest && Boolean(prof),
          displayName: prof?.name,
          rankTier: prof?.rankTier,
          elo: prof?.elo,
          achievementCount: prof?.unlockedAchievements.length ?? 0,
          totalAchievements: prof?.totalAchievements ?? 470,
        }
      );
    }
  };

  // Tactile delegated UI hover/click audio across menus, settings & shop (#290)
  const uiAudioSelector =
    '.aaa-btn, .aaa-nav-btn, .aaa-menu-tab, .aaa-menu-deploy-btn, .aaa-menu-fac-btn, .aaa-gfx-btn, .aaa-menu-inst-btn, .ta-keycap-btn, .ta-quality-card, .buy-item-btn, .aaa-att-btn, .mini-btn';
  let lastHoveredUiBtn: Element | null = null;
  document.addEventListener('pointerover', (e) => {
    const target = e.target as Element | null;
    const btn = target?.closest?.(uiAudioSelector) ?? null;
    if (btn && btn !== lastHoveredUiBtn) {
      lastHoveredUiBtn = btn;
      audio.playUiHover();
    } else if (!btn) {
      lastHoveredUiBtn = null;
    }
  });
  document.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    const btn = target?.closest?.(uiAudioSelector) ?? null;
    if (btn) {
      audio.unlock();
      if (!btn.classList.contains('buy-item-btn') && !btn.classList.contains('aaa-att-btn')) {
        audio.playUiClick();
      }
    }
  });

  requestAnimationFrame(frame);
}

bootstrap();
