import { APP_CONFIG } from '../config/appConfig';
import { appBackStack } from '../domain/backStack';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import {
  formatCountdownMmSs,
  getPinLockoutRemainingMs,
  registerPinFailure,
  resetPinAttempts,
  type PinAttemptState,
} from '../domain/sessionLock';
import type { AppSettings } from '../domain/types';
import { tr } from '../i18n/i18n';
import type { IFinanceStore } from '../repositories/interfaces';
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

function readAttemptState(settings: AppSettings): PinAttemptState {
  return {
    failedAttempts: settings.pinFailedAttempts ?? 0,
    lockoutUntilMs: settings.pinLockoutUntilMs ?? null,
  };
}

async function persistAttemptState(
  store: IFinanceStore | undefined,
  state: PinAttemptState,
): Promise<void> {
  if (!store) return;
  try {
    const fresh = await store.getSettings();
    await store.saveSettings({
      ...fresh,
      pinFailedAttempts: state.failedAttempts,
      pinLockoutUntilMs: state.lockoutUntilMs,
      updatedAt: getNowIsoElSalvador(),
    });
  } catch {
    // Silencioso si el store no está disponible
  }
}

let activeLockOverlay: HTMLElement | null = null;

export function isPinLockScreenOpen(): boolean {
  return activeLockOverlay !== null;
}

export function showPinLockScreen(
  settings: AppSettings,
  options?: { store?: IFinanceStore; appRoot?: HTMLElement | null },
): Promise<void> {
  if (activeLockOverlay) {
    return Promise.resolve();
  }

  setActivePetId(settings.petId);
  const appRoot = options?.appRoot ?? null;
  const previousDisplay = appRoot ? appRoot.style.display : '';
  if (appRoot) {
    // Oculta por completo los datos financieros del DOM visible mientras esté bloqueada
    appRoot.style.display = 'none';
    appRoot.setAttribute('aria-hidden', 'true');
  }

  return new Promise((resolve) => {
    let entered = '';
    let errorMsg = '';
    let attemptState = readAttemptState(settings);
    let lockoutTimer: number | null = null;
    let unlocked = false;

    const overlay = document.createElement('div');
    overlay.className = 'ra-lockscreen';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', tr('lock.pinAria'));
    activeLockOverlay = overlay;

    const removeBackLayer = appBackStack.push({
      id: 'pin-lockscreen',
      kind: 'lock',
    });

    const finishUnlock = () => {
      if (unlocked) return;
      unlocked = true;
      if (lockoutTimer !== null) {
        window.clearInterval(lockoutTimer);
        lockoutTimer = null;
      }
      removeBackLayer();
      overlay.remove();
      if (activeLockOverlay === overlay) {
        activeLockOverlay = null;
      }
      if (appRoot) {
        appRoot.style.display = previousDisplay;
        appRoot.removeAttribute('aria-hidden');
      }
      resolve();
    };

    const ensureLockoutTick = () => {
      const rem = getPinLockoutRemainingMs(attemptState, Date.now());
      if (rem > 0 && lockoutTimer === null) {
        lockoutTimer = window.setInterval(() => {
          const left = getPinLockoutRemainingMs(attemptState, Date.now());
          if (left <= 0 && lockoutTimer !== null) {
            window.clearInterval(lockoutTimer);
            lockoutTimer = null;
          }
          render();
        }, 500);
      }
    };

    const render = () => {
      if (unlocked) return;
      const remMs = getPinLockoutRemainingMs(attemptState, Date.now());
      const isLockedOut = remMs > 0;
      const remSec = Math.ceil(remMs / 1000);
      const dots = entered.length > 0 ? '●'.repeat(entered.length) : '—';
      const showBioBtn = settings.biometricEnabled && isNativeAndroid() && !isLockedOut;

      const bubbleText = isLockedOut
        ? tr('lock.lockoutMsg', { time: formatCountdownMmSs(remSec) })
        : errorMsg || tr('lock.prompt');

      overlay.innerHTML = renderTarjeta({
        title: `${APP_CONFIG.APP_NAME}`,
        className: 'ra-modal',
        content: `
          ${renderGloboMichito({
            mood: isLockedOut ? 'preocupado' : 'dormido',
            text: bubbleText,
            interactive: false,
            alert: isLockedOut,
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
                  `<button type="button" class="ra-btn ra-btn-secondary ra-key" data-pin-key="${k}"${isLockedOut ? ' disabled' : ''}>${k === 'BACK' ? '⌫' : k}</button>`,
              )
              .join('')}
          </div>
          ${renderBoton({
            label: tr('lock.unlockBtn'),
            variant: 'primary',
            fullWidth: true,
            disabled: isLockedOut || entered.length < 4,
            attrs: 'data-pin-submit',
          })}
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
          if (getPinLockoutRemainingMs(attemptState, Date.now()) > 0) return;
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
        if (getPinLockoutRemainingMs(attemptState, Date.now()) > 0) {
          render();
          return;
        }
        const ok = await verifyPin(entered, settings.pinSalt, settings.pinHash);
        if (ok) {
          attemptState = resetPinAttempts();
          await persistAttemptState(options?.store, attemptState);
          soundService.playSave();
          finishUnlock();
        } else {
          soundService.playAlert();
          entered = '';
          attemptState = registerPinFailure(attemptState, Date.now());
          await persistAttemptState(options?.store, attemptState);
          errorMsg = tr('lock.wrongPin');
          ensureLockoutTick();
          render();
        }
      });

      overlay.querySelector('[data-pin-bio]')?.addEventListener('click', async () => {
        if (getPinLockoutRemainingMs(attemptState, Date.now()) > 0) return;
        const ok = await promptBiometricUnlock(APP_CONFIG.APP_NAME);
        if (ok) {
          attemptState = resetPinAttempts();
          await persistAttemptState(options?.store, attemptState);
          finishUnlock();
        }
      });
    };

    document.body.appendChild(overlay);
    ensureLockoutTick();
    render();

    if (
      settings.biometricEnabled &&
      isNativeAndroid() &&
      getPinLockoutRemainingMs(attemptState, Date.now()) === 0
    ) {
      void promptBiometricUnlock(APP_CONFIG.APP_NAME).then(async (ok) => {
        if (ok) {
          attemptState = resetPinAttempts();
          await persistAttemptState(options?.store, attemptState);
          finishUnlock();
        }
      });
    }
  });
}

/**
 * Modal que exige el PIN actual (nunca biometría) antes de una acción sensible
 * como desactivar la biometría. Aplica el mismo límite de 5 intentos.
 */
export function showVerifyCurrentPinDialog(params: {
  title: string;
  message: string;
  settings: AppSettings;
  store: IFinanceStore;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let pinValue = '';
    let errorMsg = '';
    let attemptState = readAttemptState(params.settings);
    let closed = false;
    let lockoutTimer: number | null = null;

    const overlay = document.createElement('div');
    overlay.className = 'ra-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const finish = (ok: boolean) => {
      if (closed) return;
      closed = true;
      if (lockoutTimer !== null) {
        window.clearInterval(lockoutTimer);
        lockoutTimer = null;
      }
      removeBackLayer();
      overlay.remove();
      resolve(ok);
    };

    const removeBackLayer = appBackStack.push({
      id: 'verify-current-pin-modal',
      kind: 'modal',
      onBack: () => finish(false),
    });

    const ensureTimer = () => {
      if (getPinLockoutRemainingMs(attemptState, Date.now()) > 0 && lockoutTimer === null) {
        lockoutTimer = window.setInterval(() => {
          if (getPinLockoutRemainingMs(attemptState, Date.now()) <= 0 && lockoutTimer !== null) {
            window.clearInterval(lockoutTimer);
            lockoutTimer = null;
          }
          render();
        }, 500);
      }
    };

    const render = () => {
      if (closed) return;
      const remMs = getPinLockoutRemainingMs(attemptState, Date.now());
      const isLockedOut = remMs > 0;
      const bannerText = isLockedOut
        ? tr('lock.lockoutMsg', { time: formatCountdownMmSs(Math.ceil(remMs / 1000)) })
        : errorMsg;

      overlay.innerHTML = `
        <div class="ra-modal">
          <h2 class="ra-card-title">${escapeHtml(params.title)}</h2>
          <p class="ra-muted">${escapeHtml(params.message)}</p>
          ${bannerText ? `<div class="ra-banner"><span>${escapeHtml(bannerText)}</span></div>` : ''}
          <div class="ra-field">
            <label class="ra-label" for="verify-cur-pin">${escapeHtml(tr('settings.currentPin'))}</label>
            <input
              id="verify-cur-pin"
              type="password"
              inputmode="numeric"
              maxlength="6"
              class="ra-input"
              value="${escapeHtml(pinValue)}"
              ${isLockedOut ? 'disabled' : ''}
              data-verify-pin-input
            />
          </div>
          <div class="ra-modal-actions">
            ${renderBoton({ label: tr('common.cancel'), variant: 'secondary', attrs: 'data-verify-cancel' })}
            ${renderBoton({
              label: tr('common.ok'),
              variant: 'primary',
              disabled: isLockedOut,
              attrs: 'data-verify-ok',
            })}
          </div>
        </div>
      `;

      const inp = overlay.querySelector<HTMLInputElement>('[data-verify-pin-input]');
      inp?.addEventListener('input', (e) => {
        pinValue = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
        (e.target as HTMLInputElement).value = pinValue;
      });
      if (!isLockedOut) inp?.focus();

      overlay.querySelector('[data-verify-cancel]')?.addEventListener('click', () => {
        soundService.playClick();
        finish(false);
      });

      overlay.querySelector('[data-verify-ok]')?.addEventListener('click', async () => {
        if (getPinLockoutRemainingMs(attemptState, Date.now()) > 0) {
          render();
          return;
        }
        const ok = await verifyPin(pinValue, params.settings.pinSalt, params.settings.pinHash);
        if (ok) {
          attemptState = resetPinAttempts();
          await persistAttemptState(params.store, attemptState);
          soundService.playSave();
          finish(true);
        } else {
          soundService.playAlert();
          pinValue = '';
          attemptState = registerPinFailure(attemptState, Date.now());
          await persistAttemptState(params.store, attemptState);
          errorMsg = tr('settings.wrongCurrentPin');
          ensureTimer();
          render();
        }
      });
    };

    document.body.appendChild(overlay);
    ensureTimer();
    render();
  });
}
