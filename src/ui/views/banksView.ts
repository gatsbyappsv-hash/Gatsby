import {
  normalizeBankSenderInput,
  parseBankNotificationEmail,
} from '../../domain/bankParsers';
import {
  autoClassifyNonChargeEmail,
  buildIgnoreRuleFromEmails,
  findSimilarSampleIds,
  matchIgnoreRules,
} from '../../domain/emailIgnoreRules';
import {
  deriveBankTemplateFromSelections,
  type EmailSelectableToken,
} from '../../domain/genericEmailParser';
import { getNowIsoElSalvador } from '../../domain/payPeriod';
import type {
  BankCatalogEntry,
  BankLearnedTemplate,
  IgnoreRule,
  IgnoreRuleKind,
  IgnoreRuleType,
} from '../../domain/types';
import { formatDateForLocale, tr } from '../../i18n/i18n';
import {
  fetchRecentBankEmailsForTeachMode,
  type TeachModeEmailSample,
} from '../../services/gmailSyncService';
import { soundService } from '../../services/soundService';
import {
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderTarjeta,
} from '../components/index';
import { showConfirmDialog } from '../dialogs';
import { escapeHtml, generateId } from '../dom';
import type { AppController } from '../types';

type TeachStep = 'amount' | 'merchant' | 'date' | 'last4';

const TEACH_STEPS: Array<{ key: TeachStep }> = [
  { key: 'amount' },
  { key: 'merchant' },
  { key: 'date' },
  { key: 'last4' },
];

let customFormOpen = false;
let customBankName = '';
let customSenderAddress = '';
let formError = '';

// Estado temporal en memoria del modo "Enséñame" (nunca se persisten cuerpos de correo)
let teachBankId: string | null = null;
let manageIgnoredBankId: string | null = null;
let teachLoading = false;
let teachError = '';
let teachSamples: TeachModeEmailSample[] = [];
let teachSelectedSampleId: string | null = null;
let teachCurrentStep: TeachStep = 'amount';
let teachPicks: Partial<Record<TeachStep, EmailSelectableToken>> = {};
let teachResultNotice = '';
let banksMoreOpen = false;

// Estado de selección múltiple y reglas de ignorado en "Elige un correo de muestra"
let teachShowAutoHidden = false;
let teachSelectionMode = false;
let teachCheckedIds = new Set<string>();
let teachHidingIds = new Set<string>();
let teachDetailIgnoreType: IgnoreRuleType = 'promo';
let teachDetailApplySimilar = true;
let teachDetailSpamOpen = false;
let lastUndoAction: {
  ruleId: string;
  removedSamples: TeachModeEmailSample[];
  count: number;
} | null = null;
let undoNoticeMsg = '';

function resetTeachMode(): void {
  teachBankId = null;
  teachLoading = false;
  teachError = '';
  teachSamples = [];
  teachSelectedSampleId = null;
  teachCurrentStep = 'amount';
  teachPicks = {};
  teachResultNotice = '';
  teachShowAutoHidden = false;
  teachSelectionMode = false;
  teachCheckedIds = new Set();
  teachHidingIds = new Set();
  teachDetailIgnoreType = 'promo';
  teachDetailApplySimilar = true;
  teachDetailSpamOpen = false;
  lastUndoAction = null;
  undoNoticeMsg = '';
}

/**
 * Permite abrir el modo Enséñame con muestras ficticias SOLO en desarrollo (verificación visual 390 px).
 */
export function openTeachModeWithSamplesForDev(
  bankId: string,
  samples: TeachModeEmailSample[],
  options?: { selectionMode?: boolean; selectedSampleId?: string | null; spamOpen?: boolean },
): void {
  resetTeachMode();
  teachBankId = bankId;
  teachSamples = samples;
  teachShowAutoHidden = true;
  teachSelectionMode = Boolean(options?.selectionMode);
  if (teachSelectionMode && samples.length > 0) {
    teachCheckedIds.add(samples[0].id);
  }
  teachSelectedSampleId = options?.selectedSampleId ?? null;
  teachDetailSpamOpen = Boolean(options?.spamOpen);
}

function getUnreadableCountForBank(
  bank: BankCatalogEntry,
  snap: ReturnType<AppController['getSnapshot']>,
): number {
  const unreadableCount = snap.unreadableEmails.filter((u) => u.bankId === bank.id).length;
  const diagEntries = (snap.settings.lastMailDiagnostics?.entries ?? []).filter(
    (e) => e.bankId === bank.id,
  );
  const diagFound = diagEntries.reduce((acc, e) => acc + e.found, 0);
  const diagParsed = diagEntries.reduce((acc, e) => acc + e.parsed, 0);
  const diagZeroReadCount = diagFound > 0 && diagParsed === 0 ? diagFound : 0;
  return Math.max(unreadableCount, diagZeroReadCount);
}

function getSuggestionBadgeLabel(type: IgnoreRuleType | null | undefined): string {
  if (type === 'promo') return tr('teach.badgePromo');
  if (type === 'login') return tr('teach.badgeLogin');
  if (type === 'security') return tr('teach.badgeSecurity');
  return '';
}

function getRuleTypeLabel(type: IgnoreRuleType): string {
  if (type === 'promo') return tr('ignore.typePromo');
  if (type === 'login') return tr('ignore.typeLogin');
  if (type === 'security') return tr('teach.badgeSecurity');
  return tr('ignore.typeOther');
}

export function renderBanksView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const catalog = snap.bankCatalog;

  // --- Vista dedicada de gestión de correos ignorados ---
  if (manageIgnoredBankId) {
    const targetBank = catalog.find((b) => b.id === manageIgnoredBankId) ?? null;
    if (!targetBank) {
      manageIgnoredBankId = null;
    } else {
      renderManageIgnoredRulesView(container, app, targetBank);
      return;
    }
  }

  // --- Vista dedicada del modo "Enséñame" ---
  if (teachBankId) {
    const targetBank = catalog.find((b) => b.id === teachBankId) ?? null;
    if (!targetBank) {
      resetTeachMode();
    } else {
      renderTeachModeView(container, app, targetBank);
      return;
    }
  }

  const banksNeedingHelp = catalog
    .map((bank) => ({ bank, unreadable: getUnreadableCountForBank(bank, snap) }))
    .filter((item) => item.unreadable > 0);

  const teachAlertHtml = banksNeedingHelp
    .map(
      ({ bank, unreadable }) => `
        <div class="ra-banner" role="status">
          <span>
            ${escapeHtml(
              tr('banks.unreadableAlert', {
                bank: bank.name,
                count: unreadable,
                unit: unreadable === 1 ? tr('common.emailSingular') : tr('common.emailPlural'),
              }),
            )}
          </span>
          ${renderBoton({
            label: tr('banks.teach'),
            variant: 'secondary',
            attrs: `data-teach-bank="${escapeHtml(bank.id)}"`,
          })}
        </div>
      `,
    )
    .join('');

  container.innerHTML = `
    ${renderGloboMichito({
      mood: catalog.some((b) => b.enabled) ? 'contento' : 'dormido',
      text: catalog.some((b) => b.enabled)
        ? tr('banks.introActive')
        : tr('banks.introEmpty'),
    })}

    ${teachAlertHtml}

    ${
      catalog.length === 0
        ? `
          <div class="ra-hairline-list">
            <div class="ra-list-row" style="cursor:default">
              <span class="ra-muted">${escapeHtml(tr('banks.emptyCatalog'))}</span>
            </div>
          </div>
        `
        : `
          <div class="ra-hairline-list">
            ${catalog
              .map(
                (bank) => `
              <div class="ra-list-row" style="cursor:default">
                <label class="ra-checkbox-row" style="flex:1;min-width:0;padding:4px 0">
                  <input
                    type="checkbox"
                    data-toggle-bank="${escapeHtml(bank.id)}"
                    ${bank.enabled ? 'checked' : ''}
                  />
                  <span style="font-weight:600;min-width:0;flex:1">${escapeHtml(bank.name)}</span>
                </label>
                ${
                  bank.learnedTemplate
                    ? `<span class="ra-tag">${escapeHtml(tr('banks.templateBadge'))}</span>`
                    : ''
                }
              </div>
            `,
              )
              .join('')}
          </div>
        `
    }

    ${
      !customFormOpen
        ? renderBoton({
            label: tr('banks.addBank'),
            variant: 'primary',
            fullWidth: true,
            attrs: 'data-action="toggle-custom-bank"',
          })
        : renderTarjeta({
            eyebrow: tr('banks.addBankTitle'),
            content: `
              <div class="ra-field">
                <label class="ra-label" for="custom-bank-name">${escapeHtml(tr('banks.bankName'))}</label>
                <input
                  id="custom-bank-name"
                  type="text"
                  class="ra-input"
                  value="${escapeHtml(customBankName)}"
                  data-bank-input="name"
                />
              </div>
              <div class="ra-field">
                <label class="ra-label" for="custom-bank-sender">${escapeHtml(tr('banks.senderLabel'))}</label>
                <input
                  id="custom-bank-sender"
                  type="text"
                  class="ra-input"
                  value="${escapeHtml(customSenderAddress)}"
                  data-bank-input="sender"
                />
              </div>
              ${formError ? `<div class="ra-banner"><span>${escapeHtml(formError)}</span></div>` : ''}
              ${renderBoton({
                label: tr('common.save'),
                variant: 'primary',
                fullWidth: true,
                attrs: 'data-action="save-custom-bank"',
              })}
              <button type="button" class="ra-btn-ghost" data-action="cancel-custom-bank">${escapeHtml(tr('common.cancel'))}</button>
            `,
          })
    }

    <details class="ra-disclosure" data-banks-more${banksMoreOpen ? ' open' : ''}>
      <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
      <div class="ra-disclosure-body">
        <div class="ra-hairline-list">
          ${catalog
            .map((bank) => {
              const bankRuleCount = snap.ignoreRules.filter((r) => r.bankId === bank.id).length;
              return `
                <div class="ra-list-row" style="flex-direction:column;align-items:stretch;gap:8px;cursor:default">
                  <div class="ra-row-between">
                    <strong>${escapeHtml(bank.name)}</strong>
                    <span class="ra-muted ra-truncate">${escapeHtml(bank.senders.join(', '))}</span>
                  </div>
                  <div class="ra-row" style="flex-wrap:wrap">
                    ${renderBoton({
                      label: bank.learnedTemplate ? tr('banks.editTemplate') : tr('banks.teach'),
                      variant: 'secondary',
                      attrs: `data-teach-bank="${escapeHtml(bank.id)}"`,
                    })}
                    ${renderBoton({
                      label: tr('banks.ignoredEmailsBtn', { count: bankRuleCount }),
                      variant: 'secondary',
                      attrs: `data-manage-ignored="${escapeHtml(bank.id)}"`,
                    })}
                    ${
                      bank.learnedTemplate
                        ? `<button type="button" class="ra-btn-ghost ra-btn-danger-ghost" data-clear-template="${escapeHtml(bank.id)}">${escapeHtml(tr('banks.deleteTemplate'))}</button>`
                        : ''
                    }
                    ${
                      bank.isCustom
                        ? `<button type="button" class="ra-btn-ghost ra-btn-danger-ghost" data-del-bank="${escapeHtml(bank.id)}">${escapeHtml(tr('banks.removeBank'))}</button>`
                        : ''
                    }
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    </details>
  `;

  container.querySelector<HTMLDetailsElement>('[data-banks-more]')?.addEventListener('toggle', (e) => {
    banksMoreOpen = (e.currentTarget as HTMLDetailsElement).open;
  });

  container.querySelector('[data-action="toggle-custom-bank"]')?.addEventListener('click', () => {
    soundService.playClick();
    customFormOpen = true;
    formError = '';
    renderBanksView(container, app);
  });

  container.querySelector('[data-action="cancel-custom-bank"]')?.addEventListener('click', () => {
    soundService.playClick();
    customFormOpen = false;
    customBankName = '';
    customSenderAddress = '';
    formError = '';
    renderBanksView(container, app);
  });

  container
    .querySelector<HTMLInputElement>('[data-bank-input="name"]')
    ?.addEventListener('input', (e) => {
      customBankName = (e.target as HTMLInputElement).value;
      if (formError) formError = '';
    });

  container
    .querySelector<HTMLInputElement>('[data-bank-input="sender"]')
    ?.addEventListener('input', (e) => {
      customSenderAddress = (e.target as HTMLInputElement).value;
      if (formError) formError = '';
    });

  container.querySelector('[data-action="save-custom-bank"]')?.addEventListener('click', async () => {
    const cleanName = customBankName.trim();
    const normalizedSender = normalizeBankSenderInput(customSenderAddress);

    if (!cleanName) {
      soundService.playAlert();
      formError = tr('banks.nameRequired');
      renderBanksView(container, app);
      return;
    }
    if (!normalizedSender) {
      soundService.playAlert();
      formError = tr('banks.senderRequired');
      renderBanksView(container, app);
      return;
    }

    const nowIso = getNowIsoElSalvador();
    const entry: BankCatalogEntry = {
      id: generateId('bank'),
      name: cleanName,
      senders: [normalizedSender],
      enabled: true,
      isCustom: true,
      learnedTemplate: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await app.store.saveBankCatalogEntry(entry);
    customFormOpen = false;
    customBankName = '';
    customSenderAddress = '';
    formError = '';
    soundService.playSave();
    await app.reloadAndRender();
  });

  container.querySelectorAll<HTMLInputElement>('[data-toggle-bank]').forEach((chk) => {
    chk.addEventListener('change', async () => {
      const target = catalog.find((b) => b.id === chk.dataset.toggleBank);
      if (!target) return;
      await app.store.saveBankCatalogEntry({
        ...target,
        enabled: chk.checked,
      });
      soundService.playClick();
      await app.reloadAndRender();
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-teach-bank]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = catalog.find((b) => b.id === btn.dataset.teachBank);
      if (!target) return;
      soundService.playClick();
      resetTeachMode();
      teachBankId = target.id;
      teachLoading = true;
      renderBanksView(container, app);

      const res = await fetchRecentBankEmailsForTeachMode(app.store, target);
      teachLoading = false;
      if (!res.ok) {
        teachError = res.errorMessage;
      } else {
        teachSamples = res.samples;
        if (teachSamples.length === 0) {
          teachError = tr('teach.noSamples');
        }
      }
      renderBanksView(container, app);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-manage-ignored]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      manageIgnoredBankId = btn.dataset.manageIgnored ?? null;
      renderBanksView(container, app);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-clear-template]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = catalog.find((b) => b.id === btn.dataset.clearTemplate);
      if (!target) return;
      const ok = await showConfirmDialog({
        title: tr('banks.deleteTemplate'),
        message: tr('banks.deleteTemplateMsg', { bank: target.name }),
        confirmLabel: tr('common.delete'),
        cancelLabel: tr('common.cancel'),
        icon: 'warning',
      });
      if (!ok) return;
      await app.store.saveBankCatalogEntry({
        ...target,
        learnedTemplate: null,
        updatedAt: getNowIsoElSalvador(),
      });
      soundService.playClick();
      await app.reloadAndRender();
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-bank]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = catalog.find((b) => b.id === btn.dataset.delBank);
      if (!target) return;
      const ok = await showConfirmDialog({
        title: tr('banks.removeBank'),
        message: tr('banks.removeBankMsg', { bank: target.name }),
        confirmLabel: tr('common.remove'),
        cancelLabel: tr('common.cancel'),
        icon: 'warning',
      });
      if (!ok) return;
      await app.store.deleteBankCatalogEntry(target.id);
      soundService.playClick();
      await app.reloadAndRender();
    });
  });
}

function renderManageIgnoredRulesView(
  container: HTMLElement,
  app: AppController,
  bank: BankCatalogEntry,
): void {
  const snap = app.getSnapshot();
  const bankRules = snap.ignoreRules.filter((r) => r.bankId === bank.id);

  container.innerHTML = `
    <div class="ra-row-between">
      <h2 class="ra-display-title">${escapeHtml(tr('ignore.manageTitle', { bank: bank.name }))}</h2>
      <button type="button" class="ra-btn-ghost" data-action="close-ignored">${escapeHtml(tr('common.close'))}</button>
    </div>

    <div class="ra-muted">${escapeHtml(tr('ignore.localOnlyNotice'))}</div>

    ${
      bankRules.length === 0
        ? renderGloboMichito({
            mood: 'contento',
            text: tr('ignore.manageEmpty'),
          })
        : renderPanelHundido({
            white: true,
            content: `
              <div class="ra-hairline-list">
                ${bankRules
                  .map((rule) => {
                    const kindLabel =
                      rule.kind === 'spam'
                        ? tr('ignore.kindSpam')
                        : tr('ignore.kindNotCharge');
                    const patternDisplay =
                      rule.matcher.subjectPattern ||
                      rule.matcher.keywords.join(', ') ||
                      rule.matcher.senderDomain ||
                      kindLabel;
                    return `
                      <div class="ra-list-row" style="flex-direction:column;align-items:stretch;gap:6px;cursor:default">
                        <div class="ra-row-between">
                          <strong class="ra-truncate">${escapeHtml(patternDisplay)}</strong>
                          <span class="ra-tag">${escapeHtml(
                            tr('ignore.matchedCount', { count: rule.matchedCount }),
                          )}</span>
                        </div>
                        <div class="ra-row-between">
                          <span class="ra-muted">${escapeHtml(kindLabel)} · ${escapeHtml(getRuleTypeLabel(rule.type))}</span>
                          <button
                            type="button"
                            class="ra-btn-ghost ra-btn-danger-ghost"
                            data-del-ignore-rule="${escapeHtml(rule.id)}"
                          >${escapeHtml(tr('common.restore'))}</button>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `,
          })
    }
  `;

  container.querySelector('[data-action="close-ignored"]')?.addEventListener('click', () => {
    soundService.playClick();
    manageIgnoredBankId = null;
    renderBanksView(container, app);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-ignore-rule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ruleId = btn.dataset.delIgnoreRule;
      if (!ruleId) return;
      soundService.playClick();
      await app.store.deleteIgnoreRule(ruleId);
      await app.reloadAndRender();
    });
  });
}

async function applyIgnoreActionToSamples(params: {
  container: HTMLElement;
  app: AppController;
  bank: BankCatalogEntry;
  targetSamples: TeachModeEmailSample[];
  kind: IgnoreRuleKind;
  type: IgnoreRuleType;
  applyToSimilar: boolean;
  returnToList: boolean;
}): Promise<void> {
  const { container, app, bank, targetSamples, kind, type, applyToSimilar, returnToList } = params;
  if (targetSamples.length === 0) return;

  // Guardia de seguridad: nunca ocultar una compra aprobada de alta confianza sin pedir confirmación
  const hasRealPurchase = targetSamples.some((s) => Boolean(s.isApprovedPurchase));
  if (hasRealPurchase) {
    const confirmed = await showConfirmDialog({
      title: tr('ignore.confirmPurchaseTitle'),
      message: tr('ignore.confirmPurchaseMsg'),
      confirmLabel: tr('ignore.confirmHideBtn'),
      cancelLabel: tr('common.cancel'),
      icon: 'warning',
    });
    if (!confirmed) return;
  }

  let effectiveSamples = [...targetSamples];
  if (applyToSimilar) {
    const simIds = new Set(findSimilarSampleIds(targetSamples, teachSamples));
    effectiveSamples = teachSamples.filter((s) => simIds.has(s.id));
  }

  const rule: IgnoreRule = buildIgnoreRuleFromEmails({
    id: generateId('ign'),
    bankId: bank.id,
    kind,
    type,
    emails: effectiveSamples.map((s) => ({
      id: s.id,
      subject: s.subject,
      senderAddress: s.senderAddress ?? bank.senders[0] ?? '',
    })),
    applyToSimilar,
    createdAt: getNowIsoElSalvador(),
  });

  await app.store.saveIgnoreRule(rule);
  soundService.playSave();

  const idsToHide = new Set(effectiveSamples.map((s) => s.id));
  const prefersReduced =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (!returnToList && !prefersReduced) {
    teachHidingIds = idsToHide;
    renderBanksView(container, app);
    await new Promise((r) => setTimeout(r, 190));
  }

  teachHidingIds = new Set();
  teachSamples = teachSamples.filter((s) => !idsToHide.has(s.id));
  teachSelectionMode = false;
  teachCheckedIds = new Set();
  if (returnToList) {
    teachSelectedSampleId = null;
    teachDetailSpamOpen = false;
  }

  lastUndoAction = {
    ruleId: rule.id,
    removedSamples: effectiveSamples,
    count: effectiveSamples.length,
  };
  undoNoticeMsg = tr('ignore.hiddenBanner', { count: effectiveSamples.length });
  await app.reloadAndRender();
}

function renderTeachModeView(
  container: HTMLElement,
  app: AppController,
  bank: BankCatalogEntry,
): void {
  const snap = app.getSnapshot();
  const bankRules = snap.ignoreRules.filter((r) => r.bankId === bank.id);

  // Filtrar correos ya cubiertos por reglas guardadas (sin ocultar compras reales sin confirmación)
  const visiblePool = teachSamples.filter((s) => {
    const match = matchIgnoreRules(
      {
        id: s.id,
        bankId: bank.id,
        subject: s.subject,
        senderAddress: s.senderAddress ?? bank.senders[0] ?? '',
        isApprovedPurchase: Boolean(s.isApprovedPurchase),
      },
      bankRules,
    );
    return !match.matched || match.requiresConfirmation;
  });

  const activeSample = visiblePool.find((s) => s.id === teachSelectedSampleId) ?? null;

  const undoBannerHtml =
    undoNoticeMsg
      ? `
        <div class="ra-banner" role="status">
          <span>${escapeHtml(undoNoticeMsg)}</span>
          ${
            lastUndoAction
              ? renderBoton({
                  label: tr('common.undo'),
                  variant: 'secondary',
                  attrs: 'data-action="undo-ignore"',
                })
              : ''
          }
        </div>
      `
      : '';

  let bodyHtml = '';
  if (teachLoading) {
    bodyHtml = `
      <div class="ra-card">
        <div class="ra-muted">${escapeHtml(tr('teach.searching'))}</div>
      </div>
    `;
  } else if (teachError) {
    bodyHtml = `
      <div class="ra-banner"><span>${escapeHtml(teachError)}</span></div>
    `;
  } else if (!activeSample) {
    // Clasificar sugeridos (promos / inicios de sesión) para ocultarlos por defecto tras "N ocultos"
    const enriched = visiblePool.map((s) => {
      const suggestion =
        s.autoSuggestion !== undefined
          ? s.autoSuggestion
          : autoClassifyNonChargeEmail({
              subject: s.subject,
              plainBody: s.plainBody,
              htmlBody: s.htmlBody,
              isApprovedPurchase: s.isApprovedPurchase,
            }).type;
      return { sample: s, suggestion };
    });

    const regularItems = enriched.filter((item) => !item.suggestion);
    const suggestedHiddenItems = enriched.filter((item) => Boolean(item.suggestion));
    const displayedItems = teachShowAutoHidden
      ? [...regularItems, ...suggestedHiddenItems]
      : regularItems.length > 0
        ? regularItems
        : suggestedHiddenItems;

    const selectedCount = teachCheckedIds.size;

    const headerBarHtml = teachSelectionMode
      ? `
        <div class="ra-select-bar" role="toolbar">
          <strong class="ra-nowrap">${escapeHtml(tr('teach.selectedCount', { count: selectedCount }))}</strong>
          <div class="ra-select-bar-actions">
            <button type="button" class="ra-btn-ghost ra-btn-compact" data-sel-action="all">${escapeHtml(tr('teach.selectAll'))}</button>
            <button type="button" class="ra-btn-ghost ra-btn-compact" data-sel-action="similar"${selectedCount === 0 ? ' disabled' : ''}>${escapeHtml(tr('teach.selectSimilar'))}</button>
            <button type="button" class="ra-btn-ghost ra-btn-compact" data-sel-action="cancel">${escapeHtml(tr('common.cancel'))}</button>
          </div>
        </div>
      `
      : `
        <div class="ra-row-between">
          <div class="ra-section-label" style="margin:0">${escapeHtml(tr('teach.pickSampleTitle'))}</div>
          ${
            displayedItems.length > 0
              ? `<button type="button" class="ra-btn-ghost ra-btn-compact" data-action="enter-select">${escapeHtml(tr('teach.selectBtn'))}</button>`
              : ''
          }
        </div>
      `;

    const hiddenToggleHtml =
      suggestedHiddenItems.length > 0 && regularItems.length > 0
        ? `
          <button type="button" class="ra-btn-ghost ra-btn-compact" style="align-self:flex-start;padding-left:0" data-action="toggle-auto-hidden">
            ${escapeHtml(
              teachShowAutoHidden
                ? tr('teach.hiddenToggleHide', { count: suggestedHiddenItems.length })
                : tr('teach.hiddenToggleShow', { count: suggestedHiddenItems.length }),
            )}
          </button>
        `
        : '';

    const stickyBottomBarHtml = teachSelectionMode
      ? `
        <div class="ra-sticky-select-footer">
          <div class="ra-muted" style="font-size:12px;text-align:center">${escapeHtml(tr('ignore.localOnlyNotice'))}</div>
          <div class="ra-grid-2">
            ${renderBoton({
              label: tr('ignore.notCharge'),
              variant: 'secondary',
              fullWidth: true,
              disabled: selectedCount === 0,
              attrs: 'data-bulk-ignore="not_charge"',
            })}
            ${renderBoton({
              label: tr('ignore.spam'),
              variant: 'secondary',
              fullWidth: true,
              disabled: selectedCount === 0,
              attrs: 'data-bulk-ignore="spam" style="color:var(--ra-alert-red)"',
            })}
          </div>
        </div>
      `
      : '';

    bodyHtml = `
      ${undoBannerHtml}
      ${headerBarHtml}
      ${hiddenToggleHtml}

      ${
        displayedItems.length === 0
          ? `<div class="ra-card"><div class="ra-muted">${escapeHtml(tr('teach.noSamples'))}</div></div>`
          : `
            <div class="ra-hairline-list${teachSelectionMode ? ' has-sticky-footer' : ''}">
              ${displayedItems
                .map(({ sample, suggestion }) => {
                  const isChecked = teachCheckedIds.has(sample.id);
                  const isHiding = teachHidingIds.has(sample.id);
                  const badge = getSuggestionBadgeLabel(suggestion);
                  return `
                    <button
                      type="button"
                      class="ra-list-row ra-sample-row${isChecked ? ' is-selected' : ''}${isHiding ? ' is-hiding' : ''}"
                      data-sample-row="${escapeHtml(sample.id)}"
                      aria-pressed="${teachSelectionMode ? (isChecked ? 'true' : 'false') : 'false'}"
                    >
                      ${
                        teachSelectionMode
                          ? `<span class="ra-sample-check${isChecked ? ' is-checked' : ''}" aria-hidden="true">${isChecked ? '✓' : ''}</span>`
                          : ''
                      }
                      <div class="ra-sample-main">
                        <div class="ra-sample-subject">${escapeHtml(sample.subject)}</div>
                        <div class="ra-sample-meta">
                          <span class="ra-muted">${escapeHtml(formatDateForLocale(sample.receivedAtIso))}</span>
                          ${badge ? `<span class="ra-tag ra-tag-mini">${escapeHtml(badge)}</span>` : ''}
                        </div>
                      </div>
                      ${teachSelectionMode ? '' : '<span class="ra-muted">›</span>'}
                    </button>
                  `;
                })
                .join('')}
            </div>
          `
      }
      ${stickyBottomBarHtml}
    `;
  } else {
    const stepPrompts: Record<TeachStep, string> = {
      amount: tr('teach.step1'),
      merchant: tr('teach.step2'),
      date: tr('teach.step3'),
      last4: tr('teach.step4'),
    };
    const stepTabs: Record<TeachStep, string> = {
      amount: tr('teach.tabAmount'),
      merchant: tr('teach.tabMerchant'),
      date: tr('teach.tabDate'),
      last4: tr('teach.tabLast4'),
    };
    const pickedCount = Object.keys(teachPicks).length;
    const similarIds = findSimilarSampleIds([activeSample], visiblePool);
    const similarCount = Math.max(1, similarIds.length);

    bodyHtml = `
      <button type="button" class="ra-btn-ghost ra-btn-compact" style="align-self:flex-start;padding-left:0" data-action="back-samples">
        ‹ ${escapeHtml(tr('teach.backToSamples'))}
      </button>

      <div class="ra-card">
        <div class="ra-row-between">
          <strong>${escapeHtml(stepPrompts[teachCurrentStep])}</strong>
          <span class="ra-tag">${pickedCount}/4</span>
        </div>

        <div class="ra-row" style="flex-wrap:wrap;gap:6px">
          ${TEACH_STEPS.map(
            (st) => `
            <button
              type="button"
              class="ra-tab${teachCurrentStep === st.key ? ' is-active' : ''}"
              style="min-height:38px;font-size:12px;flex:1"
              data-teach-step="${st.key}"
            >${escapeHtml(stepTabs[st.key])}${teachPicks[st.key] ? ' ✓' : ''}</button>
          `,
          ).join('')}
        </div>

        <div class="ra-teach-tokens">
          ${activeSample.tokens
            .map((tok) => {
              const assignedEntry = Object.entries(teachPicks).find(([, v]) => v?.id === tok.id);
              return `
                <button
                  type="button"
                  class="ra-teach-chip${assignedEntry ? ' is-selected' : ''}"
                  data-pick-token="${escapeHtml(tok.id)}"
                >${escapeHtml(tok.text)}</button>
              `;
            })
            .join('')}
        </div>

        ${teachResultNotice ? `<div class="ra-banner"><span>${escapeHtml(teachResultNotice)}</span></div>` : ''}

        ${renderBoton({
          label: tr('teach.saveTemplate'),
          variant: 'primary',
          fullWidth: true,
          disabled: !teachPicks.amount && !teachPicks.merchant && !teachPicks.date,
          attrs: 'data-action="save-teach-template"',
        })}
      </div>

      <details class="ra-disclosure" data-detail-spam${teachDetailSpamOpen ? ' open' : ''}>
        <summary>${escapeHtml(tr('ignore.sectionTitle'))}</summary>
        <div class="ra-disclosure-body">
          <div class="ra-field">
            <label class="ra-label" for="detail-ignore-type">${escapeHtml(tr('ignore.notCharge'))}</label>
            <select id="detail-ignore-type" class="ra-select" data-detail-ignore-type>
              <option value="promo"${teachDetailIgnoreType === 'promo' ? ' selected' : ''}>${escapeHtml(tr('ignore.typePromo'))}</option>
              <option value="login"${teachDetailIgnoreType === 'login' ? ' selected' : ''}>${escapeHtml(tr('ignore.typeLogin'))}</option>
              <option value="other"${teachDetailIgnoreType === 'other' ? ' selected' : ''}>${escapeHtml(tr('ignore.typeOther'))}</option>
            </select>
          </div>

          <label class="ra-checkbox-row">
            <input type="checkbox" data-detail-apply-similar${teachDetailApplySimilar ? ' checked' : ''} />
            <span>${escapeHtml(tr('ignore.applySimilar', { count: similarCount }))}</span>
          </label>

          <div class="ra-grid-2">
            ${renderBoton({
              label: tr('ignore.notCharge'),
              variant: 'secondary',
              fullWidth: true,
              attrs: 'data-detail-action="not_charge"',
            })}
            ${renderBoton({
              label: tr('ignore.markAsSpam'),
              variant: 'secondary',
              fullWidth: true,
              attrs: 'data-detail-action="spam" style="color:var(--ra-alert-red)"',
            })}
          </div>

          <div class="ra-muted" style="font-size:12px">${escapeHtml(tr('ignore.localOnlyNotice'))}</div>
        </div>
      </details>
    `;
  }

  container.innerHTML = `
    <div class="ra-row-between">
      <h2 class="ra-display-title">${escapeHtml(tr('teach.title', { bank: bank.name }))}</h2>
      <button type="button" class="ra-btn-ghost" data-action="exit-teach">${escapeHtml(tr('common.close'))}</button>
    </div>

    ${bodyHtml}
  `;

  container.querySelector('[data-action="exit-teach"]')?.addEventListener('click', () => {
    soundService.playClick();
    resetTeachMode();
    renderBanksView(container, app);
  });

  container.querySelector('[data-action="back-samples"]')?.addEventListener('click', () => {
    soundService.playClick();
    teachSelectedSampleId = null;
    teachDetailSpamOpen = false;
    renderBanksView(container, app);
  });

  container.querySelector('[data-action="undo-ignore"]')?.addEventListener('click', async () => {
    if (!lastUndoAction) return;
    soundService.playClick();
    await app.store.deleteIgnoreRule(lastUndoAction.ruleId);
    const existingIds = new Set(teachSamples.map((s) => s.id));
    for (const restored of lastUndoAction.removedSamples) {
      if (!existingIds.has(restored.id)) {
        teachSamples.unshift(restored);
      }
    }
    lastUndoAction = null;
    undoNoticeMsg = tr('ignore.restoredBanner');
    await app.reloadAndRender();
  });

  container.querySelector('[data-action="toggle-auto-hidden"]')?.addEventListener('click', () => {
    soundService.playClick();
    teachShowAutoHidden = !teachShowAutoHidden;
    renderBanksView(container, app);
  });

  container.querySelector('[data-action="enter-select"]')?.addEventListener('click', () => {
    soundService.playClick();
    teachSelectionMode = true;
    teachCheckedIds = new Set();
    renderBanksView(container, app);
  });

  container.querySelector('[data-sel-action="cancel"]')?.addEventListener('click', () => {
    soundService.playClick();
    teachSelectionMode = false;
    teachCheckedIds = new Set();
    renderBanksView(container, app);
  });

  container.querySelector('[data-sel-action="all"]')?.addEventListener('click', () => {
    soundService.playClick();
    container.querySelectorAll<HTMLElement>('[data-sample-row]').forEach((row) => {
      const id = row.dataset.sampleRow;
      if (id) teachCheckedIds.add(id);
    });
    renderBanksView(container, app);
  });

  container.querySelector('[data-sel-action="similar"]')?.addEventListener('click', () => {
    soundService.playClick();
    const seeds = visiblePool.filter((s) => teachCheckedIds.has(s.id));
    const similarIds = findSimilarSampleIds(seeds, visiblePool);
    for (const id of similarIds) {
      teachCheckedIds.add(id);
    }
    renderBanksView(container, app);
  });

  // Filas de muestra: toque abre detalle (o marca en modo selección); pulsación larga activa selección
  container.querySelectorAll<HTMLButtonElement>('[data-sample-row]').forEach((row) => {
    const sampleId = row.dataset.sampleRow ?? '';
    let pressTimer: number | null = null;
    let longPressed = false;

    const clearTimer = () => {
      if (pressTimer !== null) {
        window.clearTimeout(pressTimer);
        pressTimer = null;
      }
    };

    row.addEventListener('pointerdown', () => {
      if (teachSelectionMode) return;
      longPressed = false;
      pressTimer = window.setTimeout(() => {
        longPressed = true;
        soundService.playClick();
        teachSelectionMode = true;
        teachCheckedIds = new Set([sampleId]);
        renderBanksView(container, app);
      }, 450);
    });
    row.addEventListener('pointerup', clearTimer);
    row.addEventListener('pointerleave', clearTimer);
    row.addEventListener('pointercancel', clearTimer);

    row.addEventListener('click', () => {
      if (longPressed) {
        longPressed = false;
        return;
      }
      soundService.playClick();
      if (teachSelectionMode) {
        if (teachCheckedIds.has(sampleId)) {
          teachCheckedIds.delete(sampleId);
        } else {
          teachCheckedIds.add(sampleId);
        }
        renderBanksView(container, app);
        return;
      }
      teachSelectedSampleId = sampleId;
      teachCurrentStep = 'amount';
      teachPicks = {};
      teachResultNotice = '';
      const chosen = visiblePool.find((s) => s.id === sampleId);
      teachDetailIgnoreType =
        chosen?.autoSuggestion === 'login' || chosen?.autoSuggestion === 'security'
          ? 'login'
          : 'promo';
      teachDetailApplySimilar = true;
      teachDetailSpamOpen = false;
      renderBanksView(container, app);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-bulk-ignore]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const kind = btn.dataset.bulkIgnore as IgnoreRuleKind;
      const targets = visiblePool.filter((s) => teachCheckedIds.has(s.id));
      if (targets.length === 0) return;

      const autoDetected = targets
        .map((s) => s.autoSuggestion)
        .find((t): t is IgnoreRuleType => Boolean(t));
      const inferredType: IgnoreRuleType =
        kind === 'spam' ? 'promo' : autoDetected ?? 'other';

      await applyIgnoreActionToSamples({
        container,
        app,
        bank,
        targetSamples: targets,
        kind,
        type: inferredType,
        applyToSimilar: true,
        returnToList: false,
      });
    });
  });

  // Eventos de la pantalla de detalle de Enséñame
  container.querySelectorAll<HTMLButtonElement>('[data-teach-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      teachCurrentStep = btn.dataset.teachStep as TeachStep;
      renderBanksView(container, app);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-pick-token]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeSample) return;
      const tok = activeSample.tokens.find((t) => t.id === btn.dataset.pickToken);
      if (!tok) return;
      soundService.playClick();
      teachPicks[teachCurrentStep] = tok;
      const nextStepIdx = TEACH_STEPS.findIndex((s) => s.key === teachCurrentStep) + 1;
      if (nextStepIdx < TEACH_STEPS.length) {
        teachCurrentStep = TEACH_STEPS[nextStepIdx].key;
      }
      renderBanksView(container, app);
    });
  });

  container.querySelector('[data-action="save-teach-template"]')?.addEventListener('click', async () => {
    const nowIso = getNowIsoElSalvador();
    const template: BankLearnedTemplate = deriveBankTemplateFromSelections({
      amount: teachPicks.amount,
      merchant: teachPicks.merchant,
      date: teachPicks.date,
      last4: teachPicks.last4,
      updatedAt: nowIso,
    });

    let readOkCount = 0;
    for (const sample of visiblePool) {
      const testRes = parseBankNotificationEmail({
        bankId: bank.id,
        bankName: bank.name,
        fromAddress: sample.senderAddress ?? bank.senders[0] ?? '',
        receivedAtIso: sample.receivedAtIso,
        plainBody: sample.plainBody,
        htmlBody: sample.htmlBody,
        learnedTemplate: template,
      });
      if (testRes.ok && (testRes.kind === 'transaction' || testRes.kind === 'statement')) {
        readOkCount += 1;
      }
    }

    await app.store.saveBankCatalogEntry({
      ...bank,
      enabled: true,
      learnedTemplate: template,
      updatedAt: nowIso,
    });

    soundService.playSave();
    teachResultNotice = tr('teach.templateSaved', {
      ok: readOkCount,
      total: visiblePool.length,
    });
    await app.reloadAndRender();
  });

  // Eventos de "Spam y ocultar" al final del detalle
  container.querySelector<HTMLDetailsElement>('[data-detail-spam]')?.addEventListener('toggle', (e) => {
    teachDetailSpamOpen = (e.currentTarget as HTMLDetailsElement).open;
  });

  container
    .querySelector<HTMLSelectElement>('[data-detail-ignore-type]')
    ?.addEventListener('change', (e) => {
      teachDetailIgnoreType = (e.target as HTMLSelectElement).value as IgnoreRuleType;
    });

  container
    .querySelector<HTMLInputElement>('[data-detail-apply-similar]')
    ?.addEventListener('change', (e) => {
      teachDetailApplySimilar = (e.target as HTMLInputElement).checked;
    });

  container.querySelectorAll<HTMLButtonElement>('[data-detail-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!activeSample) return;
      const kind = btn.dataset.detailAction as IgnoreRuleKind;
      await applyIgnoreActionToSamples({
        container,
        app,
        bank,
        targetSamples: [activeSample],
        kind,
        type: kind === 'spam' ? 'promo' : teachDetailIgnoreType,
        applyToSimilar: teachDetailApplySimilar,
        returnToList: true,
      });
    });
  });
}
