import { APP_CONFIG } from '../config/appConfig';
import type { AppSettings } from '../domain/types';
import { tr } from '../i18n/i18n';
import { isNativeAndroid, promptBiometricUnlock } from '../services/nativeBridge';
import { verifyPin } from '../services/securityService';
import { soundService } from '../services/soundService';
import {
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderTarjeta,
  setActivePetId,
} from './components/index';
import { escapeHtml } from './dom';

export function showPinLockScreen(settings: AppSettings): Promise<void> {
  setActivePetId(settings.petId);
  return new Promise((resolve) => {
    let entered = '';
    let errorMsg = '';

    const overlay = document.createElement('div');
    overlay.className = 'ra-lockscreen';

    const render = () => {
      const dots = entered.length > 0 ? '●'.repeat(entered.length) : '—';
      const showBioBtn = settings.biometricEnabled && isNativeAndroid();

      overlay.innerHTML = renderTarjeta({
        title: `${APP_CONFIG.APP_NAME}`,
        className: 'ra-modal',
        content: `
          ${renderGloboMichito({
            mood: 'dormido',
            text: errorMsg || tr('lock.prompt'),
            interactive: false,
          })}
          ${renderPanelHundido({
            white: true,
            className: 'ra-pin-dots',
            attrs: `aria-label="${escapeHtml(tr('lock.pinAria'))}"`,
            content: escapeHtml(dots),
          })}
          <div class="ra-keypad">
            ${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK']
              .map(
                (k) =>
                  `<button type="button" class="ra-btn ra-btn-secondary ra-key" data-pin-key="${k}">${k === 'BACK' ? '⌫' : k}</button>`,
              )
              .join('')}
          </div>
          ${renderBoton({ label: tr('lock.unlockBtn'), variant: 'primary', fullWidth: true, attrs: 'data-pin-submit' })}
          ${
            showBioBtn
              ? renderBoton({
                  label: tr('lock.biometricBtn'),
                  variant: 'secondary',
                  fullWidth: true,
                  attrs: 'data-pin-bio',
                })
              : ''
          }
        `,
      });

      overlay.querySelectorAll<HTMLButtonElement>('[data-pin-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          soundService.playClick();
          const k = btn.dataset.pinKey!;
          errorMsg = '';
          if (k === 'C') {
            entered = '';
          } else if (k === 'BACK') {
            entered = entered.slice(0, -1);
          } else if (entered.length < 6) {
            entered += k;
          }
          render();
        });
      });

      overlay.querySelector('[data-pin-submit]')?.addEventListener('click', async () => {
        const ok = await verifyPin(entered, settings.pinSalt, settings.pinHash);
        if (ok) {
          soundService.playSave();
          overlay.remove();
          resolve();
        } else {
          soundService.playAlert();
          entered = '';
          errorMsg = tr('lock.wrongPin');
          render();
        }
      });

      overlay.querySelector('[data-pin-bio]')?.addEventListener('click', async () => {
        const ok = await promptBiometricUnlock(APP_CONFIG.APP_NAME);
        if (ok) {
          overlay.remove();
          resolve();
        }
      });
    };

    document.body.appendChild(overlay);
    render();

    if (settings.biometricEnabled && isNativeAndroid()) {
      void promptBiometricUnlock(APP_CONFIG.APP_NAME).then((ok) => {
        if (ok) {
          overlay.remove();
          resolve();
        }
      });
    }
  });
}
