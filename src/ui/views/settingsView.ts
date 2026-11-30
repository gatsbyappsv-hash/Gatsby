import { APP_CONFIG } from '../../config/appConfig';
import {
  applyGmailAccountsToSettings,
  getConnectedGmailAccounts,
  MAX_CONNECTED_GMAIL_ACCOUNTS,
  removeConnectedGmailAccount,
  upsertConnectedGmailAccount,
} from '../../domain/gmailAccounts';
import {
  getNowIsoElSalvador,
  normalizePaydayConfig,
} from '../../domain/payPeriod';
import {
  appSessionLock,
  formatCountdownMmSs,
  getPinLockoutRemainingMs,
} from '../../domain/sessionLock';
import type {
  LanguagePreference,
  MailSyncDiagnosticReport,
  PeriodMode,
} from '../../domain/types';
import {
  formatDateForLocale,
  getLanguagePreference,
  setLanguagePreference,
  tr,
} from '../../i18n/i18n';
import { checkForAppUpdate } from '../../services/appUpdateService';
import {
  buildTransactionsCsv,
  exportJsonBackupFromStore,
  importJsonBackupToStore,
} from '../../services/backupService';
import {
  connectGmailAccount,
  disconnectGmailAccount,
} from '../../services/gmailAuthService';
import { manualRefreshBankEmails } from '../../services/gmailSyncService';
import {
  applyHideInRecents,
  checkBiometricAvailability,
  isNativeAndroid,
} from '../../services/nativeBridge';
import { validateAndBuildPinChange } from '../../services/securityService';
import { soundService } from '../../services/soundService';
import { renderBoton, renderPanelHundido, renderTarjeta } from '../components/index';
import { showAlertDialog, showConfirmDialog, showHourglassOverlay } from '../dialogs';
import { downloadTextFile, escapeHtml } from '../dom';
import { showVerifyCurrentPinDialog } from '../lockScreen';
import type { AppController } from '../types';
import { showAppUpdatePrompt } from '../updateModal';
import { clearSummaryRefreshNotice } from './summaryView';

let pinFormOpen = false;
let pinCurrentValue = '';
let pinValue1 = '';
let pinValue2 = '';
let pinErrorMsg = '';
let gmailStatusMsg = '';

export function openPinChangeFormForDev(): void {
  pinFormOpen = true;
  pinCurrentValue = '';
  pinValue1 = '';
  pinValue2 = '';
  pinErrorMsg = '';
}
let isSyncingGmail = false;
let isCheckingUpdate = false;
let updateStatusMsg = '';
let shareStatusMsg = '';
let settingsMoreOpen = false;
let mailDiagnosticsOpen = false;

let periodDraftKey = '';
let periodModeDraft: PeriodMode = 'biweekly';
let periodStart1Draft = '1';
let periodStart2Draft = '16';
let periodMonthlyStartDraft = '1';

const DISCARD_REASON_LABELS: Record<string, string> = {
  remitente: 'Remitente',
  sin_monto: 'Sin monto',
  sin_comercio: 'Sin comercio',
  sin_fecha: 'Sin fecha',
  sin_ultimos4: 'Sin últimos 4',
  estado_no_aprobado: 'Estado no aprobado',
  baja_confianza: 'Baja confianza',
};

function renderMailDiagnosticsHtml(report: MailSyncDiagnosticReport | null | undefined): string {
  if (!report || report.entries.length === 0) {
    return renderPanelHundido({
      white: true,
      content: `<div class="ra-muted">${escapeHtml(tr('settings.diagnosticsEmpty'))}</div>`,
    });
  }

  return renderPanelHundido({
    white: true,
    content: `
      <div class="ra-muted" style="margin-bottom:8px">${escapeHtml(tr('settings.diagnosticsLast'))} ${escapeHtml(formatDateForLocale(report.updatedAt))}</div>
      <div class="ra-list">
        ${report.entries
          .map((entry) => {
            const reasonsList = Object.entries(entry.reasons)
              .filter(([, count]) => typeof count === 'number' && count > 0)
              .map(([key, count]) => `${DISCARD_REASON_LABELS[key] ?? key}: ${count}`)
              .join(' · ');
            const ign = entry.ignored;
            const ignPromo = ign?.promo ?? 0;
            const ignLogin = (ign?.login ?? 0) + (ign?.security ?? 0);
            const ignSpam = ign?.spam ?? 0;
            const ignTotal = ignPromo + ignLogin + ignSpam + (ign?.other ?? 0);
            return `
              <div class="ra-list-row" style="flex-direction:column;align-items:stretch;gap:4px;cursor:default">
                <div class="ra-row-between">
                  <strong>${escapeHtml(tr('settings.diagnosticsAccount', { index: entry.accountIndex, bank: entry.bankName }))}</strong>
                </div>
                <div class="ra-muted">
                  ${escapeHtml(tr('settings.diagnosticsCounts', { found: entry.found, parsed: entry.parsed, discarded: entry.discarded }))}
                </div>
                ${
                  ignTotal > 0
                    ? `<div class="ra-muted">${escapeHtml(tr('settings.diagnosticsIgnored', { promo: ignPromo, login: ignLogin, spam: ignSpam }))}</div>`
                    : ''
                }
                ${reasonsList ? `<div class="ra-muted">${escapeHtml(reasonsList)}</div>` : ''}
              </div>
            `;
          })
          .join('')}
      </div>
    `,
  });
}

export function renderSettingsView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const s = snap.settings;

  const pKey = `${s.periodMode ?? 'biweekly'}|${s.paydayStart1}|${s.paydayStart2}|${s.monthlyStartDay ?? 1}`;
  if (periodDraftKey !== pKey) {
    periodDraftKey = pKey;
    periodModeDraft = s.periodMode === 'monthly' ? 'monthly' : 'biweekly';
    periodStart1Draft = String(s.paydayStart1);
    periodStart2Draft = String(s.paydayStart2);
    periodMonthlyStartDraft = String(s.monthlyStartDay ?? 1);
  }

  const gmailAccounts = getConnectedGmailAccounts(s);
  const canAddMoreAccounts = gmailAccounts.length < MAX_CONNECTED_GMAIL_ACCOUNTS;
  const lastBackupLabel = s.lastBackupAt ? formatDateForLocale(s.lastBackupAt) : tr('common.never');
  const activeBanksCount = snap.bankCatalog.filter((b) => b.enabled).length;
  const currentLangPref: LanguagePreference = s.language ?? getLanguagePreference();

  let debugDiscoverBtnHtml = '';
  if (import.meta.env.DEV || import.meta.env.MODE === 'debug') {
    debugDiscoverBtnHtml = renderBoton({
      label: tr('screen.descubrir_remitentes'),
      variant: 'secondary',
      fullWidth: true,
      attrs: 'data-action="open-discover"',
    });
  }

  const gmailGuideHtml = renderPanelHundido({
    white: true,
    content: `
      <div class="ra-pixel-guide">
        <div class="ra-pixel-guide-title">${escapeHtml(tr('settings.guideTitle'))}</div>
        <div class="ra-pixel-guide-step">${escapeHtml(tr('settings.guideStep1'))}</div>
        <div class="ra-pixel-guide-step">${escapeHtml(tr('settings.guideStep2'))}</div>
        <div class="ra-pixel-guide-step">${escapeHtml(tr('settings.guideStep3'))}</div>
        <div class="ra-muted" style="font-size:12px;margin-top:4px">${escapeHtml(tr('settings.localPromise'))}</div>
      </div>
    `,
  });

  const accountsListHtml =
    gmailAccounts.length === 0
      ? gmailGuideHtml
      : `
        <div class="ra-hairline-list">
          ${gmailAccounts
            .map((acc) => {
              const needsReconnect = acc.status === 'needs_reconnect';
              return `
                <div class="ra-list-row" style="flex-direction:column;align-items:stretch;gap:8px;cursor:default">
                  <div class="ra-row-between">
                    <div style="min-width:0;flex:1;font-weight:600;word-break:break-all">
                      ${escapeHtml(acc.email)}
                    </div>
                    <span class="ra-tag${needsReconnect ? ' ra-tag-alert' : ''}">
                      ${escapeHtml(needsReconnect ? tr('settings.reconnect') : tr('settings.connected'))}
                    </span>
                  </div>
                  <div class="ra-row-between">
                    ${
                      needsReconnect
                        ? renderBoton({
                            label: tr('settings.reconnect'),
                            variant: 'secondary',
                            attrs: `data-reconnect-gmail="${escapeHtml(acc.email)}"`,
                          })
                        : '<span></span>'
                    }
                    <button
                      type="button"
                      class="ra-btn-ghost ra-btn-danger-ghost"
                      data-disconnect-gmail="${escapeHtml(acc.email)}"
                    >${escapeHtml(tr('settings.disconnect'))}</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  container.innerHTML = `
    ${renderTarjeta({
      eyebrow: tr('settings.gmailSection'),
      attrs: 'data-section="gmail-auth"',
      content: `
        <div class="ra-row-between">
          <span class="ra-muted">${escapeHtml(tr('settings.accountsLabel'))}</span>
          <span class="ra-tag">${escapeHtml(tr('settings.accountsCount', { current: gmailAccounts.length, max: MAX_CONNECTED_GMAIL_ACCOUNTS }))}</span>
        </div>

        ${accountsListHtml}

        ${gmailStatusMsg ? `<div class="ra-banner"><span>${escapeHtml(gmailStatusMsg)}</span></div>` : ''}

        ${
          gmailAccounts.length === 0
            ? renderBoton({
                label: tr('settings.connectGmail'),
                variant: 'primary',
                fullWidth: true,
                attrs: 'data-action="connect-gmail"',
              })
            : `
              ${renderBoton({
                label: isSyncingGmail ? tr('common.updating') : tr('common.refresh'),
                variant: 'primary',
                fullWidth: true,
                disabled: isSyncingGmail,
                attrs: `data-action="sync-gmail-now"${isSyncingGmail ? ' aria-busy="true"' : ''}`,
              })}
              ${
                canAddMoreAccounts
                  ? renderBoton({
                      label: tr('settings.addAccount'),
                      variant: 'secondary',
                      fullWidth: true,
                      attrs: 'data-action="connect-gmail"',
                    })
                  : ''
              }
            `
        }

        ${renderBoton({
          label: tr('settings.yourBanks', { count: activeBanksCount }),
          variant: 'secondary',
          fullWidth: true,
          attrs: 'data-action="open-banks"',
        })}

        <a
          href="${escapeHtml(APP_CONFIG.PRIVACY_URL)}"
          target="_blank"
          rel="noopener noreferrer"
          style="color:var(--ra-btn-bg);font-weight:600;text-decoration:underline;display:inline-flex;align-items:center;min-height:44px"
        >${escapeHtml(tr('settings.privacyPolicy'))}</a>
      `,
    })}

    ${renderTarjeta({
      eyebrow: tr('settings.preferencesSection'),
      content: `
        <div class="ra-field">
          <label class="ra-label" for="pref-language">${escapeHtml(tr('settings.languageLabel'))}</label>
          <select id="pref-language" class="ra-select" data-setting="language">
            <option value="auto"${currentLangPref === 'auto' ? ' selected' : ''}>${escapeHtml(tr('settings.langAuto'))}</option>
            <option value="es"${currentLangPref === 'es' ? ' selected' : ''}>${escapeHtml(tr('settings.langEs'))}</option>
            <option value="en"${currentLangPref === 'en' ? ' selected' : ''}>${escapeHtml(tr('settings.langEn'))}</option>
          </select>
        </div>

        <label class="ra-checkbox-row">
          <input type="checkbox" data-setting="soundsEnabled" ${s.soundsEnabled ? 'checked' : ''} />
          <span>${escapeHtml(tr('settings.sounds'))}</span>
        </label>
        <label class="ra-checkbox-row">
          <input type="checkbox" data-setting="hideInRecents" ${s.hideInRecents ? 'checked' : ''} />
          <span>${escapeHtml(tr('settings.hideRecents'))}</span>
        </label>
        <label class="ra-checkbox-row">
          <input type="checkbox" data-setting="backupReminderEnabled" ${s.backupReminderEnabled ? 'checked' : ''} />
          <span>${escapeHtml(tr('settings.backupReminder'))}</span>
        </label>

        ${renderBoton({
          label: tr('settings.shareApp'),
          variant: 'secondary',
          fullWidth: true,
          attrs: 'data-action="share-gatsby"',
        })}
        ${shareStatusMsg ? `<div class="ra-muted">${escapeHtml(shareStatusMsg)}</div>` : ''}

        ${renderBoton({
          label: isCheckingUpdate ? tr('settings.checkingUpdate') : tr('settings.checkUpdate'),
          variant: 'secondary',
          fullWidth: true,
          disabled: isCheckingUpdate,
          attrs: 'data-action="check-app-update"',
        })}
        ${updateStatusMsg ? `<div class="ra-muted">${escapeHtml(updateStatusMsg)}</div>` : ''}

        ${renderBoton({
          label: tr('settings.replayGuide'),
          variant: 'secondary',
          fullWidth: true,
          attrs: 'data-action="replay-guide"',
        })}

        ${renderBoton({
          label: tr('settings.feedback'),
          variant: 'secondary',
          fullWidth: true,
          attrs: 'data-action="open-feedback"',
        })}

        <details class="ra-disclosure" data-settings-more${settingsMoreOpen ? ' open' : ''}>
          <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
          <div class="ra-disclosure-body">
            ${renderPanelHundido({
              white: true,
              content: `
                <div style="display:flex;flex-direction:column;gap:10px">
                  <div class="ra-field">
                    <label class="ra-label" for="cfg-period-mode">${escapeHtml(tr('period.modeLabel'))}</label>
                    <select id="cfg-period-mode" class="ra-select" data-cfg-period="mode">
                      <option value="biweekly"${periodModeDraft === 'biweekly' ? ' selected' : ''}>${escapeHtml(tr('period.biweekly'))}</option>
                      <option value="monthly"${periodModeDraft === 'monthly' ? ' selected' : ''}>${escapeHtml(tr('period.monthly'))}</option>
                    </select>
                  </div>
                  ${
                    periodModeDraft === 'monthly'
                      ? `
                        <div class="ra-field">
                          <label class="ra-label" for="cfg-m-start">${escapeHtml(tr('period.monthlyStart'))}</label>
                          <input id="cfg-m-start" type="number" min="1" max="31" class="ra-input" value="${escapeHtml(periodMonthlyStartDraft)}" data-cfg-period="monthlyStart" />
                        </div>
                      `
                      : `
                        <div class="ra-grid-2">
                          <div class="ra-field">
                            <label class="ra-label" for="cfg-p1">${escapeHtml(tr('period.start1'))}</label>
                            <input id="cfg-p1" type="number" min="1" max="31" class="ra-input" value="${escapeHtml(periodStart1Draft)}" data-cfg-period="start1" />
                          </div>
                          <div class="ra-field">
                            <label class="ra-label" for="cfg-p2">${escapeHtml(tr('period.start2'))}</label>
                            <input id="cfg-p2" type="number" min="1" max="31" class="ra-input" value="${escapeHtml(periodStart2Draft)}" data-cfg-period="start2" />
                          </div>
                        </div>
                      `
                  }
                  ${renderBoton({
                    label: tr('period.save'),
                    variant: 'secondary',
                    fullWidth: true,
                    attrs: 'data-action="save-period-config"',
                  })}
                </div>
              `,
            })}

            <div class="ra-hairline-list">
              <div class="ra-list-row" style="cursor:default">
                <span class="ra-muted">${escapeHtml(tr('settings.appLabel'))}</span>
                <strong>${escapeHtml(APP_CONFIG.APP_NAME)} v${escapeHtml(APP_CONFIG.APP_VERSION)}</strong>
              </div>
              <div class="ra-list-row" style="cursor:default">
                <span class="ra-muted">${escapeHtml(tr('settings.currencyLabel'))}</span>
                <strong>${escapeHtml(tr('settings.currencyValue'))}</strong>
              </div>
              <div class="ra-list-row" style="cursor:default">
                <span class="ra-muted">${escapeHtml(tr('settings.timezoneLabel'))}</span>
                <strong>${escapeHtml(s.timezone)}</strong>
              </div>
            </div>

            ${renderBoton({
              label: mailDiagnosticsOpen ? tr('settings.diagnosticsHide') : tr('settings.diagnosticsShow'),
              variant: 'secondary',
              fullWidth: true,
              attrs: 'data-action="toggle-mail-diagnostics"',
            })}

            ${mailDiagnosticsOpen ? renderMailDiagnosticsHtml(s.lastMailDiagnostics) : ''}

            ${debugDiscoverBtnHtml}

            <button
              type="button"
              class="ra-btn-ghost ra-btn-danger-ghost"
              style="width:100%"
              data-action="wipe-all"
            >${escapeHtml(tr('settings.wipeAll'))}</button>
          </div>
        </details>
      `,
    })}

    ${renderTarjeta({
      eyebrow: tr('settings.backupsSection'),
      content: `
        <div class="ra-muted">${escapeHtml(tr('settings.lastBackup'))} <strong>${escapeHtml(lastBackupLabel)}</strong></div>
        ${renderBoton({ label: tr('settings.exportBackup'), variant: 'secondary', fullWidth: true, attrs: 'data-action="export-json"' })}
        ${renderBoton({ label: tr('settings.importBackup'), variant: 'secondary', fullWidth: true, attrs: 'data-action="import-json-trigger"' })}
        <input type="file" accept=".json,application/json" style="display:none" data-action="import-json-file" />
        ${renderBoton({ label: tr('settings.exportActivity'), variant: 'secondary', fullWidth: true, attrs: 'data-action="export-csv"' })}
      `,
    })}

    ${renderTarjeta({
      eyebrow: tr('settings.securitySection'),
      content: `
        <div class="ra-row-between">
          <span>${escapeHtml(tr('settings.pinLabel'))} <strong>${escapeHtml(s.pinEnabled ? tr('common.active') : tr('common.inactive'))}</strong></span>
          ${renderBoton({
            label: s.pinEnabled ? tr('settings.changePin') : tr('settings.enablePin'),
            variant: 'secondary',
            attrs: 'data-action="toggle-pin-form"',
          })}
        </div>

        ${
          s.pinEnabled
            ? `<div class="ra-muted" style="font-size:12px">${escapeHtml(tr('settings.pinMandatoryNote'))}</div>`
            : ''
        }

        ${
          pinFormOpen
            ? (() => {
                const remMs = getPinLockoutRemainingMs(
                  {
                    failedAttempts: s.pinFailedAttempts ?? 0,
                    lockoutUntilMs: s.pinLockoutUntilMs ?? null,
                  },
                  Date.now(),
                );
                const isLockedOut = remMs > 0;
                const bannerText = isLockedOut
                  ? tr('lock.lockoutMsg', { time: formatCountdownMmSs(Math.ceil(remMs / 1000)) })
                  : pinErrorMsg;
                return renderPanelHundido({
                  content: `
                    <div style="display:flex;flex-direction:column;gap:10px">
                      ${bannerText ? `<div class="ra-banner"><span>${escapeHtml(bannerText)}</span></div>` : ''}
                      ${
                        s.pinEnabled && s.pinHash
                          ? `
                            <div class="ra-field">
                              <label class="ra-label" for="pin-cur">${escapeHtml(tr('settings.currentPin'))}</label>
                              <input id="pin-cur" type="password" inputmode="numeric" maxlength="6" class="ra-input" value="${escapeHtml(pinCurrentValue)}" placeholder="••••" ${isLockedOut ? 'disabled' : ''} data-pin="cur" />
                            </div>
                          `
                          : ''
                      }
                      <div class="ra-field">
                        <label class="ra-label" for="pin-1">${escapeHtml(tr('settings.newPin'))}</label>
                        <input id="pin-1" type="password" inputmode="numeric" maxlength="6" class="ra-input" value="${escapeHtml(pinValue1)}" placeholder="••••" ${isLockedOut ? 'disabled' : ''} data-pin="p1" />
                      </div>
                      <div class="ra-field">
                        <label class="ra-label" for="pin-2">${escapeHtml(tr('settings.confirmPin'))}</label>
                        <input id="pin-2" type="password" inputmode="numeric" maxlength="6" class="ra-input" value="${escapeHtml(pinValue2)}" placeholder="••••" ${isLockedOut ? 'disabled' : ''} data-pin="p2" />
                      </div>
                      <div class="ra-row">
                        <div style="flex:1">
                          ${renderBoton({ label: tr('settings.savePin'), variant: 'primary', fullWidth: true, disabled: isLockedOut, attrs: 'data-action="save-pin"' })}
                        </div>
                        <button type="button" class="ra-btn-ghost" data-action="cancel-pin">${escapeHtml(tr('common.cancel'))}</button>
                      </div>
                    </div>
                  `,
                });
              })()
            : ''
        }

        <label class="ra-checkbox-row">
          <input type="checkbox" data-setting="biometricEnabled" ${s.biometricEnabled ? 'checked' : ''} ${!s.pinEnabled ? 'disabled' : ''} />
          <span>${escapeHtml(tr('settings.biometric'))}</span>
        </label>
      `,
    })}
  `;

  // --- Idioma (cambio instantáneo sin reiniciar) ---
  container
    .querySelector<HTMLSelectElement>('[data-setting="language"]')
    ?.addEventListener('change', async (e) => {
      const chosen = (e.target as HTMLSelectElement).value as LanguagePreference;
      setLanguagePreference(chosen);
      await app.store.saveSettings({
        ...s,
        language: chosen,
        updatedAt: getNowIsoElSalvador(),
      });
      soundService.playClick();
      await app.reloadAndRender();
    });

  // --- Compartir Gatsby ---
  container.querySelector('[data-action="share-gatsby"]')?.addEventListener('click', async () => {
    soundService.playClick();
    shareStatusMsg = '';
    const shareData = {
      title: tr('settings.shareTitle'),
      text: tr('settings.shareText'),
      url: APP_CONFIG.DOWNLOAD_PAGE_URL,
    };
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share(shareData);
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${shareData.text} ${shareData.url}`);
        shareStatusMsg = tr('settings.shareCopied');
      } else {
        shareStatusMsg = APP_CONFIG.DOWNLOAD_PAGE_URL;
      }
    } catch {
      // Cancelado por el usuario
    }
    renderSettingsView(container, app);
  });

  // --- Periodo en Más opciones ---
  container
    .querySelector<HTMLSelectElement>('[data-cfg-period="mode"]')
    ?.addEventListener('change', (e) => {
      periodModeDraft = (e.target as HTMLSelectElement).value === 'monthly' ? 'monthly' : 'biweekly';
      settingsMoreOpen = true;
      renderSettingsView(container, app);
    });

  container
    .querySelector<HTMLInputElement>('[data-cfg-period="start1"]')
    ?.addEventListener('input', (e) => {
      periodStart1Draft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-cfg-period="start2"]')
    ?.addEventListener('input', (e) => {
      periodStart2Draft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-cfg-period="monthlyStart"]')
    ?.addEventListener('input', (e) => {
      periodMonthlyStartDraft = (e.target as HTMLInputElement).value;
    });

  container.querySelector('[data-action="save-period-config"]')?.addEventListener('click', async () => {
    const nowIso = getNowIsoElSalvador();
    if (periodModeDraft === 'biweekly') {
      const s1 = Number.parseInt(periodStart1Draft, 10);
      const s2 = Number.parseInt(periodStart2Draft, 10);
      if (Number.isNaN(s1) || Number.isNaN(s2) || s1 < 1 || s1 > 31 || s2 < 1 || s2 > 31 || s1 === s2) {
        soundService.playAlert();
        await showAlertDialog({
          title: tr('budget.invalidAmountTitle'),
          message: tr('period.invalidBiweekly'),
          icon: 'warning',
        });
        return;
      }
      const norm = normalizePaydayConfig(s1, s2);
      await app.store.saveSettings({
        ...s,
        periodMode: 'biweekly',
        paydayStart1: norm.start1,
        paydayStart2: norm.start2,
        updatedAt: nowIso,
      });
    } else {
      const m1 = Number.parseInt(periodMonthlyStartDraft, 10);
      if (Number.isNaN(m1) || m1 < 1 || m1 > 31) {
        soundService.playAlert();
        await showAlertDialog({
          title: tr('budget.invalidAmountTitle'),
          message: tr('period.invalidMonthly'),
          icon: 'warning',
        });
        return;
      }
      await app.store.saveSettings({
        ...s,
        periodMode: 'monthly',
        monthlyStartDay: m1,
        updatedAt: nowIso,
      });
    }
    periodDraftKey = '';
    soundService.playSave();
    await app.reloadAndRender();
    await showAlertDialog({
      title: tr('period.savedTitle'),
      message: tr('period.savedMsg'),
      icon: 'info',
    });
  });

  container.querySelector<HTMLDetailsElement>('[data-settings-more]')?.addEventListener('toggle', (e) => {
    settingsMoreOpen = (e.currentTarget as HTMLDetailsElement).open;
  });

  container.querySelector('[data-action="toggle-mail-diagnostics"]')?.addEventListener('click', () => {
    soundService.playClick();
    mailDiagnosticsOpen = !mailDiagnosticsOpen;
    settingsMoreOpen = true;
    renderSettingsView(container, app);
  });

  container.querySelector('[data-action="open-banks"]')?.addEventListener('click', () => {
    soundService.playClick();
    app.openWindow('bancos');
  });

  container.querySelector('[data-action="open-feedback"]')?.addEventListener('click', () => {
    soundService.playClick();
    app.openWindow('comentarios');
  });

  container.querySelector('[data-action="check-app-update"]')?.addEventListener('click', async () => {
    soundService.playClick();
    isCheckingUpdate = true;
    updateStatusMsg = '';
    renderSettingsView(container, app);

    try {
      const outcome = await checkForAppUpdate({ force: true });
      if (outcome.status === 'update_available') {
        updateStatusMsg = `v${outcome.manifest.versionName}`;
        showAppUpdatePrompt({
          manifest: outcome.manifest,
          requirement: outcome.requirement,
          store: app.store,
        });
      } else if (outcome.status === 'up_to_date') {
        updateStatusMsg = tr('settings.upToDate', { version: outcome.installed.versionName });
      } else if (outcome.status === 'unavailable') {
        updateStatusMsg = outcome.reason;
      }
    } finally {
      isCheckingUpdate = false;
      renderSettingsView(container, app);
    }
  });

  if (import.meta.env.DEV || import.meta.env.MODE === 'debug') {
    container.querySelector('[data-action="open-discover"]')?.addEventListener('click', () => {
      soundService.playClick();
      app.openWindow('descubrir_remitentes');
    });
  }

  const handleConnectAccount = async (targetEmail?: string): Promise<void> => {
    soundService.playClick();
    gmailStatusMsg = '';
    const outcome = await connectGmailAccount(targetEmail ? { email: targetEmail } : undefined);
    if (!outcome.ok) {
      soundService.playAlert();
      gmailStatusMsg = outcome.message;
      renderSettingsView(container, app);
      return;
    }

    const resolvedEmail = outcome.data.email?.trim().toLowerCase() || targetEmail?.trim().toLowerCase();
    if (!resolvedEmail) {
      soundService.playAlert();
      gmailStatusMsg = tr('gmail.errGeneric');
      renderSettingsView(container, app);
      return;
    }

    const currentSettings = await app.store.getSettings();
    const currentList = getConnectedGmailAccounts(currentSettings);
    const nowIso = getNowIsoElSalvador();
    const upsert = upsertConnectedGmailAccount(currentList, resolvedEmail, nowIso, 'connected');

    if (!upsert.ok) {
      soundService.playAlert();
      gmailStatusMsg = tr('gmail.errGeneric');
      renderSettingsView(container, app);
      return;
    }

    await app.store.saveSettings(
      applyGmailAccountsToSettings(currentSettings, upsert.accounts, nowIso),
    );
    clearSummaryRefreshNotice();
    gmailStatusMsg = upsert.wasDuplicate
      ? tr('gmail.reconnectedOk', { email: resolvedEmail })
      : tr('gmail.connectedOk', { email: resolvedEmail });
    soundService.playSave();
    await app.reloadAndRender();
  };

  container.querySelector('[data-action="connect-gmail"]')?.addEventListener('click', () => {
    void handleConnectAccount(undefined);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-reconnect-gmail]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const email = btn.dataset.reconnectGmail;
      if (email) {
        void handleConnectAccount(email);
      }
    });
  });

  container.querySelector('[data-action="sync-gmail-now"]')?.addEventListener('click', async () => {
    soundService.playClick();
    isSyncingGmail = true;
    gmailStatusMsg = '';
    renderSettingsView(container, app);

    const res = await manualRefreshBankEmails(app.store);
    isSyncingGmail = false;

    if (!res.ok) {
      soundService.playAlert();
      gmailStatusMsg = res.errorMessage ?? tr('gmail.errGeneric');
      await app.reloadAndRender();
      return;
    }

    if (res.skippedNoSenders) {
      gmailStatusMsg = tr('summary.noBanksEnabled');
    } else {
      const parts: string[] = [];
      if (res.accountsSummary && res.accountsFailed > 0) {
        parts.push(res.accountsSummary);
      }
      if (res.addedTransactions > 0) {
        parts.push(tr('summary.addedFromMail', { count: res.addedTransactions }));
      }
      if (res.updatedStatements > 0) {
        parts.push(tr('summary.updatedStatements', { count: res.updatedStatements }));
      }
      gmailStatusMsg = parts.length > 0 ? parts.join(' ') : tr('summary.noNewEmails');
    }
    soundService.playSave();
    await app.reloadAndRender();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-disconnect-gmail]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const email = btn.dataset.disconnectGmail;
      if (!email) return;

      const ok = await showConfirmDialog({
        title: tr('settings.disconnectTitle'),
        message: tr('settings.disconnectMsg', { email }),
        confirmLabel: tr('settings.disconnect'),
        cancelLabel: tr('common.cancel'),
        icon: 'question',
      });
      if (!ok) return;

      await disconnectGmailAccount({ email });
      const currentSettings = await app.store.getSettings();
      const remaining = removeConnectedGmailAccount(
        getConnectedGmailAccounts(currentSettings),
        email,
      );
      await app.store.saveSettings(
        applyGmailAccountsToSettings(currentSettings, remaining, getNowIsoElSalvador()),
      );

      const deleteDetected = await showConfirmDialog({
        title: tr('settings.deleteDetectedTitle'),
        message: tr('settings.deleteDetectedMsg', { email }),
        confirmLabel: tr('settings.deleteDetectedConfirm'),
        cancelLabel: tr('settings.deleteDetectedKeep'),
        icon: 'warning',
      });

      if (deleteDetected) {
        await app.store.deleteDetectedEmailTransactions(email);
      }
      gmailStatusMsg = '';
      soundService.playClick();
      await app.reloadAndRender();
    });
  });

  container
    .querySelector<HTMLInputElement>('[data-setting="soundsEnabled"]')
    ?.addEventListener('change', async (e) => {
      const enabled = (e.target as HTMLInputElement).checked;
      soundService.setEnabled(enabled);
      await app.store.saveSettings({
        ...s,
        soundsEnabled: enabled,
        updatedAt: getNowIsoElSalvador(),
      });
      if (enabled) soundService.playClick();
      await app.reloadAndRender();
    });

  container
    .querySelector<HTMLInputElement>('[data-setting="hideInRecents"]')
    ?.addEventListener('change', async (e) => {
      const enabled = (e.target as HTMLInputElement).checked;
      await app.store.saveSettings({
        ...s,
        hideInRecents: enabled,
        updatedAt: getNowIsoElSalvador(),
      });
      await applyHideInRecents(enabled);
      soundService.playClick();
      await app.reloadAndRender();
    });

  container
    .querySelector<HTMLInputElement>('[data-setting="backupReminderEnabled"]')
    ?.addEventListener('change', async (e) => {
      const enabled = (e.target as HTMLInputElement).checked;
      await app.store.saveSettings({
        ...s,
        backupReminderEnabled: enabled,
        updatedAt: getNowIsoElSalvador(),
      });
      soundService.playClick();
      await app.reloadAndRender();
    });

  container.querySelector('[data-action="replay-guide"]')?.addEventListener('click', () => {
    soundService.playClick();
    app.openOnboardingGuide({ initialStep: 0, isReplay: true });
  });

  container
    .querySelector<HTMLInputElement>('[data-setting="biometricEnabled"]')
    ?.addEventListener('change', async (e) => {
      const chk = e.target as HTMLInputElement;
      if (chk.checked) {
        if (!isNativeAndroid()) {
          chk.checked = false;
          await showAlertDialog({
            title: tr('settings.securitySection'),
            message: tr('gmail.errNotAndroid'),
            icon: 'info',
          });
          return;
        }
        const available = await checkBiometricAvailability();
        if (!available) {
          chk.checked = false;
          await showAlertDialog({
            title: tr('settings.securitySection'),
            message: tr('settings.biometric'),
            icon: 'warning',
          });
          return;
        }
      } else if (s.pinEnabled && s.pinHash) {
        // Desactivar biometría exige confirmar el PIN actual (nunca biometría)
        const verified = await showVerifyCurrentPinDialog({
          title: tr('settings.biometric'),
          message: tr('settings.confirmPinToDisableBio'),
          settings: s,
          store: app.store,
        });
        if (!verified) {
          chk.checked = true;
          await app.reloadAndRender();
          return;
        }
      }
      const fresh = await app.store.getSettings();
      await app.store.saveSettings({
        ...fresh,
        biometricEnabled: chk.checked,
        updatedAt: getNowIsoElSalvador(),
      });
      soundService.playClick();
      await app.reloadAndRender();
    });

  container.querySelector('[data-action="toggle-pin-form"]')?.addEventListener('click', () => {
    soundService.playClick();
    pinFormOpen = !pinFormOpen;
    pinCurrentValue = '';
    pinValue1 = '';
    pinValue2 = '';
    pinErrorMsg = '';
    renderSettingsView(container, app);
  });

  container.querySelector('[data-action="cancel-pin"]')?.addEventListener('click', () => {
    soundService.playClick();
    pinFormOpen = false;
    pinCurrentValue = '';
    pinValue1 = '';
    pinValue2 = '';
    pinErrorMsg = '';
    renderSettingsView(container, app);
  });

  container.querySelector<HTMLInputElement>('[data-pin="cur"]')?.addEventListener('input', (e) => {
    pinCurrentValue = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
    (e.target as HTMLInputElement).value = pinCurrentValue;
  });
  container.querySelector<HTMLInputElement>('[data-pin="p1"]')?.addEventListener('input', (e) => {
    pinValue1 = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
    (e.target as HTMLInputElement).value = pinValue1;
  });
  container.querySelector<HTMLInputElement>('[data-pin="p2"]')?.addEventListener('input', (e) => {
    pinValue2 = (e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
    (e.target as HTMLInputElement).value = pinValue2;
  });

  container.querySelector('[data-action="save-pin"]')?.addEventListener('click', async () => {
    const fresh = await app.store.getSettings();
    const hasExisting = Boolean(fresh.pinEnabled && fresh.pinHash && fresh.pinSalt);
    const result = await validateAndBuildPinChange({
      hasExistingPin: hasExisting,
      currentSalt: fresh.pinSalt,
      currentHash: fresh.pinHash,
      currentPinInput: pinCurrentValue,
      newPinInput: pinValue1,
      confirmPinInput: pinValue2,
      attemptState: {
        failedAttempts: fresh.pinFailedAttempts ?? 0,
        lockoutUntilMs: fresh.pinLockoutUntilMs ?? null,
      },
      nowMs: Date.now(),
    });

    if (!result.ok) {
      soundService.playAlert();
      await app.store.saveSettings({
        ...fresh,
        pinFailedAttempts: result.attemptState.failedAttempts,
        pinLockoutUntilMs: result.attemptState.lockoutUntilMs,
        updatedAt: getNowIsoElSalvador(),
      });
      if (result.code === 'LOCKED_OUT') {
        pinErrorMsg = tr('lock.lockoutMsg', {
          time: formatCountdownMmSs(Math.ceil((result.remainingLockoutMs ?? 0) / 1000)),
        });
      } else if (result.code === 'WRONG_CURRENT_PIN') {
        pinCurrentValue = '';
        pinErrorMsg =
          result.remainingLockoutMs && result.remainingLockoutMs > 0
            ? tr('lock.lockoutMsg', {
                time: formatCountdownMmSs(Math.ceil(result.remainingLockoutMs / 1000)),
              })
            : tr('settings.wrongCurrentPin');
      } else if (result.code === 'SAME_AS_CURRENT') {
        pinValue1 = '';
        pinValue2 = '';
        pinErrorMsg = tr('settings.pinSameAsCurrent');
      } else if (result.code === 'INVALID_FORMAT') {
        pinErrorMsg = tr('guide.pinFormatErr');
      } else {
        pinErrorMsg = tr('guide.pinMismatchErr');
      }
      await app.reloadAndRender();
      return;
    }

    await app.store.saveSettings({
      ...fresh,
      pinEnabled: true,
      pinSalt: result.pinSalt,
      pinHash: result.pinHash,
      pinFailedAttempts: 0,
      pinLockoutUntilMs: null,
      updatedAt: getNowIsoElSalvador(),
    });
    pinFormOpen = false;
    pinCurrentValue = '';
    pinValue1 = '';
    pinValue2 = '';
    pinErrorMsg = '';
    soundService.playSave();
    await app.reloadAndRender();
    await showAlertDialog({
      title: tr('settings.securitySection'),
      message: tr('settings.pinUpdatedMsg'),
      icon: 'info',
    });
  });

  container.querySelector('[data-action="export-json"]')?.addEventListener('click', async () => {
    const hideLoader = showHourglassOverlay(tr('common.loading'));
    try {
      const json = await exportJsonBackupFromStore(app.store);
      const stamp = getNowIsoElSalvador().slice(0, 10);
      downloadTextFile(
        `respaldo-${APP_CONFIG.APP_NAME.toLowerCase()}-${stamp}.json`,
        json,
        'application/json;charset=utf-8',
      );
      soundService.playSave();
      await app.reloadAndRender();
    } finally {
      hideLoader();
    }
  });

  let releaseFilePickerLock: (() => void) | null = null;
  const clearFilePickerLock = () => {
    if (releaseFilePickerLock) {
      releaseFilePickerLock();
      releaseFilePickerLock = null;
    }
  };

  const fileInput = container.querySelector<HTMLInputElement>('[data-action="import-json-file"]');
  container.querySelector('[data-action="import-json-trigger"]')?.addEventListener('click', () => {
    soundService.playClick();
    clearFilePickerLock();
    releaseFilePickerLock = appSessionLock.suppressLock('file_picker');
    const onFocusReturn = () => {
      window.removeEventListener('focus', onFocusReturn);
      window.setTimeout(clearFilePickerLock, 800);
    };
    window.addEventListener('focus', onFocusReturn);
    fileInput?.click();
  });

  fileInput?.addEventListener('change', async () => {
    clearFilePickerLock();
    const file = fileInput.files?.[0];
    if (!file) return;

    const ok = await showConfirmDialog({
      title: tr('settings.importBackup'),
      message: tr('settings.importBackup'),
      confirmLabel: tr('common.ok'),
      icon: 'warning',
    });
    if (!ok) {
      fileInput.value = '';
      return;
    }

    const hideLoader = showHourglassOverlay(tr('common.loading'));
    try {
      const text = await file.text();
      await importJsonBackupToStore(app.store, text);
      const nextSettings = await app.store.getSettings();
      soundService.setEnabled(nextSettings.soundsEnabled);
      await applyHideInRecents(nextSettings.hideInRecents);
      soundService.playSave();
      await app.reloadAndRender();
      hideLoader();
    } catch (err) {
      hideLoader();
      soundService.playAlert();
      await showAlertDialog({
        title: tr('settings.importBackup'),
        message: err instanceof Error ? err.message : tr('settings.updateCheckError'),
        icon: 'error',
      });
    } finally {
      fileInput.value = '';
    }
  });

  container.querySelector('[data-action="export-csv"]')?.addEventListener('click', async () => {
    const hideLoader = showHourglassOverlay(tr('common.loading'));
    try {
      const csv = buildTransactionsCsv({
        transactions: snap.transactions,
        categories: snap.categories,
        accounts: snap.accounts,
      });
      const stamp = getNowIsoElSalvador().slice(0, 10);
      downloadTextFile(
        `movimientos-${APP_CONFIG.APP_NAME.toLowerCase()}-${stamp}.csv`,
        csv,
        'text/csv;charset=utf-8',
      );
      soundService.playSave();
    } finally {
      hideLoader();
    }
  });

  container.querySelector('[data-action="wipe-all"]')?.addEventListener('click', async () => {
    const first = await showConfirmDialog({
      title: tr('settings.wipeAll'),
      message: tr('settings.wipeAll'),
      confirmLabel: tr('common.yes'),
      cancelLabel: tr('common.cancel'),
      icon: 'warning',
    });
    if (!first) return;

    const second = await showConfirmDialog({
      title: tr('settings.wipeAll'),
      message: tr('settings.wipeAll'),
      confirmLabel: tr('common.delete'),
      cancelLabel: tr('common.cancel'),
      icon: 'error',
    });
    if (!second) return;

    await disconnectGmailAccount();
    await app.store.wipeAllData(true);
    gmailStatusMsg = '';
    const fresh = await app.store.getSettings();
    soundService.setEnabled(fresh.soundsEnabled);
    await applyHideInRecents(fresh.hideInRecents);
    await app.reloadAndRender();
  });
}
