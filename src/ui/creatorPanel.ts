import {
  BACK_GEAR,
  cloneLoadout,
  ENFORCER_COLORS,
  FACE_STYLES,
  HEADGEAR_STYLES,
  OUTFIT_STYLES,
  randomizeCustomization,
  RAT_COLORS,
  SKIN_TONES,
  WEAPON_CAMOS,
  type BackGearId,
  type DualFactionLoadout,
  type FaceStyleId,
  type HeadgearStyleId,
  type OutfitStyleId,
  type PlayerCustomization,
  type WeaponCamoId,
} from '../sim/customization';

const STYLE_ID = 'player-creator-panel-styles';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .pc-overlay {
      position: fixed;
      inset: 0;
      z-index: 45;
      background: rgba(2, 6, 23, 0.78);
      backdrop-filter: blur(5px);
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: auto;
    }
    .pc-overlay.hidden { display: none !important; }
    .pc-modal {
      width: min(940px, 94vw);
      max-height: 90vh;
      background: #0f172a;
      border: 1px solid rgba(148, 163, 184, 0.4);
      border-radius: 6px;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
      color: #e2e8f0;
      overflow: hidden;
    }
    .pc-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.22);
      padding-bottom: 10px;
    }
    .pc-kicker {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.12em;
      color: #38bdf8;
    }
    .pc-title {
      font-size: 18px;
      font-weight: 800;
      letter-spacing: 0.04em;
      color: #f8fafc;
    }
    .pc-status-badge {
      font-size: 10px;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 3px;
      letter-spacing: 0.05em;
    }
    .pc-status-saved {
      background: rgba(22, 163, 74, 0.25);
      border: 1px solid #22c55e;
      color: #86efac;
    }
    .pc-status-guest {
      background: rgba(234, 179, 8, 0.2);
      border: 1px solid #eab308;
      color: #fde047;
    }
    .pc-tabs {
      display: flex;
      gap: 8px;
    }
    .pc-tab {
      flex: 1;
      padding: 8px 12px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.06em;
      background: #1e293b;
      color: #94a3b8;
      border: 1px solid #334155;
      border-radius: 4px;
      cursor: pointer;
    }
    .pc-tab.active-order {
      background: #1d4ed8;
      border-color: #60a5fa;
      color: #ffffff;
    }
    .pc-tab.active-outlaw {
      background: #b91c1c;
      border-color: #f87171;
      color: #ffffff;
    }
    .pc-body {
      display: grid;
      grid-template-columns: 240px 1fr;
      gap: 16px;
      min-height: 0;
      overflow: hidden;
    }
    .pc-preview-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 4px;
      padding: 10px;
    }
    .pc-canvas {
      width: 216px;
      height: 292px;
      border-radius: 4px;
      background: #020617;
      border: 1px solid rgba(148, 163, 184, 0.25);
    }
    .pc-summary {
      width: 100%;
      font-size: 10px;
      color: #94a3b8;
      line-height: 1.5;
      text-align: center;
    }
    .pc-summary strong { color: #f8fafc; }
    .pc-controls-col {
      display: flex;
      flex-direction: column;
      gap: 11px;
      overflow-y: auto;
      padding-right: 6px;
      max-height: 54vh;
    }
    .pc-section-label {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: #94a3b8;
      margin-bottom: 5px;
    }
    .pc-pill-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .pc-pill {
      background: #1e293b;
      border: 1px solid #334155;
      color: #cbd5e1;
      font-family: inherit;
      font-size: 11px;
      font-weight: 700;
      padding: 4px 8px;
      border-radius: 3px;
      cursor: pointer;
    }
    .pc-pill:hover {
      background: #334155;
      color: #ffffff;
    }
    .pc-pill.selected {
      background: #0284c7;
      border-color: #7dd3fc;
      color: #ffffff;
    }
    .pc-pill.selected-outlaw {
      background: #dc2626;
      border-color: #fca5a5;
      color: #ffffff;
    }
    .pc-swatch-row {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      align-items: center;
    }
    .pc-swatch {
      width: 28px;
      height: 28px;
      border-radius: 4px;
      border: 2px solid rgba(255, 255, 255, 0.25);
      cursor: pointer;
      position: relative;
      padding: 0;
    }
    .pc-swatch.selected {
      border-color: #facc15;
      box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.45);
      transform: scale(1.08);
    }
    .pc-pal-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      background: #1e293b;
      border: 1px solid #334155;
      color: #e2e8f0;
      font-family: inherit;
      font-size: 11px;
      font-weight: 700;
      padding: 4px 8px;
      border-radius: 3px;
      cursor: pointer;
    }
    .pc-pal-btn.selected {
      border-color: #facc15;
      background: #334155;
    }
    .pc-pal-chip {
      width: 14px;
      height: 14px;
      border-radius: 2px;
      border: 1px solid rgba(255, 255, 255, 0.4);
      display: inline-block;
    }
    .pc-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      border-top: 1px solid rgba(148, 163, 184, 0.22);
      padding-top: 10px;
    }
    .pc-footer-left {
      display: flex;
      gap: 8px;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Dual-Faction Player Creator modal allowing players to customize BOTH their
 * Enforcer (Cop) and Rat (Outlaw) characters with live Canvas portrait preview.
 */
export class PlayerCreatorPanel {
  private readonly overlayEl: HTMLDivElement;
  private loadout: DualFactionLoadout;
  private activeFaction: 'order' | 'outlaw' = 'order';
  private visible = false;
  private signedIn = false;

  constructor(
    container: HTMLElement,
    initial: DualFactionLoadout,
    private readonly onChange: (loadout: DualFactionLoadout) => void,
    private readonly onClose: () => void
  ) {
    ensureStyles();
    this.loadout = cloneLoadout(initial);
    this.overlayEl = document.createElement('div');
    this.overlayEl.className = 'pc-overlay hidden';
    this.overlayEl.addEventListener('click', (e) => {
      if (e.target === this.overlayEl) {
        this.setVisible(false);
        this.onClose();
      }
    });
    container.appendChild(this.overlayEl);
    this.render();
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    this.overlayEl.classList.toggle('hidden', !v);
    if (v) {
      this.render();
    }
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setSignedInStatus(signedIn: boolean): void {
    this.signedIn = signedIn;
    if (this.visible) {
      this.render();
    }
  }

  private emitChange(): void {
    this.onChange(cloneLoadout(this.loadout));
  }

  private render(): void {
    const f = this.activeFaction;
    const cur = this.loadout[f];
    const palettes = f === 'order' ? ENFORCER_COLORS : RAT_COLORS;
    const selClass = f === 'order' ? 'selected' : 'selected-outlaw';

    const faceLabel = FACE_STYLES.find((x) => x.id === cur.faceStyle)?.label ?? cur.faceStyle;
    const headLabel = HEADGEAR_STYLES.find((x) => x.id === cur.headgear)?.label ?? cur.headgear;
    const outfitLabel = OUTFIT_STYLES.find((x) => x.id === cur.outfitStyle)?.label ?? cur.outfitStyle;
    const backLabel = BACK_GEAR.find((x) => x.id === cur.backGear)?.label ?? cur.backGear;
    const camoId: WeaponCamoId = cur.weaponCamo ?? 'matte';
    const camoLabel = WEAPON_CAMOS.find((x) => x.id === camoId)?.label ?? 'Matte Black';

    this.overlayEl.innerHTML = `
      <div class="pc-modal">
        <div class="pc-header">
          <div>
            <div class="pc-kicker">DUAL-FACTION OPERATOR STUDIO</div>
            <div class="pc-title">PLAYER CREATOR — ENFORCER &amp; RAT LOADOUTS</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="pc-status-badge ${this.signedIn ? 'pc-status-saved' : 'pc-status-guest'}">
              ${this.signedIn ? 'GOOGLE PROFILE SAVED' : 'GUEST SESSION (LOCAL ONLY)'}
            </span>
            <button class="re-btn" data-pc-close>CLOSE [K]</button>
          </div>
        </div>

        <div class="pc-tabs">
          <button class="pc-tab ${f === 'order' ? 'active-order' : ''}" data-pc-tab="order">
            ENFORCER (COP) CHARACTER
          </button>
          <button class="pc-tab ${f === 'outlaw' ? 'active-outlaw' : ''}" data-pc-tab="outlaw">
            RAT (OUTLAW) CHARACTER
          </button>
        </div>

        <div class="pc-body">
          <div class="pc-preview-col">
            <canvas class="pc-canvas" width="216" height="292"></canvas>
            <div class="pc-summary">
              <div><strong>${f === 'order' ? 'ENFORCER UNIT' : 'RAT OPERATIVE'}</strong></div>
              <div>${faceLabel} • ${headLabel}</div>
              <div>${outfitLabel} • ${backLabel}</div>
              <div>Weapon Camo: <strong>${camoLabel}</strong></div>
            </div>
          </div>

          <div class="pc-controls-col">
            <div>
              <div class="pc-section-label">FACE &amp; MASK STYLE (${FACE_STYLES.length})</div>
              <div class="pc-pill-grid">
                ${FACE_STYLES.map(
                  (opt) =>
                    `<button class="pc-pill ${cur.faceStyle === opt.id ? selClass : ''}" data-pc-face="${opt.id}">${opt.label}</button>`
                ).join('')}
              </div>
            </div>

            <div>
              <div class="pc-section-label">HEADGEAR (${HEADGEAR_STYLES.length})</div>
              <div class="pc-pill-grid">
                ${HEADGEAR_STYLES.map(
                  (opt) =>
                    `<button class="pc-pill ${cur.headgear === opt.id ? selClass : ''}" data-pc-head="${opt.id}">${opt.label}</button>`
                ).join('')}
              </div>
            </div>

            <div>
              <div class="pc-section-label">OUTFIT &amp; ARMOR RIG (${OUTFIT_STYLES.length})</div>
              <div class="pc-pill-grid">
                ${OUTFIT_STYLES.map(
                  (opt) =>
                    `<button class="pc-pill ${cur.outfitStyle === opt.id ? selClass : ''}" data-pc-outfit="${opt.id}">${opt.label}</button>`
                ).join('')}
              </div>
            </div>

            <div>
              <div class="pc-section-label">BACK GEAR (${BACK_GEAR.length})</div>
              <div class="pc-pill-grid">
                ${BACK_GEAR.map(
                  (opt) =>
                    `<button class="pc-pill ${cur.backGear === opt.id ? selClass : ''}" data-pc-back="${opt.id}">${opt.label}</button>`
                ).join('')}
              </div>
            </div>

            <div>
              <div class="pc-section-label">SKIN TONE (${SKIN_TONES.length})</div>
              <div class="pc-swatch-row">
                ${SKIN_TONES.map(
                  (st) =>
                    `<button class="pc-swatch ${cur.skinTone === st.hex ? 'selected' : ''}" title="${st.label}" style="background:${st.hex};" data-pc-skin="${st.hex}"></button>`
                ).join('')}
              </div>
            </div>

            <div>
              <div class="pc-section-label">${f === 'order' ? 'ENFORCER' : 'RAT'} COLOR PALETTE (${palettes.length})</div>
              <div class="pc-swatch-row">
                ${palettes
                  .map(
                    (pal) => `
                  <button class="pc-pal-btn ${cur.primaryColor === pal.primaryHex && cur.accentColor === pal.accentHex ? 'selected' : ''}"
                    data-pc-primary="${pal.primaryHex}" data-pc-accent="${pal.accentHex}">
                    <span class="pc-pal-chip" style="background:${pal.primaryHex};"></span>
                    <span class="pc-pal-chip" style="background:${pal.accentHex};"></span>
                    ${pal.label}
                  </button>`
                  )
                  .join('')}
              </div>
            </div>

            <div>
              <div class="pc-section-label">WEAPON CAMO FINISH (${WEAPON_CAMOS.length})</div>
              <div class="pc-swatch-row">
                ${WEAPON_CAMOS.map(
                  (camo) => `
                  <button class="pc-pal-btn ${camoId === camo.id ? 'selected' : ''}"
                    data-pc-camo="${camo.id}">
                    <span class="pc-pal-chip" style="background:${camo.bodyHex};"></span>
                    <span class="pc-pal-chip" style="background:${camo.accentHex};"></span>
                    ${camo.label}
                  </button>`
                ).join('')}
              </div>
            </div>
          </div>
        </div>

        <div class="pc-footer">
          <div class="pc-footer-left">
            <button class="re-btn" data-pc-random>RANDOMIZE ${f === 'order' ? 'ENFORCER' : 'RAT'}</button>
            <button class="re-btn" data-pc-random-both>RANDOMIZE BOTH</button>
          </div>
          <button class="re-btn primary" data-pc-done>DONE &amp; APPLY</button>
        </div>
      </div>
    `;

    // Wire events
    this.overlayEl.querySelector('[data-pc-close]')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onClose();
    });
    this.overlayEl.querySelector('[data-pc-done]')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onClose();
    });

    this.overlayEl.querySelectorAll('[data-pc-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = (btn as HTMLElement).dataset.pcTab as 'order' | 'outlaw';
        if (next && next !== this.activeFaction) {
          this.activeFaction = next;
          this.render();
        }
      });
    });

    this.overlayEl.querySelectorAll('[data-pc-face]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.loadout[this.activeFaction].faceStyle = (btn as HTMLElement).dataset.pcFace as FaceStyleId;
        this.emitChange();
        this.render();
      });
    });

    this.overlayEl.querySelectorAll('[data-pc-head]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.loadout[this.activeFaction].headgear = (btn as HTMLElement).dataset.pcHead as HeadgearStyleId;
        this.emitChange();
        this.render();
      });
    });

    this.overlayEl.querySelectorAll('[data-pc-outfit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.loadout[this.activeFaction].outfitStyle = (btn as HTMLElement).dataset.pcOutfit as OutfitStyleId;
        this.emitChange();
        this.render();
      });
    });

    this.overlayEl.querySelectorAll('[data-pc-back]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.loadout[this.activeFaction].backGear = (btn as HTMLElement).dataset.pcBack as BackGearId;
        this.emitChange();
        this.render();
      });
    });

    this.overlayEl.querySelectorAll('[data-pc-skin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.loadout[this.activeFaction].skinTone = (btn as HTMLElement).dataset.pcSkin ?? SKIN_TONES[2].hex;
        this.emitChange();
        this.render();
      });
    });

    this.overlayEl.querySelectorAll('[data-pc-primary]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = btn as HTMLElement;
        if (el.dataset.pcPrimary) this.loadout[this.activeFaction].primaryColor = el.dataset.pcPrimary;
        if (el.dataset.pcAccent) this.loadout[this.activeFaction].accentColor = el.dataset.pcAccent;
        this.emitChange();
        this.render();
      });
    });

    this.overlayEl.querySelectorAll('[data-pc-camo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const camo = (btn as HTMLElement).dataset.pcCamo as WeaponCamoId | undefined;
        if (camo) {
          this.loadout[this.activeFaction].weaponCamo = camo;
          this.emitChange();
          this.render();
        }
      });
    });

    this.overlayEl.querySelector('[data-pc-random]')?.addEventListener('click', () => {
      this.loadout[this.activeFaction] = randomizeCustomization(this.activeFaction);
      this.emitChange();
      this.render();
    });

    this.overlayEl.querySelector('[data-pc-random-both]')?.addEventListener('click', () => {
      this.loadout = {
        order: randomizeCustomization('order'),
        outlaw: randomizeCustomization('outlaw'),
      };
      this.emitChange();
      this.render();
    });

    const canvas = this.overlayEl.querySelector('.pc-canvas') as HTMLCanvasElement | null;
    if (canvas) {
      this.drawPortrait(canvas, cur, f);
    }
  }

  private drawPortrait(
    canvas: HTMLCanvasElement,
    c: PlayerCustomization,
    faction: 'order' | 'outlaw'
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;

    // Background tactical grid gradient
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, faction === 'order' ? '#0c1d3d' : '#2a0d12');
    bg.addColorStop(1, '#020617');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 18) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 18) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 1. Back gear silhouette behind shoulders
    if (c.backGear === 'radio_rig') {
      ctx.strokeStyle = c.accentColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx + 42, 175);
      ctx.lineTo(cx + 50, 42);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(cx + 28, 155, 22, 48);
    } else if (c.backGear === 'breach_ram') {
      ctx.save();
      ctx.translate(cx, 180);
      ctx.rotate(-0.55);
      ctx.fillStyle = '#475569';
      ctx.fillRect(-10, -82, 20, 140);
      ctx.fillStyle = c.accentColor;
      ctx.fillRect(-13, -86, 26, 20);
      ctx.restore();
    } else if (c.backGear === 'tac_pack') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(cx - 56, 154, 112, 82);
      ctx.fillStyle = c.accentColor;
      ctx.fillRect(cx - 56, 166, 112, 6);
    } else if (c.backGear === 'duffel_rig') {
      ctx.save();
      ctx.translate(cx, 198);
      ctx.rotate(-0.22);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-68, -22, 136, 44);
      ctx.fillStyle = c.accentColor;
      ctx.fillRect(-68, -4, 136, 8);
      ctx.restore();
    }

    // 2. Torso & Outfit
    ctx.fillStyle = c.primaryColor;
    ctx.beginPath();
    ctx.roundRect(cx - 54, 152, 108, 126, [22, 22, 6, 6]);
    ctx.fill();

    if (c.outfitStyle === 'heavy_swat' || c.outfitStyle === 'armored_rig') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(cx - 42, 166, 84, 86);
      ctx.fillStyle = c.primaryColor;
      ctx.fillRect(cx - 66, 156, 22, 34);
      ctx.fillRect(cx + 44, 156, 22, 34);
      ctx.fillStyle = c.accentColor;
      ctx.fillRect(cx - 32, 174, 64, 8);
    } else if (c.outfitStyle === 'plate_carrier' || c.outfitStyle === 'spec_ops') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(cx - 38, 168, 76, 74);
      ctx.fillStyle = '#475569';
      for (let i = -1; i <= 1; i++) {
        ctx.fillRect(cx + i * 22 - 8, 212, 16, 22);
      }
      ctx.fillStyle = c.accentColor;
      ctx.fillRect(cx - 28, 178, 56, 6);
    } else if (c.outfitStyle === 'heist_suit') {
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.roundRect(cx - 54, 152, 108, 126, [22, 22, 6, 6]);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(cx - 18, 154);
      ctx.lineTo(cx + 18, 154);
      ctx.lineTo(cx, 218);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c.accentColor;
      ctx.fillRect(cx - 5, 162, 10, 52);
    } else if (c.outfitStyle === 'street_hoodie' || c.outfitStyle === 'tracksuit') {
      ctx.fillStyle = c.accentColor;
      ctx.fillRect(cx - 54, 192, 108, 14);
      ctx.fillRect(cx - 50, 158, 7, 118);
      ctx.fillRect(cx + 43, 158, 7, 118);
    } else if (c.outfitStyle === 'trench_coat') {
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(cx - 58, 158, 116, 120);
      ctx.fillStyle = c.primaryColor;
      ctx.fillRect(cx - 20, 158, 40, 120);
    } else if (c.outfitStyle === 'patrol') {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(cx - 54, 232, 108, 14);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(cx - 32, 178, 14, 14);
    } else if (c.outfitStyle === 'undercover') {
      ctx.fillStyle = '#111827';
      ctx.fillRect(cx - 24, 154, 48, 122);
    }

    // 3. Neck & Head
    ctx.fillStyle = c.skinTone;
    ctx.fillRect(cx - 14, 134, 28, 24);

    if (c.headgear === 'hood') {
      ctx.fillStyle = c.primaryColor;
      ctx.beginPath();
      ctx.roundRect(cx - 46, 56, 92, 92, 26);
      ctx.fill();
    }

    ctx.fillStyle = c.skinTone;
    ctx.beginPath();
    ctx.roundRect(cx - 32, 68, 64, 74, 20);
    ctx.fill();

    // 4. Face Style
    const eyeY = 102;
    switch (c.faceStyle) {
      case 'visor':
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 32, eyeY - 10, 64, 20);
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 28, eyeY - 6, 56, 5);
        break;
      case 'goggles':
        ctx.fillStyle = '#111827';
        ctx.fillRect(cx - 34, eyeY - 6, 68, 12);
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 26, eyeY - 10, 22, 18);
        ctx.fillRect(cx + 4, eyeY - 10, 22, 18);
        break;
      case 'quad_nods':
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(cx - 32, eyeY - 16, 64, 10);
        for (const ox of [-24, -8, 8, 24]) {
          ctx.fillStyle = '#0f172a';
          ctx.beginPath();
          ctx.arc(cx + ox, eyeY - 2, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#4ade80';
          ctx.beginPath();
          ctx.arc(cx + ox, eyeY - 2, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'balaclava':
        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.roundRect(cx - 33, 68, 66, 75, 20);
        ctx.fill();
        ctx.fillStyle = c.skinTone;
        ctx.fillRect(cx - 22, eyeY - 7, 44, 14);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 14, eyeY - 3, 7, 6);
        ctx.fillRect(cx + 7, eyeY - 3, 7, 6);
        break;
      case 'gas_mask':
        ctx.fillStyle = '#1f2937';
        ctx.beginPath();
        ctx.roundRect(cx - 30, 86, 60, 56, 12);
        ctx.fill();
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(cx - 22, eyeY - 8, 18, 14);
        ctx.fillRect(cx + 4, eyeY - 8, 18, 14);
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(cx, 126, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#475569';
        ctx.fillRect(cx - 36, 116, 14, 18);
        ctx.fillRect(cx + 22, 116, 14, 18);
        break;
      case 'clown_mask':
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.roundRect(cx - 32, 70, 64, 72, 18);
        ctx.fill();
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 22, eyeY - 8, 14, 12);
        ctx.fillRect(cx + 8, eyeY - 8, 14, 12);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 18, eyeY - 4, 6, 5);
        ctx.fillRect(cx + 12, eyeY - 4, 6, 5);
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(cx, 114, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, 120, 14, 0.2, Math.PI - 0.2);
        ctx.stroke();
        break;
      case 'skull_mask':
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.roundRect(cx - 32, 70, 64, 72, 18);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 22, eyeY - 8, 16, 14);
        ctx.fillRect(cx + 6, eyeY - 8, 16, 14);
        ctx.fillRect(cx - 4, 112, 8, 8);
        for (let t = -16; t <= 12; t += 8) {
          ctx.fillRect(cx + t, 126, 4, 10);
        }
        break;
      case 'bandana':
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 16, eyeY - 3, 7, 6);
        ctx.fillRect(cx + 9, eyeY - 3, 7, 6);
        ctx.fillStyle = c.accentColor;
        ctx.beginPath();
        ctx.moveTo(cx - 32, 112);
        ctx.lineTo(cx + 32, 112);
        ctx.lineTo(cx, 146);
        ctx.closePath();
        ctx.fill();
        break;
      case 'aviators':
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.roundRect(cx - 28, eyeY - 7, 24, 16, 6);
        ctx.roundRect(cx + 4, eyeY - 7, 24, 16, 6);
        ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.fillRect(cx - 28, eyeY - 9, 56, 3);
        break;
      case 'scarred':
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 16, eyeY - 3, 7, 6);
        ctx.fillRect(cx + 9, eyeY - 3, 7, 6);
        ctx.strokeStyle = '#991b1b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx + 4, 86);
        ctx.lineTo(cx + 22, 126);
        ctx.stroke();
        break;
      case 'riot_shield':
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 16, eyeY - 3, 7, 6);
        ctx.fillRect(cx + 9, eyeY - 3, 7, 6);
        ctx.fillStyle = 'rgba(186, 230, 253, 0.45)';
        ctx.fillRect(cx - 36, 82, 72, 54);
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - 36, 82, 72, 54);
        break;
      case 'cyber_visor':
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 34, eyeY - 8, 68, 16);
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 32, eyeY - 3, 64, 6);
        break;
      case 'hockey_mask':
        ctx.fillStyle = '#f1f5f9';
        ctx.beginPath();
        ctx.roundRect(cx - 30, 70, 60, 72, 22);
        ctx.fill();
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(cx - 12, 78, 24, 6);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 20, eyeY - 6, 14, 10);
        ctx.fillRect(cx + 6, eyeY - 6, 14, 10);
        for (let vx = -10; vx <= 10; vx += 10) {
          ctx.fillRect(cx + vx - 2, 122, 4, 4);
        }
        break;
      case 'ballistic_mask':
        ctx.fillStyle = '#1f2937';
        ctx.beginPath();
        ctx.roundRect(cx - 32, 72, 64, 70, 14);
        ctx.fill();
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 22, eyeY - 5, 16, 6);
        ctx.fillRect(cx + 6, eyeY - 5, 16, 6);
        break;
    }

    // 5. Headgear
    switch (c.headgear) {
      case 'swat_helmet':
        ctx.fillStyle = '#1f2937';
        ctx.beginPath();
        ctx.arc(cx, 84, 38, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = c.primaryColor;
        ctx.fillRect(cx - 40, 80, 80, 9);
        break;
      case 'patrol_cap':
        ctx.fillStyle = c.primaryColor;
        ctx.fillRect(cx - 34, 58, 68, 24);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 38, 78, 76, 8);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(cx - 6, 65, 12, 9);
        break;
      case 'beanie':
        ctx.fillStyle = '#1f2937';
        ctx.beginPath();
        ctx.arc(cx, 80, 34, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 35, 76, 70, 9);
        break;
      case 'beret':
        ctx.save();
        ctx.translate(cx + 6, 68);
        ctx.rotate(-0.18);
        ctx.fillStyle = c.primaryColor;
        ctx.beginPath();
        ctx.roundRect(-38, -12, 76, 22, 10);
        ctx.fill();
        ctx.restore();
        break;
      case 'boonie':
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(cx - 52, 76, 104, 8);
        ctx.fillStyle = c.primaryColor;
        ctx.fillRect(cx - 30, 56, 60, 22);
        break;
      case 'mohawk':
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 8, 36, 16, 38);
        break;
      case 'headset':
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(cx, 96, 38, Math.PI, 0);
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(cx - 42, 88, 12, 26);
        ctx.fillRect(cx + 30, 88, 12, 26);
        break;
      case 'cowboy':
        ctx.fillStyle = '#78350f';
        ctx.fillRect(cx - 56, 74, 112, 9);
        ctx.fillStyle = '#92400e';
        ctx.fillRect(cx - 28, 46, 56, 30);
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 28, 68, 56, 6);
        break;
      case 'specops_dome':
        ctx.fillStyle = '#475569';
        ctx.beginPath();
        ctx.arc(cx, 82, 36, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = c.accentColor;
        ctx.fillRect(cx - 38, 76, 12, 8);
        ctx.fillRect(cx + 26, 76, 12, 8);
        break;
      case 'slick_hair':
        ctx.fillStyle = '#111827';
        ctx.beginPath();
        ctx.roundRect(cx - 33, 58, 66, 22, [14, 14, 2, 2]);
        ctx.fill();
        break;
      case 'hood':
      case 'clean':
        break;
    }

    // Live Weapon Camo Rifle Preview Strip above faction badge
    const camoSpec = WEAPON_CAMOS.find((x) => x.id === (c.weaponCamo ?? 'matte')) ?? WEAPON_CAMOS[0];
    const wy = h - 62;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(10, wy, w - 20, 28);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(10.5, wy + 0.5, w - 21, 27);

    // Stylized tactical rifle silhouette painted in selected weaponCamo
    const rx = cx - 44;
    const ry = wy + 10;
    // Stock
    ctx.fillStyle = camoSpec.bodyHex;
    ctx.fillRect(rx, ry + 2, 16, 8);
    // Receiver & handguard
    ctx.fillRect(rx + 15, ry, 44, 10);
    // Barrel & muzzle
    ctx.fillStyle = '#475569';
    ctx.fillRect(rx + 59, ry + 3, 24, 3);
    ctx.fillRect(rx + 81, ry + 2, 5, 5);
    // Magazine & grip
    ctx.fillStyle = camoSpec.accentHex;
    ctx.fillRect(rx + 36, ry + 10, 7, 7);
    ctx.fillRect(rx + 20, ry + 10, 5, 6);
    // Top rail / optic accent
    ctx.fillRect(rx + 23, ry - 4, 18, 4);
    ctx.fillRect(rx + 46, ry + 2, 12, 3);

    // Faction badge pill at bottom of portrait
    ctx.fillStyle = faction === 'order' ? 'rgba(29, 78, 216, 0.9)' : 'rgba(185, 28, 28, 0.9)';
    ctx.fillRect(10, h - 28, w - 20, 20);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(faction === 'order' ? 'ENFORCER • ORDER' : 'RAT • OUTLAW', cx, h - 14);
  }
}
