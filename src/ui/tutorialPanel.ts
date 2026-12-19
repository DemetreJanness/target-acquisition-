import type { CameraMode, MatchSnapshot } from '../sim/types';

type GuideTabId = 'controls' | 'factions' | 'defenses' | 'pursuit' | 'online';

interface BootcampStep {
  id: string;
  label: string;
  hint: string;
  done: boolean;
}

const STYLE_ID = 'tutorial-guide-panel-styles';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .tg-overlay {
      position: fixed;
      inset: 0;
      z-index: 48;
      background: rgba(2, 6, 23, 0.8);
      backdrop-filter: blur(5px);
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: auto;
    }
    .tg-overlay.hidden { display: none !important; }
    .tg-modal {
      width: min(920px, 94vw);
      max-height: 88vh;
      background: #0f172a;
      border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 6px;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72);
      color: #e2e8f0;
      overflow: hidden;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .tg-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.22);
      padding-bottom: 10px;
    }
    .tg-kicker {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: #38bdf8;
    }
    .tg-title {
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: #f8fafc;
    }
    .tg-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tg-tab {
      flex: 1 1 130px;
      padding: 8px 10px;
      font-family: inherit;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.05em;
      background: #1e293b;
      color: #94a3b8;
      border: 1px solid #334155;
      border-radius: 4px;
      cursor: pointer;
      transition: background 0.12s, color 0.12s, border-color 0.12s;
    }
    .tg-tab:hover {
      background: #273549;
      color: #e2e8f0;
    }
    .tg-tab.active {
      background: rgba(14, 116, 144, 0.35);
      border-color: #38bdf8;
      color: #f0f9ff;
    }
    .tg-body {
      overflow-y: auto;
      padding-right: 4px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 12px;
    }
    .tg-card {
      background: rgba(30, 41, 59, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 5px;
      padding: 12px 13px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .tg-card-title {
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: #38bdf8;
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      padding-bottom: 5px;
    }
    .tg-card-title.warn { color: #facc15; }
    .tg-card-title.danger { color: #f87171; }
    .tg-card-title.ok { color: #4ade80; }
    .tg-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      font-size: 11.5px;
      line-height: 1.45;
      color: #cbd5e1;
    }
    .tg-key {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 3px;
      background: #0f172a;
      border: 1px solid #475569;
      color: #f8fafc;
      font-weight: 800;
      font-size: 10.5px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .tg-bullet {
      font-size: 11.5px;
      line-height: 1.48;
      color: #cbd5e1;
    }
    .tg-bullet strong { color: #f8fafc; }
    .tg-badge-blue { color: #60a5fa; font-weight: 800; }
    .tg-badge-red { color: #f87171; font-weight: 800; }
    .tg-badge-yellow { color: #facc15; font-weight: 800; }
    .tg-badge-green { color: #4ade80; font-weight: 800; }
    .tg-badge-cyan { color: #38bdf8; font-weight: 800; }
    .tg-footer {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      border-top: 1px solid rgba(148, 163, 184, 0.22);
      padding-top: 10px;
    }
    .tg-btn {
      padding: 8px 14px;
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      border-radius: 4px;
      cursor: pointer;
      border: 1px solid #475569;
      background: #1e293b;
      color: #e2e8f0;
    }
    .tg-btn:hover { background: #334155; }
    .tg-btn-launch {
      background: linear-gradient(90deg, #0284c7, #16a34a);
      border-color: #38bdf8;
      color: #ffffff;
      box-shadow: 0 0 18px rgba(56, 189, 248, 0.28);
    }
    .tg-btn-launch:hover {
      filter: brightness(1.1);
    }
    .tg-btn-close {
      background: #1e293b;
      border-color: #64748b;
      color: #f8fafc;
    }

    /* Live Interactive Bootcamp Checklist Widget */
    .tg-tracker {
      position: fixed;
      top: 62px;
      right: 14px;
      z-index: 32;
      width: 292px;
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 6px;
      padding: 10px 11px;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
      color: #e2e8f0;
      pointer-events: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      backdrop-filter: blur(4px);
    }
    .tg-tracker.hidden { display: none !important; }
    .tg-tracker-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .tg-tracker-title {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: #38bdf8;
    }
    .tg-tracker-actions {
      display: flex;
      gap: 4px;
    }
    .tg-mini-btn {
      padding: 2px 6px;
      font-family: inherit;
      font-size: 10px;
      font-weight: 800;
      background: #1e293b;
      color: #cbd5e1;
      border: 1px solid #334155;
      border-radius: 3px;
      cursor: pointer;
    }
    .tg-mini-btn:hover { background: #334155; color: #fff; }
    .tg-progress-wrap {
      margin-top: 7px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .tg-progress-bar {
      flex: 1;
      height: 6px;
      background: #1e293b;
      border-radius: 99px;
      overflow: hidden;
      border: 1px solid #334155;
    }
    .tg-progress-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, #38bdf8, #22c55e);
      transition: width 0.2s ease;
    }
    .tg-progress-text {
      font-size: 10px;
      font-weight: 800;
      color: #94a3b8;
      white-space: nowrap;
    }
    .tg-steps {
      margin-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .tg-steps.collapsed { display: none; }
    .tg-step {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      padding: 5px 7px;
      border-radius: 4px;
      background: rgba(30, 41, 59, 0.7);
      border: 1px solid rgba(71, 85, 105, 0.45);
      font-size: 10.5px;
      line-height: 1.3;
    }
    .tg-step.done {
      background: rgba(22, 163, 74, 0.16);
      border-color: rgba(74, 222, 128, 0.5);
    }
    .tg-check {
      width: 15px;
      height: 15px;
      border-radius: 3px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      font-weight: 900;
      flex-shrink: 0;
      margin-top: 1px;
      background: #0f172a;
      border: 1px solid #475569;
      color: #64748b;
    }
    .tg-step.done .tg-check {
      background: #16a34a;
      border-color: #4ade80;
      color: #ffffff;
    }
    .tg-step-label {
      font-weight: 800;
      color: #f1f5f9;
    }
    .tg-step.done .tg-step-label {
      color: #86efac;
      text-decoration: line-through;
    }
    .tg-step-hint {
      font-size: 9.5px;
      color: #94a3b8;
      margin-top: 1px;
    }
    .tg-celebration {
      margin-top: 8px;
      padding: 7px 9px;
      border-radius: 4px;
      background: linear-gradient(90deg, rgba(234, 179, 8, 0.22), rgba(34, 197, 94, 0.22));
      border: 1px solid #facc15;
      color: #fef08a;
      font-size: 10.5px;
      font-weight: 800;
      text-align: center;
      letter-spacing: 0.05em;
    }
    .tg-celebration.hidden { display: none; }
  `;
  document.head.appendChild(style);
}

/**
 * Dual-mode Tutorial & Tactical Field Guide Panel (`[F1]` / `[?] GUIDE`):
 * 1. Full tabbed Field Guide Modal covering Controls, Factions & Normie ROE, Defenses & CS Buy Menu,
 *    NFS Hot Pursuit, and Online / 25 Maps / Creator / 470 Achievements.
 * 2. Non-blocking Live Interactive Bootcamp Checklist Widget that auto-checks 7 live gameplay milestones.
 */
export class TutorialGuidePanel {
  private readonly overlay: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly tabButtons = new Map<GuideTabId, HTMLButtonElement>();
  private readonly trackerEl: HTMLDivElement;
  private readonly stepsContainer: HTMLDivElement;
  private readonly progressFill: HTMLDivElement;
  private readonly progressText: HTMLSpanElement;
  private readonly celebrationEl: HTMLDivElement;
  private readonly collapseBtn: HTMLButtonElement;

  private visible = false;
  private trackerVisible = false;
  private trackerCollapsed = false;
  private activeTab: GuideTabId = 'controls';
  private lastSignature = '';

  private readonly steps: BootcampStep[] = [
    {
      id: 'stack_door',
      label: 'Stack Squad on a Door',
      hint: 'Top-Down: Right-click (RMB) any doorway',
      done: false,
    },
    {
      id: 'go_code',
      label: 'Execute Go-Code Breach',
      hint: 'Press [G] to trigger synchronized breach',
      done: false,
    },
    {
      id: 'swap_fps',
      label: 'Swap to FPS Commander',
      hint: 'Press [Tab] for instant First-Person control',
      done: false,
    },
    {
      id: 'movement',
      label: 'Jump, Slide, or Cover Vault',
      hint: 'FPS: [Space] Jump/Vault or [Shift+Ctrl] Slide',
      done: false,
    },
    {
      id: 'breach_flash',
      label: 'Toss Flashbang or Breach Soft Wall',
      hint: 'Press [X] Flashbang or [E] / Shotgun soft wall',
      done: false,
    },
    {
      id: 'vault_bag',
      label: 'Grab Vault Bag / Objective',
      hint: 'Move onto objective marker & carry to extraction',
      done: false,
    },
    {
      id: 'hot_pursuit',
      label: 'Hot Pursuit: Drive, NOS, or Gunner',
      hint: 'Highway: [WASD] Drive, [Shift] NOS, or [V] Gunner',
      done: false,
    },
  ];

  constructor(
    container: HTMLElement,
    private readonly onClose: () => void
  ) {
    ensureStyles();

    // 1. Full Field Guide Modal
    this.overlay = document.createElement('div');
    this.overlay.className = 'tg-overlay hidden';
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) {
        this.setVisible(false);
        this.onClose();
      }
    });

    const modal = document.createElement('div');
    modal.className = 'tg-modal';
    modal.addEventListener('click', (e) => e.stopPropagation());

    const header = document.createElement('div');
    header.className = 'tg-header';
    header.innerHTML = `
      <div>
        <div class="tg-kicker">TARGET ACQUISITION // TACTICAL FIELD MANUAL</div>
        <div class="tg-title">TUTORIAL &amp; OPERATOR FIELD GUIDE [F1]</div>
      </div>
    `;
    const topClose = document.createElement('button');
    topClose.className = 'tg-btn tg-btn-close';
    topClose.textContent = 'CLOSE [ESC]';
    topClose.addEventListener('click', () => {
      this.setVisible(false);
      this.onClose();
    });
    header.appendChild(topClose);
    modal.appendChild(header);

    // Tabs
    const tabsRow = document.createElement('div');
    tabsRow.className = 'tg-tabs';
    const tabDefs: Array<{ id: GuideTabId; label: string }> = [
      { id: 'controls', label: '1. QUICK START' },
      { id: 'factions', label: '2. RATS / ENFORCERS / ROE' },
      { id: 'defenses', label: '3. DEFENSES & BUY [U]' },
      { id: 'pursuit', label: '4. NFS HOT PURSUIT' },
      { id: 'online', label: '5. ONLINE / 25 MAPS / RANKS' },
    ];
    for (const td of tabDefs) {
      const btn = document.createElement('button');
      btn.className = 'tg-tab';
      btn.textContent = td.label;
      btn.addEventListener('click', () => {
        this.activeTab = td.id;
        this.renderActiveTab();
      });
      this.tabButtons.set(td.id, btn);
      tabsRow.appendChild(btn);
    }
    modal.appendChild(tabsRow);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'tg-body';
    modal.appendChild(this.bodyEl);

    // Footer with Live Interactive Checklist Launcher
    const footer = document.createElement('div');
    footer.className = 'tg-footer';

    const launchBtn = document.createElement('button');
    launchBtn.className = 'tg-btn tg-btn-launch';
    launchBtn.textContent = 'LAUNCH LIVE INTERACTIVE TUTORIAL CHECKLIST';
    launchBtn.addEventListener('click', () => {
      this.trackerVisible = true;
      this.trackerCollapsed = false;
      this.syncTrackerVisibility();
      this.renderTracker();
      this.setVisible(false);
      this.onClose();
    });

    const doneBtn = document.createElement('button');
    doneBtn.className = 'tg-btn tg-btn-close';
    doneBtn.textContent = 'RETURN TO MISSION';
    doneBtn.addEventListener('click', () => {
      this.setVisible(false);
      this.onClose();
    });

    footer.appendChild(launchBtn);
    footer.appendChild(doneBtn);
    modal.appendChild(footer);
    this.overlay.appendChild(modal);
    container.appendChild(this.overlay);

    // 2. Live Interactive Bootcamp Checklist Widget
    this.trackerEl = document.createElement('div');
    this.trackerEl.className = 'tg-tracker hidden';

    const trackerHead = document.createElement('div');
    trackerHead.className = 'tg-tracker-head';
    const trackerTitle = document.createElement('div');
    trackerTitle.className = 'tg-tracker-title';
    trackerTitle.textContent = 'LIVE BOOTCAMP CHECKLIST';

    const trackerActions = document.createElement('div');
    trackerActions.className = 'tg-tracker-actions';

    const guideBtn = document.createElement('button');
    guideBtn.className = 'tg-mini-btn';
    guideBtn.textContent = '?';
    guideBtn.title = 'Open Full Field Guide [F1]';
    guideBtn.addEventListener('click', () => this.setVisible(true));

    const resetBtn = document.createElement('button');
    resetBtn.className = 'tg-mini-btn';
    resetBtn.textContent = 'RST';
    resetBtn.title = 'Reset Checklist';
    resetBtn.addEventListener('click', () => {
      for (const s of this.steps) s.done = false;
      this.lastSignature = '';
      this.renderTracker();
    });

    this.collapseBtn = document.createElement('button');
    this.collapseBtn.className = 'tg-mini-btn';
    this.collapseBtn.textContent = '−';
    this.collapseBtn.title = 'Collapse / Expand';
    this.collapseBtn.addEventListener('click', () => {
      this.trackerCollapsed = !this.trackerCollapsed;
      this.collapseBtn.textContent = this.trackerCollapsed ? '+' : '−';
      this.stepsContainer.classList.toggle('collapsed', this.trackerCollapsed);
    });

    const closeTrackerBtn = document.createElement('button');
    closeTrackerBtn.className = 'tg-mini-btn';
    closeTrackerBtn.textContent = '×';
    closeTrackerBtn.title = 'Hide Checklist';
    closeTrackerBtn.addEventListener('click', () => {
      this.trackerVisible = false;
      this.syncTrackerVisibility();
    });

    trackerActions.append(guideBtn, resetBtn, this.collapseBtn, closeTrackerBtn);
    trackerHead.append(trackerTitle, trackerActions);
    this.trackerEl.appendChild(trackerHead);

    const progressWrap = document.createElement('div');
    progressWrap.className = 'tg-progress-wrap';
    const progressBar = document.createElement('div');
    progressBar.className = 'tg-progress-bar';
    this.progressFill = document.createElement('div');
    this.progressFill.className = 'tg-progress-fill';
    progressBar.appendChild(this.progressFill);
    this.progressText = document.createElement('span');
    this.progressText.className = 'tg-progress-text';
    this.progressText.textContent = '0 / 7';
    progressWrap.append(progressBar, this.progressText);
    this.trackerEl.appendChild(progressWrap);

    this.stepsContainer = document.createElement('div');
    this.stepsContainer.className = 'tg-steps';
    this.trackerEl.appendChild(this.stepsContainer);

    this.celebrationEl = document.createElement('div');
    this.celebrationEl.className = 'tg-celebration hidden';
    this.celebrationEl.textContent = '★ BOOTCAMP CERTIFIED — ALL 7 OPS COMPLETE! ★';
    this.trackerEl.appendChild(this.celebrationEl);

    container.appendChild(this.trackerEl);

    this.renderActiveTab();
    this.renderTracker();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.overlay.classList.toggle('hidden', !visible);
    if (visible) {
      this.renderActiveTab();
    }
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public toggleTracker(): void {
    this.trackerVisible = !this.trackerVisible;
    this.syncTrackerVisibility();
    if (this.trackerVisible) {
      this.renderTracker();
    }
  }

  public update(snapshot: MatchSnapshot, mode: CameraMode): void {
    if (!this.trackerVisible) return;

    const cmd = snapshot.units.find((u) => u.id === snapshot.commanderId);
    const van = snapshot.chase.active
      ? snapshot.chase.vehicles.find((v) => v.kind === 'getaway_van')
      : undefined;

    // 1. Stack Door
    if (!this.steps[0].done) {
      const stacked = snapshot.units.some(
        (u) =>
          u.aiState === 'STACK_UP_DOOR' ||
          u.stackedDoorId !== null ||
          u.waypoints.some((w) => w.kind === 'stack_door')
      );
      if (stacked) this.steps[0].done = true;
    }

    // 2. Execute Go-Code [G]
    if (!this.steps[1].done) {
      const goTriggered =
        snapshot.goCodeActiveCount > 0 ||
        snapshot.goCodePulseTimer > 0 ||
        snapshot.squads.some((s) => s.goCodeSequence > 0);
      if (goTriggered) this.steps[1].done = true;
    }

    // 3. Swap to FPS [Tab]
    if (!this.steps[2].done && mode === 'fps') {
      this.steps[2].done = true;
    }

    // 4. Jump, Slide, or Cover Vault
    if (!this.steps[3].done && cmd) {
      if (
        cmd.stance === 'airborne' ||
        cmd.stance === 'sliding' ||
        cmd.stance === 'vaulting' ||
        cmd.position.y > 0.15
      ) {
        this.steps[3].done = true;
      }
    }

    // 5. Toss Flashbang or Breach Soft Wall
    if (!this.steps[4].done) {
      const didBreachOrFlash =
        snapshot.flashbangs.length > 0 ||
        snapshot.breachedWallIds.length > 0 ||
        snapshot.doors.some((d) => d.breached);
      if (didBreachOrFlash) this.steps[4].done = true;
    }

    // 6. Grab Vault Bag / Objective
    if (!this.steps[5].done) {
      if (snapshot.objective.carrierId !== null || snapshot.objective.extracted) {
        this.steps[5].done = true;
      }
    }

    // 7. Hot Pursuit: Drive, NOS, or Seat-Swap
    if (!this.steps[6].done && snapshot.chase.active && van) {
      if (
        Math.abs(van.speed) > 10 ||
        van.boosting ||
        van.drifting ||
        snapshot.chase.seat === 'gunner'
      ) {
        this.steps[6].done = true;
      }
    }

    const sig = this.steps.map((s) => (s.done ? '1' : '0')).join('');
    if (sig !== this.lastSignature) {
      this.lastSignature = sig;
      this.renderTracker();
    }
  }

  private syncTrackerVisibility(): void {
    this.trackerEl.classList.toggle('hidden', !this.trackerVisible);
  }

  private renderTracker(): void {
    let completed = 0;
    this.stepsContainer.innerHTML = '';
    for (const step of this.steps) {
      if (step.done) completed++;
      const row = document.createElement('div');
      row.className = `tg-step${step.done ? ' done' : ''}`;
      row.innerHTML = `
        <span class="tg-check">${step.done ? '✓' : ''}</span>
        <div>
          <div class="tg-step-label">${step.label}</div>
          <div class="tg-step-hint">${step.hint}</div>
        </div>
      `;
      this.stepsContainer.appendChild(row);
    }
    const pct = Math.round((completed / this.steps.length) * 100);
    this.progressFill.style.width = `${pct}%`;
    this.progressText.textContent = `${completed} / ${this.steps.length}`;
    this.celebrationEl.classList.toggle('hidden', completed < this.steps.length);
  }

  private renderActiveTab(): void {
    for (const [id, btn] of this.tabButtons.entries()) {
      btn.classList.toggle('active', id === this.activeTab);
    }

    if (this.activeTab === 'controls') {
      this.bodyEl.innerHTML = `
        <div class="tg-card">
          <div class="tg-card-title">TOP-DOWN TACTICAL BLUEPRINT</div>
          <div class="tg-row"><span class="tg-key">LMB / Drag</span><span>Select unit or box-select squad</span></div>
          <div class="tg-row"><span class="tg-key">RMB</span><span>Move to floor or Stack-Up on doorway</span></div>
          <div class="tg-row"><span class="tg-key">Shift + RMB</span><span>Queue multi-point tactical route</span></div>
          <div class="tg-row"><span class="tg-key">G / H</span><span>Execute Go-Code breach / Hold for Go-Code</span></div>
          <div class="tg-row"><span class="tg-key">Q / C</span><span>Order squad advance / Clear waypoints</span></div>
          <div class="tg-row"><span class="tg-key">WASD / Wheel</span><span>Pan blueprint &amp; zoom altitude</span></div>
        </div>
        <div class="tg-card">
          <div class="tg-card-title ok">FIRST-PERSON COMMANDER (FPS)</div>
          <div class="tg-row"><span class="tg-key">Tab</span><span>Instant Top-Down &lt;-&gt; FPS swap (no reset!)</span></div>
          <div class="tg-row"><span class="tg-key">WASD / Shift</span><span>Move / Tactical Sprint</span></div>
          <div class="tg-row"><span class="tg-key">Ctrl / Shift+Ctrl</span><span>Crouch / High-speed Tactical Slide</span></div>
          <div class="tg-row"><span class="tg-key">Space</span><span>Jump or Vault waist-high cover</span></div>
          <div class="tg-row"><span class="tg-key">LMB / RMB</span><span>Hitscan Fire / Tactical Zoom (ADS &amp; AWP Scope)</span></div>
          <div class="tg-row"><span class="tg-key">1 / 2 / 3 / 0 / MMB</span><span>Select Individual Squadmate 1-3 / All / Cycle</span></div>
          <div class="tg-row"><span class="tg-key">Tap F / Hold F</span><span>Instant Order / Hold-F Radial Command Wheel</span></div>
          <div class="tg-row"><span class="tg-key">G / Q / F4</span><span>Go-Code Breach / Regroup / Ready Up (Planning)</span></div>
          <div class="tg-row"><span class="tg-key">I / O / Caps / Enter</span><span>Mic Mute / Team↔Prox Voice / PTT / Text Chat</span></div>
          <div class="tg-row"><span class="tg-key">R / Z / V / E / X / H</span><span>Reload / Lean / Interact / Flash / Smoke</span></div>
        </div>
      `;
      return;
    }

    if (this.activeTab === 'factions') {
      this.bodyEl.innerHTML = `
        <div class="tg-card">
          <div class="tg-card-title">FACTION IDENTIFICATION</div>
          <div class="tg-bullet"><span class="tg-badge-blue">ENFORCERS (ORDER — BLUE)</span>: Tactical police &amp; SWAT squads securing hostages, disarming threats, and intercepting getaway vans.</div>
          <div class="tg-bullet"><span class="tg-badge-red">RATS (OUTLAWS — RED)</span>: High-stakes heist crew breaching vaults, extracting cash bags, and blasting through 850m highway roadblocks.</div>
          <div class="tg-bullet"><span class="tg-badge-yellow">NORMIES (CIVILIANS — YELLOW/WHITE)</span>: Unarmed bystanders roaming the building and commuting on the highway.</div>
        </div>
        <div class="tg-card">
          <div class="tg-card-title warn">NORMIE RULES OF ENGAGEMENT (ROE)</div>
          <div class="tg-bullet">Gunfire &amp; door breaches trigger <strong>PANIC / COWER / FLEE</strong>. Fleeing Normies who reach exterior exits can trip an early alarm!</div>
          <div class="tg-bullet"><span class="tg-badge-red">NEVER SHOOT NORMIES</span>: Civilian casualties incur a severe <strong>-20 Moral Standing &amp; -$500</strong> penalty.</div>
          <div class="tg-bullet"><span class="tg-key">E</span> <strong>Enforcers</strong>: Secure Normies safely (<span class="tg-badge-green">+$250</span>).</div>
          <div class="tg-bullet"><span class="tg-key">E</span> <strong>Rats</strong>: Intimidate Normies down so they stay put without fleeing.</div>
        </div>
      `;
      return;
    }

    if (this.activeTab === 'defenses') {
      this.bodyEl.innerHTML = `
        <div class="tg-card">
          <div class="tg-card-title danger">SECURITY DEFENSES &amp; SOFT WALLS</div>
          <div class="tg-bullet"><strong>Security Cameras</strong>: Sweeping cones build alert if you linger in sight. Shoot cameras cleanly for <span class="tg-badge-green">+$150</span>!</div>
          <div class="tg-bullet"><strong>Laser Tripwires</strong>: Crouch (<span class="tg-key">Ctrl</span>) or Slide (<span class="tg-key">Shift+Ctrl</span>) beneath red laser beams, or walk up and press <span class="tg-key">E</span> to disarm (<span class="tg-badge-green">+$150</span>).</div>
          <div class="tg-bullet"><strong>Soft Breachable Walls</strong>: Look for lighter-grey drywall panels! Press <span class="tg-key">E</span> or blast them open with the <strong>M1014 Shotgun</strong> to carve new CQB sightlines.</div>
        </div>
        <div class="tg-card">
          <div class="tg-card-title">CS BUY MENU [U] — 5 WEAPONS &amp; GEAR</div>
          <div class="tg-row"><span class="tg-key">USP-9MM</span><span>Crisp sidearm — 1-tap headshots, tight strafe</span></div>
          <div class="tg-row"><span class="tg-key">MP5-SD</span><span>32-mag suppressed 880 RPM slide-breach shredder</span></div>
          <div class="tg-row"><span class="tg-key">M1014</span><span>8-pellet auto shotgun — shreds CQB &amp; soft walls</span></div>
          <div class="tg-row"><span class="tg-key">M4A1</span><span>Laser first-shot accuracy, all-range rifle</span></div>
          <div class="tg-row"><span class="tg-key">AWP</span><span>1-shot sniper through Kevlar — high-caliber boom</span></div>
          <div class="tg-bullet">Spend round cash on <strong>Kevlar Armor</strong> and extra <strong>Flashbangs ([X])</strong>!</div>
        </div>
      `;
      return;
    }

    if (this.activeTab === 'pursuit') {
      this.bodyEl.innerHTML = `
        <div class="tg-card">
          <div class="tg-card-title cyan">850M NFS HOT PURSUIT CONTROLS</div>
          <div class="tg-row"><span class="tg-key">WASD</span><span>Steer, accelerate &amp; brake through S-curves</span></div>
          <div class="tg-row"><span class="tg-key">Shift</span><span>NOS Boost surge (169 KM/H + ignition torque kick!)</span></div>
          <div class="tg-row"><span class="tg-key">Space</span><span>Handbrake Drift — counter-steer to snap out fast!</span></div>
          <div class="tg-row"><span class="tg-key">V</span><span>Driver &lt;-&gt; 360° Roof Gunner (AI Wheelman drives!)</span></div>
          <div class="tg-bullet"><strong>NOS Recharge</strong>: Sustained Drifting, high-speed <strong>Near-Misses</strong> past Normie commuters (<span class="tg-badge-cyan">+15% NOS</span>), and Enforcer <strong>Takedowns</strong> (<span class="tg-badge-cyan">+40% NOS</span>).</div>
        </div>
        <div class="tg-card">
          <div class="tg-card-title warn">HEAT 1–5 ESCALATION &amp; HAZARDS</div>
          <div class="tg-bullet"><strong>Enforcer Interceptors</strong>: Watch for side-by-side <strong>PIT &amp; flank maneuvers</strong>. Counter-steer or slam them with NOS for a Ram Takedown!</div>
          <div class="tg-bullet"><strong>Spike Strips</strong>: Weave around yellow-black road strips or suffer heavy tire speed loss.</div>
          <div class="tg-bullet"><strong>Heat 4–5 EMP &amp; Heavy SWAT</strong>: Dodge EMP lock-on surges, outrun the sweeping Pursuit Chopper spotlight, and blast into the <strong>850m Escape Tunnel</strong>!</div>
        </div>
      `;
      return;
    }

    // 'online' tab
    this.bodyEl.innerHTML = `
      <div class="tg-card">
        <div class="tg-card-title">25 MAPS [M] &amp; PLAYER CREATOR [K]</div>
        <div class="tg-bullet"><span class="tg-key">M</span> <strong>25 Playable CQB Maps</strong>: Cycle from <strong>M01 Vault Bank</strong> to <strong>M25 Cold Storage</strong>, or pick any map in 1 click from the top-left Telemetry Strip.</div>
        <div class="tg-bullet"><span class="tg-key">K</span> <strong>Dual-Faction Player Creator</strong>: Customize BOTH your <strong>Enforcer (Cop)</strong> and <strong>Rat (Outlaw)</strong> with 14 faces, 12 headgear, 10 outfits, 5 back gear, 8 skin tones &amp; faction palettes.</div>
        <div class="tg-bullet"><span class="tg-key">T</span> <strong>Tournament / Scenarios</strong>: Switch between Heist Extract, VIP Escort, Tactical Raid, and instant Hot Pursuit.</div>
      </div>
      <div class="tg-card">
        <div class="tg-card-title ok">ONLINE [B], RANKS &amp; 470 ACHIEVEMENTS [L]</div>
        <div class="tg-bullet"><span class="tg-key">B</span> <strong>Server Browser</strong>: Host or join live multiplayer rooms, copy a 1-click <strong>?room= Invite Link</strong>, or deploy Active Spectator powers.</div>
        <div class="tg-bullet"><span class="tg-key">L</span> <strong>Google Sign-In vs. Guest Mode</strong>: Sign in with Google to permanently save your <strong>Rank Tier (BRONZE–APEX)</strong>, ELO, Leaderboard spot, and <strong>470 Achievements</strong>.</div>
        <div class="tg-bullet"><span class="tg-badge-yellow">GUEST MODE</span>: Play immediately with zero sign-up — nothing is saved to disk and guests never appear on leaderboards.</div>
      </div>
    `;
  }
}
