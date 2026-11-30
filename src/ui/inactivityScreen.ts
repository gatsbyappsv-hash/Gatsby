/**
 * Pantalla completa de aviso de inactividad (identidad Gatsby Retro Azul).
 * - Michito en su variante "dormido" + reloj pixel art + cuenta regresiva 00:30 basada en deadline.
 * - Botón principal "Extender sesión" y secundario "Bloquear app".
 * - Pasa por la pila de capas del atrás ('inactivity'): el gesto atrás no hace nada.
 */

import { APP_CONFIG } from '../config/appConfig';
import { appBackStack } from '../domain/backStack';
import { formatCountdownMmSs } from '../domain/sessionLock';
import { tr } from '../i18n/i18n';
import { soundService } from '../services/soundService';
import { renderBoton, renderMichito, getActivePetId } from './components/index';
import { escapeHtml } from './dom';

export type InactivityScreenAction = 'extend' | 'lock';

export interface InactivityScreenOptions {
  getRemainingSeconds: () => number;
  onExtend: () => void;
  onLockAndMinimize: () => void;
}

/**
 * Reloj pixel art 24x24 con identidad Gatsby (azul Retro #2F5BEA + dorado #FFC93C).
 */
export function renderPixelClockSvg(size = 72): string {
  return `
    <svg
      width="${size}"
      height="${size}"
      viewBox="0 0 24 24"
      shape-rendering="crispEdges"
      role="img"
      aria-hidden="true"
      style="display:block;flex-shrink:0"
    >
      <rect x="7" y="2" width="10" height="2" fill="#111111"/>
      <rect x="5" y="4" width="2" height="2" fill="#111111"/>
      <rect x="17" y="4" width="2" height="2" fill="#111111"/>
      <rect x="3" y="6" width="2" height="12" fill="#111111"/>
      <rect x="19" y="6" width="2" height="12" fill="#111111"/>
      <rect x="5" y="18" width="2" height="2" fill="#111111"/>
      <rect x="17" y="18" width="2" height="2" fill="#111111"/>
      <rect x="7" y="20" width="10" height="2" fill="#111111"/>

      <rect x="7" y="4" width="10" height="16" fill="#FFFFFF"/>
      <rect x="5" y="6" width="14" height="12" fill="#FFFFFF"/>

      <rect x="8" y="4" width="8" height="2" fill="#FFC93C"/>
      <rect x="6" y="6" width="2" height="12" fill="#FFC93C"/>
      <rect x="16" y="6" width="2" height="10" fill="#FFC93C"/>
      <rect x="8" y="18" width="6" height="2" fill="#FFC93C"/>

      <rect x="11" y="7" width="2" height="6" fill="#2F5BEA"/>
      <rect x="13" y="11" width="4" height="2" fill="#2F5BEA"/>
      <rect x="11" y="11" width="2" height="2" fill="#111111"/>

      <rect x="3" y="2" width="2" height="2" fill="#2F5BEA"/>
      <rect x="19" y="2" width="2" height="2" fill="#2F5BEA"/>
    </svg>
  `.trim();
}

export class InactivityWarningOverlay {
  private overlay: HTMLElement | null = null;
  private countdownEl: HTMLElement | null = null;
  private tickTimer: number | null = null;
  private removeBackLayer: (() => void) | null = null;
  private resolved = false;

  show(options: InactivityScreenOptions): void {
    this.hide();
    this.resolved = false;

    const overlay = document.createElement('div');
    overlay.className = 'ra-inactivity-screen';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', tr('inactivity.title'));

    const initialSec = Math.max(0, options.getRemainingSeconds());
    overlay.innerHTML = `
      <div class="ra-inactivity-card">
        <div class="ra-inactivity-brand">${escapeHtml(APP_CONFIG.APP_NAME.toUpperCase())}</div>

        <div class="ra-inactivity-visual">
          ${renderMichito({ mood: 'dormido', petId: getActivePetId(), width: 80, height: 50 })}
          ${renderPixelClockSvg(68)}
        </div>

        <div
          class="ra-inactivity-countdown"
          data-inactivity-countdown
          aria-live="off"
        >${escapeHtml(formatCountdownMmSs(initialSec))}</div>

        <h2 class="ra-inactivity-title">${escapeHtml(tr('inactivity.title'))}</h2>
        <p class="ra-inactivity-subtitle">${escapeHtml(tr('inactivity.subtitle'))}</p>

        <div class="ra-inactivity-actions">
          ${renderBoton({
            label: tr('inactivity.extendBtn'),
            variant: 'primary',
            fullWidth: true,
            attrs: 'data-inactivity-extend',
          })}
          ${renderBoton({
            label: tr('inactivity.lockBtn'),
            variant: 'secondary',
            fullWidth: true,
            attrs: 'data-inactivity-lock',
          })}
        </div>
      </div>
    `;

    this.overlay = overlay;
    this.countdownEl = overlay.querySelector('[data-inactivity-countdown]');
    this.removeBackLayer = appBackStack.push({
      id: 'inactivity-warning',
      kind: 'inactivity',
    });

    overlay.querySelector('[data-inactivity-extend]')?.addEventListener('click', () => {
      if (this.resolved) return;
      this.resolved = true;
      soundService.playClick();
      this.hide();
      options.onExtend();
    });

    overlay.querySelector('[data-inactivity-lock]')?.addEventListener('click', () => {
      if (this.resolved) return;
      this.resolved = true;
      soundService.playClick();
      this.hide();
      options.onLockAndMinimize();
    });

    document.body.appendChild(overlay);

    const updateCountdown = () => {
      if (this.resolved || !this.countdownEl) return;
      const sec = options.getRemainingSeconds();
      this.countdownEl.textContent = formatCountdownMmSs(sec);
      if (sec <= 0) {
        this.resolved = true;
        this.hide();
        options.onLockAndMinimize();
      }
    };

    this.tickTimer = window.setInterval(updateCountdown, 250);
  }

  isOpen(): boolean {
    return this.overlay !== null;
  }

  hide(): void {
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.removeBackLayer) {
      this.removeBackLayer();
      this.removeBackLayer = null;
    }
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
      this.countdownEl = null;
    }
  }
}
