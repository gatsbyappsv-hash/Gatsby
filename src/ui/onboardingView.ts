/**
 * Guía de bienvenida con Michito guía turístico (sombrero salacot exclusivo de esta pantalla).
 * - Máximo 7 pasos; solo el paso de PIN es obligatorio.
 * - Reutiliza los flujos reales de PIN/biometría, periodo/idioma, Gmail (hasta 3 cuentas),
 *   Tarjetas/Cuentas y Metas.
 * - Guarda progreso en AppSettings para reanudar si cierran la app a medias.
 * - Animaciones ligeras solo con transform y opacity, respetando prefers-reduced-motion.
 */

import { appBackStack } from '../domain/backStack';
import {
  applyGmailAccountsToSettings,
  getConnectedGmailAccounts,
  MAX_CONNECTED_GMAIL_ACCOUNTS,
  upsertConnectedGmailAccount,
} from '../domain/gmailAccounts';
import {
  canAdvanceOnboardingStep,
  canSkipOnboardingStep,
  hasConfiguredPin,
  ONBOARDING_STEP_CARDS,
  ONBOARDING_STEP_DONE,
  ONBOARDING_STEP_GMAIL,
  ONBOARDING_STEP_GOALS,
  ONBOARDING_STEP_PIN,
  ONBOARDING_STEP_PREFS,
  ONBOARDING_STEP_WELCOME,
  ONBOARDING_TOTAL_STEPS,
} from '../domain/onboarding';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import { appSessionLock } from '../domain/sessionLock';
import type { LanguagePreference, PeriodMode } from '../domain/types';
import { getLanguagePreference, setLanguagePreference, tr } from '../i18n/i18n';
import { connectGmailAccount } from '../services/gmailAuthService';
import { checkBiometricAvailability, isNativeAndroid } from '../services/nativeBridge';
import { generateSalt, hashPin, isValidPinFormat } from '../services/securityService';
import { soundService } from '../services/soundService';
import { renderBoton, renderMichito, renderPanelHundido } from './components/index';
import { escapeHtml } from './dom';
import type { AppController } from './types';
import { renderAccountsView } from './views/accountsView';
import { renderGoalsView } from './views/goalsView';

export interface ShowOnboardingOptions {
  app: AppController;
  initialStep?: number;
  isReplay?: boolean;
  onComplete: () => Promise<void> | void;
}

const CONFETTI_PIECES = [
  { left: 8, delay: 0, color: '#FFC93C' },
  { left: 18, delay: 120, color: '#2F5BEA' },
  { left: 28, delay: 60, color: '#1F7A3E' },
  { left: 39, delay: 180, color: '#FFC93C' },
  { left: 50, delay: 40, color: '#2F5BEA' },
  { left: 61, delay: 150, color: '#B3261E' },
  { left: 72, delay: 80, color: '#FFC93C' },
  { left: 82, delay: 200, color: '#1F7A3E' },
  { left: 91, delay: 100, color: '#2F5BEA' },
];

export function showOnboardingGuide(options: ShowOnboardingOptions): () => void {
  const { app, isReplay = false } = options;
  let currentStep = options.initialStep ?? ONBOARDING_STEP_WELCOME;
  let slideDir: 'forward' | 'back' = 'forward';
  let pin1 = '';
  let pin2 = '';
  let pinError = '';
  let bioSupported = false;
  let gmailBusy = false;
  let gmailMsg = '';
  let closed = false;

  const releaseLockSuppression = appSessionLock.suppressLock('onboarding');

  const overlay = document.createElement('div');
  overlay.className = 'ra-onboarding-screen';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', tr('guide.title'));

  // Comprueba disponibilidad de biometría de forma asíncrona
  void checkBiometricAvailability().then((avail) => {
    bioSupported = avail;
    if (!closed && currentStep === ONBOARDING_STEP_PIN) {
      render();
    }
  });

  const persistProgress = async (step: number, completed = false) => {
    const fresh = await app.store.getSettings();
    await app.store.saveSettings({
      ...fresh,
      onboardingStep: step,
      onboardingCompleted: completed ? true : fresh.onboardingCompleted,
      onboardingOptionalPromptDismissed: completed ? true : fresh.onboardingOptionalPromptDismissed,
      updatedAt: getNowIsoElSalvador(),
    });
    await app.reloadAndRender();
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    appBackStack.remove('onboarding-guide');
    releaseLockSuppression();
    overlay.remove();
  };

  const goToStep = async (nextStep: number, dir: 'forward' | 'back') => {
    const snap = app.getSnapshot();
    const hasPin = hasConfiguredPin(snap.settings);
    if (dir === 'forward' && !canAdvanceOnboardingStep(currentStep, hasPin)) {
      pinError = tr('guide.pinRequiredMsg');
      soundService.playAlert();
      render();
      return;
    }
    slideDir = dir;
    currentStep = Math.max(0, Math.min(ONBOARDING_TOTAL_STEPS - 1, nextStep));
    if (!isReplay) {
      await persistProgress(currentStep, false);
    }
    render();
  };

  appBackStack.push({
    id: 'onboarding-guide',
    kind: 'onboarding',
    onBack: () => {
      if (currentStep > 0) {
        soundService.playClick();
        void goToStep(currentStep - 1, 'back');
        return true;
      }
      if (isReplay) {
        soundService.playClick();
        cleanup();
        return true;
      }
      // En el primer paso de una guía nueva: dejar que la pila minimice la app
      return false;
    },
  });

  const getStepSpeech = (step: number): string => {
    switch (step) {
      case ONBOARDING_STEP_WELCOME:
        return tr('guide.step1Speech');
      case ONBOARDING_STEP_PIN:
        return tr('guide.step2Speech');
      case ONBOARDING_STEP_PREFS:
        return tr('guide.step3Speech');
      case ONBOARDING_STEP_GMAIL:
        return tr('guide.step4Speech');
      case ONBOARDING_STEP_CARDS:
        return tr('guide.step5Speech');
      case ONBOARDING_STEP_GOALS:
        return tr('guide.step6Speech');
      default:
        return tr('guide.step7Speech');
    }
  };

  const getStepTitle = (step: number): string => {
    switch (step) {
      case ONBOARDING_STEP_WELCOME:
        return tr('guide.step1Title');
      case ONBOARDING_STEP_PIN:
        return tr('guide.step2Title');
      case ONBOARDING_STEP_PREFS:
        return tr('guide.step3Title');
      case ONBOARDING_STEP_GMAIL:
        return tr('guide.step4Title');
      case ONBOARDING_STEP_CARDS:
        return tr('guide.step5Title');
      case ONBOARDING_STEP_GOALS:
        return tr('guide.step6Title');
      default:
        return tr('guide.step7Title');
    }
  };

  const renderStepBody = (): string => {
    const snap = app.getSnapshot();
    const s = snap.settings;
    const hasPin = hasConfiguredPin(s);

    if (currentStep === ONBOARDING_STEP_WELCOME) {
      return `
        <div class="ra-guide-bullets">
          <div class="ra-guide-bullet">${escapeHtml(tr('guide.step1Point1'))}</div>
          <div class="ra-guide-bullet">${escapeHtml(tr('guide.step1Point2'))}</div>
          <div class="ra-guide-bullet">${escapeHtml(tr('guide.step1Point3'))}</div>
        </div>
      `;
    }

    if (currentStep === ONBOARDING_STEP_PIN) {
      if (hasPin) {
        return `
          ${renderPanelHundido({
            white: true,
            content: `
              <div style="display:flex;flex-direction:column;gap:10px">
                <strong>${escapeHtml(tr('guide.pinAlreadySet'))}</strong>
                ${
                  bioSupported && isNativeAndroid()
                    ? `
                      <label class="ra-checkbox-row">
                        <input type="checkbox" data-guide-bio ${s.biometricEnabled ? 'checked' : ''} />
                        <span>${escapeHtml(tr('guide.enableBiometric'))}</span>
                      </label>
                    `
                    : ''
                }
              </div>
            `,
          })}
        `;
      }

      return `
        ${pinError ? `<div class="ra-banner"><span>${escapeHtml(pinError)}</span></div>` : ''}
        <div class="ra-field">
          <label class="ra-label" for="guide-pin-1">${escapeHtml(tr('settings.newPin'))}</label>
          <input
            id="guide-pin-1"
            type="password"
            inputmode="numeric"
            maxlength="6"
            class="ra-input"
            value="${escapeHtml(pin1)}"
            placeholder="••••"
            data-guide-pin="1"
          />
        </div>
        <div class="ra-field">
          <label class="ra-label" for="guide-pin-2">${escapeHtml(tr('settings.confirmPin'))}</label>
          <input
            id="guide-pin-2"
            type="password"
            inputmode="numeric"
            maxlength="6"
            class="ra-input"
            value="${escapeHtml(pin2)}"
            placeholder="••••"
            data-guide-pin="2"
          />
        </div>
        <div class="ra-muted" style="font-size:12px">${escapeHtml(tr('guide.pinHint'))}</div>
        ${renderBoton({
          label: tr('guide.createPinBtn'),
          variant: 'primary',
          fullWidth: true,
          attrs: 'data-guide-save-pin',
        })}
      `;
    }

    if (currentStep === ONBOARDING_STEP_PREFS) {
      const langPref: LanguagePreference = s.language ?? getLanguagePreference();
      const periodMode: PeriodMode = s.periodMode === 'monthly' ? 'monthly' : 'biweekly';
      return `
        <div class="ra-field">
          <label class="ra-label" for="guide-lang">${escapeHtml(tr('settings.languageLabel'))}</label>
          <select id="guide-lang" class="ra-select" data-guide-lang>
            <option value="auto"${langPref === 'auto' ? ' selected' : ''}>${escapeHtml(tr('settings.langAuto'))}</option>
            <option value="es"${langPref === 'es' ? ' selected' : ''}>${escapeHtml(tr('settings.langEs'))}</option>
            <option value="en"${langPref === 'en' ? ' selected' : ''}>${escapeHtml(tr('settings.langEn'))}</option>
          </select>
        </div>
        <div class="ra-field">
          <label class="ra-label" for="guide-period">${escapeHtml(tr('period.modeLabel'))}</label>
          <select id="guide-period" class="ra-select" data-guide-period>
            <option value="biweekly"${periodMode === 'biweekly' ? ' selected' : ''}>${escapeHtml(tr('period.biweekly'))} (1 y 16)</option>
            <option value="monthly"${periodMode === 'monthly' ? ' selected' : ''}>${escapeHtml(tr('period.monthly'))} (1)</option>
          </select>
        </div>
        <div class="ra-muted" style="font-size:12px">${escapeHtml(tr('guide.step3Hint'))}</div>
      `;
    }

    if (currentStep === ONBOARDING_STEP_GMAIL) {
      const accounts = getConnectedGmailAccounts(s);
      const canAdd = accounts.length < MAX_CONNECTED_GMAIL_ACCOUNTS;
      return `
        <div class="ra-row-between">
          <span class="ra-muted">${escapeHtml(tr('settings.accountsLabel'))}</span>
          <span class="ra-tag">${escapeHtml(tr('settings.accountsCount', { current: accounts.length, max: MAX_CONNECTED_GMAIL_ACCOUNTS }))}</span>
        </div>
        ${
          accounts.length > 0
            ? `<div class="ra-hairline-list">${accounts
                .map(
                  (a) =>
                    `<div class="ra-list-row" style="cursor:default"><strong>${escapeHtml(a.email)}</strong><span class="ra-tag">${escapeHtml(tr('settings.connected'))}</span></div>`,
                )
                .join('')}</div>`
            : renderPanelHundido({
                white: true,
                content: `
                  <div class="ra-pixel-guide">
                    <div class="ra-pixel-guide-title">${escapeHtml(tr('settings.guideTitle'))}</div>
                    <div class="ra-pixel-guide-step">${escapeHtml(tr('settings.guideStep1'))}</div>
                    <div class="ra-pixel-guide-step">${escapeHtml(tr('settings.guideStep2'))}</div>
                    <div class="ra-pixel-guide-step">${escapeHtml(tr('settings.guideStep3'))}</div>
                  </div>
                `,
              })
        }
        ${gmailMsg ? `<div class="ra-banner"><span>${escapeHtml(gmailMsg)}</span></div>` : ''}
        ${
          canAdd
            ? renderBoton({
                label:
                  accounts.length === 0 ? tr('settings.connectGmail') : tr('settings.addAccount'),
                variant: 'secondary',
                fullWidth: true,
                disabled: gmailBusy,
                attrs: 'data-guide-connect-gmail',
              })
            : ''
        }
      `;
    }

    if (currentStep === ONBOARDING_STEP_CARDS) {
      return `<div class="ra-guide-embedded" data-guide-embed-cards></div>`;
    }

    if (currentStep === ONBOARDING_STEP_GOALS) {
      return `<div class="ra-guide-embedded" data-guide-embed-goals></div>`;
    }

    // Paso final (ONBOARDING_STEP_DONE) con confeti pixel CSS
    return `
      <div class="ra-pixel-confetti" aria-hidden="true">
        ${CONFETTI_PIECES.map(
          (p) =>
            `<span class="ra-confetti-sq" style="left:${p.left}%;background:${p.color};animation-delay:${p.delay}ms"></span>`,
        ).join('')}
      </div>
      <div class="ra-guide-done-note">${escapeHtml(tr('guide.step7Body'))}</div>
    `;
  };

  const render = () => {
    if (closed) return;
    const snap = app.getSnapshot();
    const hasPin = hasConfiguredPin(snap.settings);
    const isPinStepLocked = currentStep === ONBOARDING_STEP_PIN && !hasPin;
    const showSkip = canSkipOnboardingStep(currentStep);
    const isLast = currentStep === ONBOARDING_STEP_DONE;

    const primaryLabel = isLast
      ? tr('guide.enterSummary')
      : currentStep === ONBOARDING_STEP_WELCOME
        ? tr('guide.startBtn')
        : tr('guide.nextBtn');

    overlay.innerHTML = `
      <div class="ra-onboarding-shell">
        <div class="ra-onboarding-top">
          <div class="ra-onboarding-step-label" aria-live="polite">
            ${escapeHtml(tr('guide.stepCounter', { current: currentStep + 1, total: ONBOARDING_TOTAL_STEPS }))}
          </div>
          <div class="ra-onboarding-dots" aria-hidden="true">
            ${Array.from({ length: ONBOARDING_TOTAL_STEPS }, (_, idx) => {
              const cls =
                idx === currentStep ? ' is-active' : idx < currentStep ? ' is-done' : '';
              return `<span class="ra-onboarding-dot${cls}"></span>`;
            }).join('')}
          </div>
        </div>

        <div class="ra-onboarding-card is-enter-${slideDir}">
          <div class="ra-guide-hero">
            <div class="ra-guide-michito-bounce">
              ${renderMichito({ mood: 'contento', petId: 'michito', width: 80, height: 50, guide: true })}
            </div>
            <div class="ra-guide-bubble">
              <div class="ra-guide-title">${escapeHtml(getStepTitle(currentStep))}</div>
              <p class="ra-guide-speech">${escapeHtml(getStepSpeech(currentStep))}</p>
            </div>
          </div>

          <div class="ra-guide-body">
            ${renderStepBody()}
          </div>
        </div>

        <div class="ra-onboarding-footer">
          ${
            !isPinStepLocked
              ? renderBoton({
                  label: primaryLabel,
                  variant: 'primary',
                  fullWidth: true,
                  attrs: 'data-guide-next',
                })
              : ''
          }
          <div class="ra-onboarding-footer-secondary">
            ${
              currentStep > 0
                ? `<button type="button" class="ra-btn-ghost" data-guide-prev>${escapeHtml(tr('common.back'))}</button>`
                : isReplay
                  ? `<button type="button" class="ra-btn-ghost" data-guide-close>${escapeHtml(tr('common.close'))}</button>`
                  : '<span></span>'
            }
            ${
              showSkip
                ? `<button type="button" class="ra-btn-ghost" data-guide-skip>${escapeHtml(tr('guide.skipBtn'))}</button>`
                : '<span></span>'
            }
          </div>
        </div>
      </div>
    `;

    // Embeber pantallas reales de Tarjetas y Metas reutilizándolas sin duplicar lógica
    const cardsHost = overlay.querySelector<HTMLElement>('[data-guide-embed-cards]');
    if (cardsHost) {
      renderAccountsView(cardsHost, app);
    }
    const goalsHost = overlay.querySelector<HTMLElement>('[data-guide-embed-goals]');
    if (goalsHost) {
      renderGoalsView(goalsHost, app);
    }

    // Eventos del paso PIN
    overlay.querySelector<HTMLInputElement>('[data-guide-pin="1"]')?.addEventListener('input', (e) => {
      pin1 = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
      (e.target as HTMLInputElement).value = pin1;
    });
    overlay.querySelector<HTMLInputElement>('[data-guide-pin="2"]')?.addEventListener('input', (e) => {
      pin2 = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
      (e.target as HTMLInputElement).value = pin2;
    });

    overlay.querySelector('[data-guide-save-pin]')?.addEventListener('click', async () => {
      if (!isValidPinFormat(pin1)) {
        pinError = tr('guide.pinFormatErr');
        soundService.playAlert();
        render();
        return;
      }
      if (pin1 !== pin2) {
        pinError = tr('guide.pinMismatchErr');
        soundService.playAlert();
        render();
        return;
      }
      const salt = generateSalt();
      const hash = await hashPin(pin1, salt);
      const fresh = await app.store.getSettings();
      await app.store.saveSettings({
        ...fresh,
        pinEnabled: true,
        pinSalt: salt,
        pinHash: hash,
        pinFailedAttempts: 0,
        pinLockoutUntilMs: null,
        onboardingStep: ONBOARDING_STEP_PIN,
        updatedAt: getNowIsoElSalvador(),
      });
      pin1 = '';
      pin2 = '';
      pinError = '';
      soundService.playSave();
      await app.reloadAndRender();
      if (bioSupported && isNativeAndroid()) {
        // Quedarse en el paso para ofrecer huella opcional antes de avanzar
        render();
      } else {
        await goToStep(ONBOARDING_STEP_PREFS, 'forward');
      }
    });

    overlay
      .querySelector<HTMLInputElement>('[data-guide-bio]')
      ?.addEventListener('change', async (e) => {
        const checked = (e.target as HTMLInputElement).checked;
        const fresh = await app.store.getSettings();
        await app.store.saveSettings({
          ...fresh,
          biometricEnabled: checked,
          updatedAt: getNowIsoElSalvador(),
        });
        soundService.playClick();
        await app.reloadAndRender();
      });

    // Eventos del paso Preferencias (idioma y periodo)
    overlay
      .querySelector<HTMLSelectElement>('[data-guide-lang]')
      ?.addEventListener('change', async (e) => {
        const chosen = (e.target as HTMLSelectElement).value as LanguagePreference;
        setLanguagePreference(chosen);
        const fresh = await app.store.getSettings();
        await app.store.saveSettings({
          ...fresh,
          language: chosen,
          updatedAt: getNowIsoElSalvador(),
        });
        soundService.playClick();
        await app.reloadAndRender();
        render();
      });

    overlay
      .querySelector<HTMLSelectElement>('[data-guide-period]')
      ?.addEventListener('change', async (e) => {
        const chosen = (e.target as HTMLSelectElement).value as PeriodMode;
        const fresh = await app.store.getSettings();
        await app.store.saveSettings({
          ...fresh,
          periodMode: chosen,
          paydayStart1: fresh.paydayStart1 || 1,
          paydayStart2: fresh.paydayStart2 || 16,
          monthlyStartDay: fresh.monthlyStartDay || 1,
          updatedAt: getNowIsoElSalvador(),
        });
        soundService.playClick();
        await app.reloadAndRender();
      });

    // Eventos del paso Gmail
    overlay.querySelector('[data-guide-connect-gmail]')?.addEventListener('click', async () => {
      if (gmailBusy) return;
      gmailBusy = true;
      gmailMsg = '';
      render();
      try {
        const res = await connectGmailAccount();
        if (res.ok && res.data.email) {
          const fresh = await app.store.getSettings();
          const currentAccounts = getConnectedGmailAccounts(fresh);
          const nowIso = getNowIsoElSalvador();
          const upserted = upsertConnectedGmailAccount(currentAccounts, res.data.email, nowIso);
          if (upserted.ok) {
            await app.store.saveSettings(
              applyGmailAccountsToSettings(fresh, upserted.accounts, nowIso),
            );
            gmailMsg = tr('settings.connected');
            soundService.playSave();
            await app.reloadAndRender();
          }
        } else if (!res.ok) {
          gmailMsg = res.message;
          soundService.playAlert();
        }
      } finally {
        gmailBusy = false;
        render();
      }
    });

    // Navegación del pie
    overlay.querySelector('[data-guide-next]')?.addEventListener('click', async () => {
      soundService.playClick();
      if (isLast) {
        await persistProgress(ONBOARDING_STEP_DONE, true);
        cleanup();
        await options.onComplete();
      } else {
        await goToStep(currentStep + 1, 'forward');
      }
    });

    overlay.querySelector('[data-guide-skip]')?.addEventListener('click', async () => {
      soundService.playClick();
      await goToStep(currentStep + 1, 'forward');
    });

    overlay.querySelector('[data-guide-prev]')?.addEventListener('click', async () => {
      soundService.playClick();
      await goToStep(currentStep - 1, 'back');
    });

    overlay.querySelector('[data-guide-close]')?.addEventListener('click', () => {
      soundService.playClick();
      cleanup();
    });
  };

  document.body.appendChild(overlay);
  render();
  return cleanup;
}
