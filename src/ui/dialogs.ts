import { appBackStack } from '../domain/backStack';
import { tr } from '../i18n/i18n';
import { soundService } from '../services/soundService';
import { renderBoton } from './components/Boton';
import { escapeHtml } from './dom';
import { renderPixelIcon, type PixelIconName } from './icons';

let dialogSeq = 0;

export function showConfirmDialog(options: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  icon?: PixelIconName;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const layerId = `confirm-dialog-${++dialogSeq}`;
    const overlay = document.createElement('div');
    overlay.className = 'ra-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    overlay.innerHTML = `
      <div class="ra-modal">
        <div class="ra-modal-header">
          ${renderPixelIcon(options.icon ?? 'question', 20)}
          <h2 class="ra-card-title">${escapeHtml(options.title)}</h2>
        </div>
        <div class="ra-sunken ra-sunken-white">${escapeHtml(options.message)}</div>
        <div class="ra-modal-actions">
          ${renderBoton({
            label: options.cancelLabel ?? tr('common.cancel'),
            variant: 'secondary',
            attrs: 'data-dialog-cancel',
          })}
          ${renderBoton({
            label: options.confirmLabel ?? tr('common.ok'),
            variant: 'primary',
            attrs: 'data-dialog-ok',
          })}
        </div>
      </div>
    `;

    let closed = false;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finish(false);
      }
    };

    const removeBackLayer = appBackStack.push({
      id: layerId,
      kind: 'modal',
      onBack: () => finish(false),
    });

    const finish = (value: boolean) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown);
      removeBackLayer();
      soundService.playClick();
      overlay.remove();
      resolve(value);
    };

    overlay.querySelector('[data-dialog-ok]')?.addEventListener('click', () => finish(true));
    overlay.querySelector('[data-dialog-cancel]')?.addEventListener('click', () => finish(false));
    document.addEventListener('keydown', onKeyDown);

    document.body.appendChild(overlay);
  });
}

export function showAlertDialog(options: {
  title: string;
  message: string;
  okLabel?: string;
  icon?: PixelIconName;
}): Promise<void> {
  return new Promise((resolve) => {
    const layerId = `alert-dialog-${++dialogSeq}`;
    const overlay = document.createElement('div');
    overlay.className = 'ra-modal-overlay';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');

    overlay.innerHTML = `
      <div class="ra-modal">
        <div class="ra-modal-header">
          ${renderPixelIcon(options.icon ?? 'info', 20)}
          <h2 class="ra-card-title">${escapeHtml(options.title)}</h2>
        </div>
        <div class="ra-sunken ra-sunken-white">${escapeHtml(options.message)}</div>
        <div class="ra-modal-actions">
          ${renderBoton({
            label: options.okLabel ?? tr('common.ok'),
            variant: 'primary',
            attrs: 'data-dialog-ok',
          })}
        </div>
      </div>
    `;

    let closed = false;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        finish();
      }
    };

    const removeBackLayer = appBackStack.push({
      id: layerId,
      kind: 'modal',
      onBack: () => finish(),
    });

    const finish = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown);
      removeBackLayer();
      soundService.playClick();
      overlay.remove();
      resolve();
    };

    overlay.querySelector('[data-dialog-ok]')?.addEventListener('click', finish);
    document.addEventListener('keydown', onKeyDown);

    document.body.appendChild(overlay);
  });
}

export function showHourglassOverlay(message: string): () => void {
  const overlay = document.createElement('div');
  overlay.className = 'ra-modal-overlay';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');

  overlay.innerHTML = `
    <div class="ra-modal" style="max-width:280px">
      <div class="ra-row">
        <div class="ra-hourglass-spin">${renderPixelIcon('hourglass', 24)}</div>
        <div><strong>${escapeHtml(message)}</strong></div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  return () => overlay.remove();
}
