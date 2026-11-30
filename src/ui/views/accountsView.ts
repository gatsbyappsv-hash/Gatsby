import { evaluateCardsOverview } from '../../domain/cardDebt';
import {
  detectUnregisteredCardsFromLocalTransactions,
  type DetectedCardCandidate,
} from '../../domain/cardDetection';
import {
  BANK_ACCOUNT_TYPES,
  CARD_STYLE_PRESETS,
  DEFAULT_CARD_STYLE,
  formatMaskedCardLast4,
  getCardStylePreset,
  isCardAccountType,
  resolveAccountNetwork,
} from '../../domain/cardPresets';
import { formatCentsToUsd, parseUsdToCents } from '../../domain/money';
import { getNowIsoElSalvador } from '../../domain/payPeriod';
import {
  ALL_ACCOUNT_BANKS,
  CARD_NETWORK_LABELS,
  type Account,
  type AccountBank,
  type AccountHolder,
  type AccountType,
  type CardNetwork,
  type CardStyleId,
} from '../../domain/types';
import {
  formatDateForLocale,
  formatTxCount,
  getAccountHolderLabel,
  getAccountTypeLabel,
  tr,
} from '../../i18n/i18n';
import {
  detectAllCardsFromConnectedGmails,
  type CardScanProgress,
} from '../../services/gmailSyncService';
import { soundService } from '../../services/soundService';
import {
  renderBarra,
  renderBoton,
  renderPixelNetworkBadge,
  renderTarjeta,
  renderTarjetaPixel,
} from '../components/index';
import { showAlertDialog, showConfirmDialog } from '../dialogs';
import { escapeHtml, generateId } from '../dom';
import type { AppController } from '../types';

type AccountsTab = 'tarjetas' | 'cuentas';

interface AccountFormState {
  editingId: string | null;
  isOpen: boolean;
  mode: AccountsTab;
  name: string;
  bank: AccountBank;
  bankNameCustom: string;
  type: AccountType;
  last4: string;
  cardNetwork: CardNetwork | null;
  cardStyle: CardStyleId;
  holder: AccountHolder;
  includeInMyExpenses: boolean;
  statementBalanceText: string;
  statementDate: string;
  paymentDueDate: string;
  moreOpen: boolean;
}

const LAST_VIEWED_CARD_STORAGE_KEY = 'budgie_last_viewed_card_id';
const SELECTABLE_CARD_NETWORKS: readonly CardNetwork[] = ['visa', 'mastercard', 'amex'];

let activeTab: AccountsTab = 'tarjetas';
let showDetectedPanel = false;
let isScanningCards = false;
let cardScanProgress: CardScanProgress | null = null;
let scannedCardCandidates: DetectedCardCandidate[] | null = null;
let scannedCardBankCount = 0;
let lastViewedCardId: string | null = loadLastViewedCardId();
let stackMoreOpen = false;

const formState: AccountFormState = {
  editingId: null,
  isOpen: false,
  mode: 'tarjetas',
  name: '',
  bank: 'BAC',
  bankNameCustom: '',
  type: 'credito',
  last4: '',
  cardNetwork: null,
  cardStyle: DEFAULT_CARD_STYLE,
  holder: 'propia',
  includeInMyExpenses: true,
  statementBalanceText: '',
  statementDate: '',
  paymentDueDate: '',
  moreOpen: false,
};

function loadLastViewedCardId(): string | null {
  try {
    return window.localStorage.getItem(LAST_VIEWED_CARD_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveLastViewedCardId(cardId: string | null): void {
  lastViewedCardId = cardId;
  try {
    if (cardId) {
      window.localStorage.setItem(LAST_VIEWED_CARD_STORAGE_KEY, cardId);
    } else {
      window.localStorage.removeItem(LAST_VIEWED_CARD_STORAGE_KEY);
    }
  } catch {
    // Sin persistencia disponible en este entorno
  }
}

function getBankDisplayLabel(bank: AccountBank, custom?: string | null): string {
  if (bank === 'Otro') return custom?.trim() || 'Otro';
  if (bank === 'BAC') return 'BAC Credomatic';
  if (bank === 'Cuscatlán') return 'Banco Cuscatlán';
  return bank;
}

function openNewForm(mode: AccountsTab): void {
  formState.editingId = null;
  formState.isOpen = true;
  formState.mode = mode;
  formState.name = '';
  formState.bank = 'BAC';
  formState.bankNameCustom = '';
  formState.type = mode === 'tarjetas' ? 'credito' : 'ahorro';
  formState.last4 = '';
  formState.cardNetwork = null;
  formState.cardStyle = DEFAULT_CARD_STYLE;
  formState.holder = 'propia';
  formState.includeInMyExpenses = true;
  formState.statementBalanceText = '';
  formState.statementDate = '';
  formState.paymentDueDate = '';
  formState.moreOpen = false;
}

function openFromDetectedCandidate(candidate: DetectedCardCandidate): void {
  activeTab = 'tarjetas';
  formState.editingId = null;
  formState.isOpen = true;
  formState.mode = 'tarjetas';
  formState.name = `${candidate.bankLabel} ${candidate.last4}`;
  formState.bank = candidate.bank;
  formState.bankNameCustom = candidate.bankNameCustom ?? '';
  formState.type = candidate.inferredType === 'debito' ? 'debito' : 'credito';
  formState.last4 = candidate.last4;
  formState.cardNetwork = candidate.inferredNetwork;
  formState.cardStyle = DEFAULT_CARD_STYLE;
  formState.holder = candidate.isAdditional ? 'adicional' : 'propia';
  formState.includeInMyExpenses = true;
  formState.statementBalanceText = '';
  formState.statementDate = '';
  formState.paymentDueDate = '';
  formState.moreOpen = candidate.isAdditional;
  showDetectedPanel = false;
}

function openEditForm(acc: Account): void {
  const mode: AccountsTab = isCardAccountType(acc.type) ? 'tarjetas' : 'cuentas';
  activeTab = mode;
  formState.editingId = acc.id;
  formState.isOpen = true;
  formState.mode = mode;
  // Un solo campo Nombre: conserva el apodo si existía para no perder nada
  formState.name = acc.nickname?.trim() || acc.name;
  formState.bank = acc.bank;
  formState.bankNameCustom = acc.bankNameCustom ?? '';
  formState.type = acc.type;
  formState.last4 = acc.last4 ?? '';
  formState.cardNetwork = resolveAccountNetwork(acc);
  formState.cardStyle = getCardStylePreset(acc.cardStyle).id;
  formState.holder = acc.holder;
  formState.includeInMyExpenses = acc.includeInMyExpenses;
  formState.statementBalanceText =
    typeof acc.lastStatementBalanceCents === 'number'
      ? (acc.lastStatementBalanceCents / 100).toFixed(2)
      : '';
  formState.statementDate = acc.lastStatementDate ?? '';
  formState.paymentDueDate = acc.lastPaymentDueDate ?? '';
  formState.moreOpen = false;
}

function renderLivePreviewHtml(): string {
  const bankLabel = getBankDisplayLabel(formState.bank, formState.bankNameCustom);
  return renderTarjetaPixel({
    displayName: formState.name.trim() || 'Mi tarjeta',
    bankLabel,
    last4: formState.last4,
    network: formState.cardNetwork,
    styleId: formState.cardStyle,
  });
}

function updateLivePreview(container: HTMLElement): void {
  const slot = container.querySelector<HTMLElement>('[data-live-preview]');
  if (slot) {
    slot.innerHTML = renderLivePreviewHtml();
  }
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function renderAccountsView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const overview = evaluateCardsOverview({
    accounts: snap.accounts,
    transactions: snap.transactions,
  });

  const cardRows = overview.cards.filter((row) => isCardAccountType(row.account.type));
  const accountRows = overview.cards.filter((row) => !isCardAccountType(row.account.type));
  const localDetectedFallback = showDetectedPanel
    ? detectUnregisteredCardsFromLocalTransactions(snap.transactions, snap.accounts)
    : [];
  const detectedCandidates =
    scannedCardCandidates !== null ? scannedCardCandidates : localDetectedFallback;
  const detectedBankCount =
    scannedCardCandidates !== null
      ? scannedCardBankCount
      : new Set(localDetectedFallback.map((c) => c.bankLabel.toLowerCase())).size;

  let activeCardIndex = 0;
  if (cardRows.length > 0 && lastViewedCardId) {
    const foundIdx = cardRows.findIndex((r) => r.account.id === lastViewedCardId);
    if (foundIdx >= 0) {
      activeCardIndex = foundIdx;
    } else {
      saveLastViewedCardId(cardRows[0].account.id);
    }
  } else if (cardRows.length > 0) {
    saveLastViewedCardId(cardRows[0].account.id);
  }

  const cardTypeChoices: AccountType[] =
    formState.type === 'por_confirmar'
      ? ['credito', 'debito', 'por_confirmar']
      : ['credito', 'debito'];

  const cardFormHtml =
    formState.isOpen && formState.mode === 'tarjetas'
      ? `
        <div class="ra-sticky-preview">
          <div data-live-preview>
            ${renderLivePreviewHtml()}
          </div>
        </div>

        <div class="ra-card">
          <div class="ra-field">
            <label class="ra-label" for="acc-name">${escapeHtml(tr('accounts.nameLabel'))}</label>
            <input id="acc-name" class="ra-input" type="text" value="${escapeHtml(formState.name)}" data-acc="name" />
          </div>

          <div class="ra-field">
            <label class="ra-label" for="acc-bank">${escapeHtml(tr('accounts.bankLabel'))}</label>
            <select id="acc-bank" class="ra-select" data-acc="bank">
              ${ALL_ACCOUNT_BANKS.map(
                (b) =>
                  `<option value="${b}"${formState.bank === b ? ' selected' : ''}>${escapeHtml(
                    getBankDisplayLabel(b, null),
                  )}</option>`,
              ).join('')}
            </select>
          </div>

          ${
            formState.bank === 'Otro'
              ? `
            <div class="ra-field">
              <label class="ra-label" for="acc-bank-custom">${escapeHtml(tr('accounts.otherBankLabel'))}</label>
              <input id="acc-bank-custom" class="ra-input" type="text" value="${escapeHtml(formState.bankNameCustom)}" data-acc="bankNameCustom" />
            </div>
          `
              : ''
          }

          <div class="ra-field">
            <label class="ra-label" for="acc-last4">${escapeHtml(tr('accounts.last4Label'))}</label>
            <input id="acc-last4" class="ra-input" type="text" inputmode="numeric" maxlength="4" value="${escapeHtml(formState.last4)}" data-acc="last4" />
          </div>

          <div class="ra-field">
            <span class="ra-label">${escapeHtml(tr('accounts.typeLabel'))}</span>
            <div class="${cardTypeChoices.length === 3 ? 'ra-tabs' : 'ra-tabs-2'}">
              ${cardTypeChoices
                .map(
                  (t) => `
                <button
                  type="button"
                  class="ra-tab${formState.type === t ? ' is-active' : ''}"
                  data-pick-type="${t}"
                >${escapeHtml(getAccountTypeLabel(t))}</button>
              `,
                )
                .join('')}
            </div>
          </div>

          <div class="ra-swatch-row" role="radiogroup" aria-label="${escapeHtml(tr('accounts.colorLabel'))}">
            ${CARD_STYLE_PRESETS.map(
              (preset) => `
              <button
                type="button"
                role="radio"
                aria-checked="${formState.cardStyle === preset.id ? 'true' : 'false'}"
                aria-label="${escapeHtml(preset.label)}"
                class="ra-swatch-square${formState.cardStyle === preset.id ? ' is-selected' : ''}"
                style="background-color:${escapeHtml(preset.bg)}"
                data-pick-style="${preset.id}"
              ></button>
            `,
            ).join('')}
          </div>

          <div class="ra-net-row" role="group" aria-label="Red de tarjeta">
            ${SELECTABLE_CARD_NETWORKS.map(
              (net) => `
              <button
                type="button"
                aria-pressed="${formState.cardNetwork === net ? 'true' : 'false'}"
                aria-label="${escapeHtml(CARD_NETWORK_LABELS[net])}"
                class="ra-net-btn${formState.cardNetwork === net ? ' is-selected' : ''}"
                data-pick-network="${net}"
              >${renderPixelNetworkBadge(net, '#111111')}</button>
            `,
            ).join('')}
          </div>

          <details class="ra-disclosure" data-acc-more${formState.moreOpen ? ' open' : ''}>
            <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
            <div class="ra-disclosure-body">
              <div class="ra-field">
                <label class="ra-label" for="acc-holder">${escapeHtml(tr('accounts.holderLabel'))}</label>
                <select id="acc-holder" class="ra-select" data-acc="holder">
                  ${(['propia', 'adicional'] as AccountHolder[])
                    .map(
                      (h) =>
                        `<option value="${h}"${formState.holder === h ? ' selected' : ''}>${escapeHtml(
                          getAccountHolderLabel(h),
                        )}</option>`,
                    )
                    .join('')}
                </select>
              </div>

              ${
                formState.holder === 'adicional'
                  ? `
                <label class="ra-checkbox-row">
                  <input type="checkbox" data-acc="includeInMyExpenses" ${formState.includeInMyExpenses ? 'checked' : ''} />
                  <span>${escapeHtml(tr('accounts.includeExpenses'))}</span>
                </label>
              `
                  : ''
              }

              <div class="ra-field">
                <label class="ra-label" for="acc-stmt-bal">${escapeHtml(tr('accounts.statementBalance'))}</label>
                <div class="ra-money-wrap">
                  <span class="ra-money-prefix">$</span>
                  <input id="acc-stmt-bal" class="ra-input" type="text" inputmode="decimal" value="${escapeHtml(formState.statementBalanceText)}" data-acc="statementBalance" />
                </div>
              </div>

              <div class="ra-grid-2">
                <div class="ra-field">
                  <label class="ra-label" for="acc-stmt-date">${escapeHtml(tr('txForm.date'))}</label>
                  <input id="acc-stmt-date" class="ra-input" type="date" value="${escapeHtml(formState.statementDate)}" data-acc="statementDate" />
                </div>
                <div class="ra-field">
                  <label class="ra-label" for="acc-due-date">${escapeHtml(tr('accounts.statementDue'))}</label>
                  <input id="acc-due-date" class="ra-input" type="date" value="${escapeHtml(formState.paymentDueDate)}" data-acc="paymentDueDate" />
                </div>
              </div>
            </div>
          </details>

          ${renderBoton({ label: tr('common.save'), variant: 'primary', fullWidth: true, attrs: 'data-action="save-acc"' })}

          <div class="ra-row-between">
            <button type="button" class="ra-btn-ghost" data-action="cancel-acc">${escapeHtml(tr('common.cancel'))}</button>
            ${
              formState.editingId
                ? `<button type="button" class="ra-btn-ghost ra-btn-danger-ghost" data-delete-acc="${escapeHtml(formState.editingId)}">${escapeHtml(tr('common.delete'))}</button>`
                : ''
            }
          </div>
        </div>
      `
      : '';

  const accountFormHtml =
    formState.isOpen && formState.mode === 'cuentas'
      ? renderTarjeta({
          eyebrow: formState.editingId ? tr('accounts.editAccount') : tr('accounts.newAccount'),
          content: `
            <div class="ra-field">
              <label class="ra-label" for="acc-name">${escapeHtml(tr('accounts.nameLabel'))}</label>
              <input id="acc-name" class="ra-input" type="text" value="${escapeHtml(formState.name)}" data-acc="name" />
            </div>

            <div class="ra-field">
              <label class="ra-label" for="acc-bank">${escapeHtml(tr('accounts.bankLabel'))}</label>
              <select id="acc-bank" class="ra-select" data-acc="bank">
                ${ALL_ACCOUNT_BANKS.map(
                  (b) =>
                    `<option value="${b}"${formState.bank === b ? ' selected' : ''}>${escapeHtml(
                      getBankDisplayLabel(b, null),
                    )}</option>`,
                ).join('')}
              </select>
            </div>

            ${
              formState.bank === 'Otro'
                ? `
              <div class="ra-field">
                <label class="ra-label" for="acc-bank-custom">${escapeHtml(tr('accounts.otherBankLabel'))}</label>
                <input id="acc-bank-custom" class="ra-input" type="text" value="${escapeHtml(formState.bankNameCustom)}" data-acc="bankNameCustom" />
              </div>
            `
                : ''
            }

            <div class="ra-grid-2">
              <div class="ra-field">
                <label class="ra-label" for="acc-type">${escapeHtml(tr('accounts.typeLabel'))}</label>
                <select id="acc-type" class="ra-select" data-acc="type">
                  ${BANK_ACCOUNT_TYPES.map(
                    (t) =>
                      `<option value="${t}"${formState.type === t ? ' selected' : ''}>${escapeHtml(
                        getAccountTypeLabel(t),
                      )}</option>`,
                  ).join('')}
                </select>
              </div>
              <div class="ra-field">
                <label class="ra-label" for="acc-last4">${escapeHtml(tr('accounts.last4Label'))}</label>
                <input id="acc-last4" class="ra-input" type="text" inputmode="numeric" maxlength="4" value="${escapeHtml(formState.last4)}" data-acc="last4" />
              </div>
            </div>

            <details class="ra-disclosure" data-acc-more${formState.moreOpen ? ' open' : ''}>
              <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
              <div class="ra-disclosure-body">
                <div class="ra-field">
                  <label class="ra-label" for="acc-holder">${escapeHtml(tr('accounts.holderLabel'))}</label>
                  <select id="acc-holder" class="ra-select" data-acc="holder">
                    ${(['propia', 'adicional'] as AccountHolder[])
                      .map(
                        (h) =>
                          `<option value="${h}"${formState.holder === h ? ' selected' : ''}>${escapeHtml(
                            getAccountHolderLabel(h),
                          )}</option>`,
                      )
                      .join('')}
                  </select>
                </div>

                ${
                  formState.holder === 'adicional'
                    ? `
                  <label class="ra-checkbox-row">
                    <input type="checkbox" data-acc="includeInMyExpenses" ${formState.includeInMyExpenses ? 'checked' : ''} />
                    <span>${escapeHtml(tr('accounts.includeExpenses'))}</span>
                  </label>
                `
                    : ''
                }
              </div>
            </details>

            ${renderBoton({ label: tr('common.save'), variant: 'primary', fullWidth: true, attrs: 'data-action="save-acc"' })}

            <div class="ra-row-between">
              <button type="button" class="ra-btn-ghost" data-action="cancel-acc">${escapeHtml(tr('common.cancel'))}</button>
              ${
                formState.editingId
                  ? `<button type="button" class="ra-btn-ghost ra-btn-danger-ghost" data-delete-acc="${escapeHtml(formState.editingId)}">${escapeHtml(tr('common.delete'))}</button>`
                  : ''
              }
            </div>
          `,
        })
      : '';

  const scanPercent =
    cardScanProgress && cardScanProgress.totalUnits > 0
      ? Math.round((cardScanProgress.completedUnits / cardScanProgress.totalUnits) * 100)
      : 15;

  const detectedPanelHtml =
    activeTab === 'tarjetas' && showDetectedPanel && !formState.isOpen
      ? renderTarjeta({
          eyebrow: tr('accounts.detectedTitle'),
          content: isScanningCards
            ? `
                <div class="ra-muted">${escapeHtml(tr('accounts.detecting'))}</div>
                ${renderBarra({ percent: scanPercent })}
              `
            : detectedCandidates.length === 0
              ? `
                <div class="ra-muted">${escapeHtml(tr('accounts.detectedEmpty'))}</div>
                ${renderBoton({
                  label: tr('common.close'),
                  variant: 'secondary',
                  fullWidth: true,
                  attrs: 'data-action="close-detected"',
                })}
              `
              : `
                <div style="font-weight:600">
                  ${escapeHtml(tr('accounts.detectedTitle'))}: ${detectedCandidates.length} (${detectedBankCount})
                </div>
                <div class="ra-hairline-list">
                  ${detectedCandidates
                    .map(
                      (cand) => `
                    <button type="button" class="ra-list-row" data-pick-detected="${escapeHtml(cand.key)}">
                      <div style="min-width:0;flex:1">
                        <div style="font-weight:600">${escapeHtml(cand.bankLabel)} · •••• ${escapeHtml(cand.last4)}</div>
                        <div class="ra-muted">
                          ${escapeHtml(formatTxCount(cand.txCount))}${
                            cand.inferredNetwork ? ` · ${escapeHtml(CARD_NETWORK_LABELS[cand.inferredNetwork])}` : ''
                          }
                        </div>
                      </div>
                      <div class="ra-row" style="flex-shrink:0;gap:6px">
                        ${cand.isAdditional ? `<span class="ra-tag">${escapeHtml(getAccountHolderLabel('adicional'))}</span>` : ''}
                        <span class="ra-muted">›</span>
                      </div>
                    </button>
                  `,
                    )
                    .join('')}
                </div>
                ${renderBoton({
                  label: tr('accounts.addDetectedBtn'),
                  variant: 'primary',
                  fullWidth: true,
                  attrs: 'data-action="add-all-detected"',
                })}
                <button type="button" class="ra-btn-ghost" data-action="close-detected">${escapeHtml(tr('common.close'))}</button>
              `,
        })
      : '';

  let cardsTabContentHtml = '';
  if (formState.isOpen && formState.mode === 'tarjetas') {
    cardsTabContentHtml = cardFormHtml;
  } else if (cardRows.length === 0) {
    cardsTabContentHtml = `
      <div class="ra-card-stack-wrap">
        <button type="button" class="ra-card-empty" data-action="new-card">
          ${escapeHtml(tr('accounts.addCard'))}
        </button>
      </div>

      ${detectedPanelHtml}

      <details class="ra-disclosure" data-stack-more${stackMoreOpen ? ' open' : ''}>
        <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
        <div class="ra-disclosure-body">
          ${renderBoton({
            label: tr('accounts.detectFromMail'),
            variant: 'secondary',
            fullWidth: true,
            attrs: 'data-action="detect-from-emails"',
          })}
        </div>
      </details>
    `;
  } else {
    const visibleDepthCount = Math.min(cardRows.length, 3);
    const stackEntries: Array<{ depth: number; index: number; row: (typeof cardRows)[number] }> = [];
    for (let d = visibleDepthCount - 1; d >= 0; d -= 1) {
      const idx = (activeCardIndex + d) % cardRows.length;
      stackEntries.push({ depth: d, index: idx, row: cardRows[idx] });
    }

    const frontRow = cardRows[activeCardIndex];
    const frontAcc = frontRow.account;
    const extraInfoParts: string[] = [];
    if (frontRow.statementDate) {
      extraInfoParts.push(`${formatDateForLocale(frontRow.statementDate)}`);
    }
    if (frontRow.paymentDueDate) {
      extraInfoParts.push(`${tr('accounts.statementDue')}: ${formatDateForLocale(frontRow.paymentDueDate)}`);
    }

    cardsTabContentHtml = `
      <div class="ra-card-stack-wrap">
        <div
          class="ra-card-stack depth-${visibleDepthCount}"
          data-card-stack
          aria-label="Tarjetas"
        >
          <div class="ra-card-stack-stage">
            ${stackEntries
              .map(({ depth, index, row }) => {
                const acc = row.account;
                const bankDisplay = getBankDisplayLabel(acc.bank, acc.bankNameCustom);
                const network = resolveAccountNetwork(acc);
                const labelAction =
                  depth === 0
                    ? `Editar ${row.displayName}`
                    : `Ver ${row.displayName}`;
                return `
                  <button
                    type="button"
                    class="ra-stack-card"
                    data-depth="${depth}"
                    data-card-index="${index}"
                    data-card-id="${escapeHtml(acc.id)}"
                    aria-label="${escapeHtml(labelAction)}"
                  >
                    ${renderTarjetaPixel({
                      displayName: row.displayName,
                      bankLabel: bankDisplay,
                      last4: acc.last4,
                      network,
                      styleId: acc.cardStyle ?? DEFAULT_CARD_STYLE,
                    })}
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="ra-stack-controls">
          <div class="ra-stack-indicator">
            <span class="ra-stack-counter">${escapeHtml(tr('dashboard.slideCounter', { current: activeCardIndex + 1, total: cardRows.length }))}</span>
            ${
              cardRows.length > 1
                ? `
              <div class="ra-stack-dots" role="tablist" aria-label="Cambiar tarjeta">
                ${cardRows
                  .map(
                    (row, idx) => `
                  <button
                    type="button"
                    class="ra-stack-dot${idx === activeCardIndex ? ' is-active' : ''}"
                    data-dot-index="${idx}"
                    aria-label="${escapeHtml(row.displayName)}"
                    aria-selected="${idx === activeCardIndex ? 'true' : 'false'}"
                  ></button>
                `,
                  )
                  .join('')}
              </div>
            `
                : ''
            }
          </div>

          <button
            type="button"
            class="ra-btn ra-btn-primary ra-btn-plus"
            data-action="new-card"
            aria-label="Agregar tarjeta"
          >+</button>
        </div>
      </div>

      ${detectedPanelHtml}

      <details class="ra-disclosure" data-stack-more${stackMoreOpen ? ' open' : ''}>
        <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
        <div class="ra-disclosure-body">
          <div class="ra-hairline-list">
            <div class="ra-list-row" style="cursor:default">
              <span class="ra-muted">${escapeHtml(tr('summary.spent'))} (${escapeHtml(frontRow.displayName)})</span>
              <strong style="font-variant-numeric:tabular-nums">${formatCentsToUsd(frontRow.spentTotalCents)}</strong>
            </div>
            ${
              frontRow.isCreditCard
                ? `
              <div class="ra-list-row" style="cursor:default">
                <span class="ra-muted">${escapeHtml(tr('accounts.statementBalance'))}</span>
                <strong style="font-variant-numeric:tabular-nums">${
                  frontRow.debtCents !== null ? formatCentsToUsd(frontRow.debtCents) : '—'
                }</strong>
              </div>
            `
                : ''
            }
            <div class="ra-list-row" style="cursor:default">
              <span class="ra-muted">${escapeHtml(tr('summary.spent'))}</span>
              <strong style="font-variant-numeric:tabular-nums">${formatCentsToUsd(overview.totalSpentAllCardsCents)}</strong>
            </div>
          </div>

          ${
            extraInfoParts.length > 0
              ? `<div class="ra-muted">${escapeHtml(extraInfoParts.join(' · '))}</div>`
              : ''
          }

          ${
            frontAcc.holder === 'adicional'
              ? `
            <label class="ra-checkbox-row">
              <input type="checkbox" data-toggle-include="${escapeHtml(frontAcc.id)}" ${frontAcc.includeInMyExpenses ? 'checked' : ''} />
              <span>${escapeHtml(tr('accounts.includeExpenses'))}</span>
            </label>
          `
              : ''
          }

          ${renderBoton({
            label: tr('accounts.detectFromMail'),
            variant: 'secondary',
            fullWidth: true,
            attrs: 'data-action="detect-from-emails"',
          })}
        </div>
      </details>
    `;
  }

  let accountsTabContentHtml = '';
  if (formState.isOpen && formState.mode === 'cuentas') {
    accountsTabContentHtml = accountFormHtml;
  } else if (accountRows.length === 0) {
    accountsTabContentHtml = `
      <div class="ra-hairline-list">
        <div class="ra-list-row" style="cursor:default">
          <span class="ra-muted">${escapeHtml(tr('accounts.noAccounts'))}</span>
        </div>
      </div>
      ${renderBoton({
        label: tr('accounts.addAccount'),
        variant: 'primary',
        fullWidth: true,
        attrs: 'data-action="new-account"',
      })}
    `;
  } else {
    accountsTabContentHtml = `
      <div class="ra-hairline-list">
        ${accountRows
          .map((row) => {
            const acc = row.account;
            const bankDisplay = getBankDisplayLabel(acc.bank, acc.bankNameCustom);
            const digits = (acc.last4 ?? '').replace(/\D/g, '').slice(-4);
            const tailText = digits ? formatMaskedCardLast4(digits) : '';
            return `
              <button type="button" class="ra-list-row" data-edit-acc="${escapeHtml(acc.id)}">
                <div style="min-width:0;flex:1">
                  <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                    ${escapeHtml(row.displayName)}
                  </div>
                  <div class="ra-muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                    ${escapeHtml(bankDisplay)}
                  </div>
                </div>
                <div class="ra-row" style="flex-shrink:0;gap:6px">
                  ${
                    tailText
                      ? `<span class="ra-muted" style="font-family:var(--ra-font-display);font-weight:700">${escapeHtml(tailText)}</span>`
                      : ''
                  }
                  <span class="ra-muted">›</span>
                </div>
              </button>
            `;
          })
          .join('')}
      </div>

      <div style="display:flex;justify-content:flex-end">
        <button
          type="button"
          class="ra-btn ra-btn-primary ra-btn-plus"
          data-action="new-account"
          aria-label="Agregar cuenta"
        >+</button>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="ra-tabs-2" role="tablist" aria-label="${escapeHtml(tr('screen.cuentas'))}">
      <button
        type="button"
        role="tab"
        aria-selected="${activeTab === 'tarjetas' ? 'true' : 'false'}"
        class="ra-tab${activeTab === 'tarjetas' ? ' is-active' : ''}"
        data-tab="tarjetas"
      >${escapeHtml(tr('accounts.tabCards'))}</button>
      <button
        type="button"
        role="tab"
        aria-selected="${activeTab === 'cuentas' ? 'true' : 'false'}"
        class="ra-tab${activeTab === 'cuentas' ? ' is-active' : ''}"
        data-tab="cuentas"
      >${escapeHtml(tr('accounts.tabAccounts'))}</button>
    </div>

    ${activeTab === 'tarjetas' ? cardsTabContentHtml : accountsTabContentHtml}
  `;

  // --- Pestañas ---
  container.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.tab as AccountsTab;
      if (next === activeTab) return;
      soundService.playClick();
      activeTab = next;
      formState.isOpen = false;
      showDetectedPanel = false;
      renderAccountsView(container, app);
    });
  });

  // --- Persistencia de <details> ---
  container.querySelector<HTMLDetailsElement>('[data-stack-more]')?.addEventListener('toggle', (e) => {
    stackMoreOpen = (e.currentTarget as HTMLDetailsElement).open;
  });

  container.querySelector<HTMLDetailsElement>('[data-acc-more]')?.addEventListener('toggle', (e) => {
    formState.moreOpen = (e.currentTarget as HTMLDetailsElement).open;
  });

  // --- Pila de tarjetas: gestos verticales, tap en tarjeta detrás, tap en frente, puntos ---
  const stackEl = container.querySelector<HTMLElement>('[data-card-stack]');
  if (stackEl && cardRows.length > 0) {
    const switchCardTo = (nextIdx: number): void => {
      const normalized = ((nextIdx % cardRows.length) + cardRows.length) % cardRows.length;
      if (normalized === activeCardIndex) return;
      soundService.playClick();
      saveLastViewedCardId(cardRows[normalized].account.id);
      renderAccountsView(container, app);
    };

    const frontCardEl = stackEl.querySelector<HTMLButtonElement>('.ra-stack-card[data-depth="0"]');
    let pointerActive = false;
    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let dragging = false;
    let suppressClick = false;
    let animating = false;

    stackEl.addEventListener('pointerdown', (e) => {
      if (animating || e.button > 0) return;
      const targetBtn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>('.ra-stack-card');
      if (!targetBtn || targetBtn.dataset.depth !== '0') return;
      pointerActive = true;
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startTime = performance.now();
      dragging = false;
    });

    stackEl.addEventListener('pointermove', (e) => {
      if (!pointerActive || e.pointerId !== pointerId || !frontCardEl) return;
      const dy = e.clientY - startY;
      const dx = e.clientX - startX;

      if (!dragging) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
          dragging = true;
          frontCardEl.classList.add('is-dragging');
          try {
            stackEl.setPointerCapture(e.pointerId);
          } catch {
            // Ignorar si pointer capture no aplica
          }
        } else {
          return;
        }
      }

      if (cardRows.length <= 1) {
        const damped = Math.max(-24, Math.min(24, dy * 0.25));
        frontCardEl.style.transform = `translate3d(0, ${damped}px, 0)`;
        return;
      }

      const clamped = Math.max(-96, Math.min(96, dy * 0.6));
      const fade = 1 - Math.min(0.28, Math.abs(clamped) / 300);
      frontCardEl.style.transform = `translate3d(0, ${clamped}px, 0)`;
      frontCardEl.style.opacity = String(fade);
    });

    const finishDrag = (e: PointerEvent, cancelled: boolean): void => {
      if (!pointerActive || e.pointerId !== pointerId) return;
      pointerActive = false;
      try {
        if (stackEl.hasPointerCapture(e.pointerId)) {
          stackEl.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignorar
      }
      pointerId = null;

      if (!dragging || !frontCardEl) {
        return;
      }

      const dy = e.clientY - startY;
      const dt = Math.max(1, performance.now() - startTime);
      const velocity = Math.abs(dy) / dt;
      dragging = false;
      suppressClick = true;
      window.setTimeout(() => {
        suppressClick = false;
      }, 60);

      frontCardEl.classList.remove('is-dragging');

      const passedThreshold =
        !cancelled &&
        cardRows.length > 1 &&
        (Math.abs(dy) >= 42 || (Math.abs(dy) >= 22 && velocity >= 0.35));

      if (!passedThreshold) {
        frontCardEl.style.transform = '';
        frontCardEl.style.opacity = '';
        return;
      }

      // Deslizar hacia ABAJO → frente pasa atrás (siguiente tarjeta al frente)
      // Deslizar hacia ARRIBA → regresa la tarjeta anterior al frente
      const nextIdx = dy > 0 ? activeCardIndex + 1 : activeCardIndex - 1;
      if (prefersReducedMotion()) {
        switchCardTo(nextIdx);
        return;
      }

      animating = true;
      frontCardEl.style.transform =
        dy > 0 ? 'translate3d(0, 68px, 0) scale(0.95)' : 'translate3d(0, -44px, 0) scale(0.94)';
      frontCardEl.style.opacity = '0';

      window.setTimeout(() => {
        animating = false;
        switchCardTo(nextIdx);
      }, 180);
    };

    stackEl.addEventListener('pointerup', (e) => finishDrag(e, false));
    stackEl.addEventListener('pointercancel', (e) => finishDrag(e, true));

    stackEl.querySelectorAll<HTMLButtonElement>('.ra-stack-card').forEach((cardBtn) => {
      cardBtn.addEventListener('click', () => {
        if (suppressClick || animating) return;
        const depth = Number(cardBtn.dataset.depth ?? '0');
        const idx = Number(cardBtn.dataset.cardIndex ?? '0');
        if (depth === 0) {
          const acc = cardRows[activeCardIndex]?.account;
          if (!acc) return;
          soundService.playClick();
          showDetectedPanel = false;
          openEditForm(acc);
          renderAccountsView(container, app);
        } else {
          switchCardTo(idx);
        }
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-dot-index]').forEach((dot) => {
      dot.addEventListener('click', () => {
        const idx = Number(dot.dataset.dotIndex ?? '0');
        switchCardTo(idx);
      });
    });
  }

  // --- Agregar / detectar ---
  container.querySelector('[data-action="new-card"]')?.addEventListener('click', () => {
    soundService.playClick();
    showDetectedPanel = false;
    openNewForm('tarjetas');
    renderAccountsView(container, app);
  });

  container.querySelector('[data-action="new-account"]')?.addEventListener('click', () => {
    soundService.playClick();
    openNewForm('cuentas');
    renderAccountsView(container, app);
  });

  container.querySelector('[data-action="detect-from-emails"]')?.addEventListener('click', async () => {
    soundService.playClick();
    formState.isOpen = false;
    showDetectedPanel = true;
    isScanningCards = true;
    cardScanProgress = { completedUnits: 0, totalUnits: 1, scannedMessages: 0 };
    renderAccountsView(container, app);

    try {
      const scanRes = await detectAllCardsFromConnectedGmails(app.store, {
        onProgress: (prog) => {
          cardScanProgress = prog;
          renderAccountsView(container, app);
        },
      });
      scannedCardCandidates = scanRes.summary.candidates;
      scannedCardBankCount = scanRes.summary.bankCount;
    } finally {
      isScanningCards = false;
      renderAccountsView(container, app);
    }
  });

  container.querySelector('[data-action="add-all-detected"]')?.addEventListener('click', async () => {
    if (detectedCandidates.length === 0) return;
    const nowIso = getNowIsoElSalvador();
    let lastAddedId: string | null = null;

    for (const cand of detectedCandidates) {
      const savedId = generateId('acc');
      lastAddedId = savedId;
      const newAcc: Account = {
        id: savedId,
        name: `${cand.bankLabel} ${cand.last4}`,
        nickname: null,
        bank: cand.bank,
        bankNameCustom: cand.bankNameCustom,
        cardBrand: cand.inferredNetwork ? cand.inferredNetwork.toUpperCase() : null,
        cardNetwork: cand.inferredNetwork,
        cardStyle: DEFAULT_CARD_STYLE,
        type: cand.inferredType,
        last4: cand.last4,
        holder: cand.isAdditional ? 'adicional' : 'propia',
        includeInMyExpenses: true,
        lastStatementBalanceCents: null,
        lastStatementMinimumPaymentCents: null,
        lastStatementDate: null,
        lastPaymentDueDate: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await app.store.saveAccount(newAcc);

      const bankMatchKey = (newAcc.bankNameCustom?.trim() || newAcc.bank).toLowerCase();
      for (const tx of snap.transactions) {
        if (tx.accountId || tx.detectedLast4 !== cand.last4 || !tx.detectedBank) continue;
        const txBankLower = tx.detectedBank.trim().toLowerCase();
        if (txBankLower === bankMatchKey || txBankLower.includes(bankMatchKey)) {
          await app.store.saveTransaction({
            ...tx,
            accountId: savedId,
            updatedAt: nowIso,
          });
        }
      }
    }

    if (lastAddedId) {
      saveLastViewedCardId(lastAddedId);
    }
    scannedCardCandidates = null;
    scannedCardBankCount = 0;
    showDetectedPanel = false;
    soundService.playSave();
    await app.reloadAndRender();
  });

  container.querySelector('[data-action="close-detected"]')?.addEventListener('click', () => {
    soundService.playClick();
    showDetectedPanel = false;
    scannedCardCandidates = null;
    scannedCardBankCount = 0;
    renderAccountsView(container, app);
  });

  container.querySelectorAll<HTMLButtonElement>('[data-pick-detected]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cand = detectedCandidates.find((c) => c.key === btn.dataset.pickDetected);
      if (!cand) return;
      soundService.playClick();
      openFromDetectedCandidate(cand);
      renderAccountsView(container, app);
    });
  });

  // --- Formulario con vista previa en tiempo real ---
  container.querySelector('[data-action="cancel-acc"]')?.addEventListener('click', () => {
    soundService.playClick();
    formState.isOpen = false;
    renderAccountsView(container, app);
  });

  container.querySelector<HTMLInputElement>('[data-acc="name"]')?.addEventListener('input', (e) => {
    formState.name = (e.target as HTMLInputElement).value;
    updateLivePreview(container);
  });

  container
    .querySelector<HTMLSelectElement>('[data-acc="bank"]')
    ?.addEventListener('change', (e) => {
      formState.bank = (e.target as HTMLSelectElement).value as AccountBank;
      renderAccountsView(container, app);
    });

  container
    .querySelector<HTMLInputElement>('[data-acc="bankNameCustom"]')
    ?.addEventListener('input', (e) => {
      formState.bankNameCustom = (e.target as HTMLInputElement).value;
      updateLivePreview(container);
    });

  container
    .querySelector<HTMLSelectElement>('[data-acc="type"]')
    ?.addEventListener('change', (e) => {
      formState.type = (e.target as HTMLSelectElement).value as AccountType;
    });

  container.querySelectorAll<HTMLButtonElement>('[data-pick-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      formState.type = btn.dataset.pickType as AccountType;
      container.querySelectorAll<HTMLButtonElement>('[data-pick-type]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.pickType === formState.type);
      });
    });
  });

  container
    .querySelector<HTMLInputElement>('[data-acc="last4"]')
    ?.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      const clean = el.value.replace(/\D/g, '').slice(0, 4);
      formState.last4 = clean;
      if (el.value !== clean) el.value = clean;
      updateLivePreview(container);
    });

  container.querySelectorAll<HTMLButtonElement>('[data-pick-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      formState.cardStyle = btn.dataset.pickStyle as CardStyleId;
      container.querySelectorAll<HTMLButtonElement>('[data-pick-style]').forEach((b) => {
        const selected = b.dataset.pickStyle === formState.cardStyle;
        b.classList.toggle('is-selected', selected);
        b.setAttribute('aria-checked', selected ? 'true' : 'false');
      });
      updateLivePreview(container);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-pick-network]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      const clicked = btn.dataset.pickNetwork as CardNetwork;
      formState.cardNetwork = formState.cardNetwork === clicked ? null : clicked;
      container.querySelectorAll<HTMLButtonElement>('[data-pick-network]').forEach((b) => {
        const selected = b.dataset.pickNetwork === formState.cardNetwork;
        b.classList.toggle('is-selected', selected);
        b.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
      updateLivePreview(container);
    });
  });

  container
    .querySelector<HTMLSelectElement>('[data-acc="holder"]')
    ?.addEventListener('change', (e) => {
      formState.holder = (e.target as HTMLSelectElement).value as AccountHolder;
      if (formState.holder === 'propia') {
        formState.includeInMyExpenses = true;
      }
      formState.moreOpen = true;
      renderAccountsView(container, app);
    });

  container
    .querySelector<HTMLInputElement>('[data-acc="statementBalance"]')
    ?.addEventListener('input', (e) => {
      formState.statementBalanceText = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-acc="statementDate"]')
    ?.addEventListener('input', (e) => {
      formState.statementDate = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-acc="paymentDueDate"]')
    ?.addEventListener('input', (e) => {
      formState.paymentDueDate = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-acc="includeInMyExpenses"]')
    ?.addEventListener('change', (e) => {
      formState.includeInMyExpenses = (e.target as HTMLInputElement).checked;
    });

  container.querySelector('[data-action="save-acc"]')?.addEventListener('click', async () => {
    const cleanName = formState.name.trim();
    if (!cleanName) {
      soundService.playAlert();
      await showAlertDialog({
        title: 'Nombre requerido',
        message:
          formState.mode === 'tarjetas'
            ? 'Escribe un nombre para la tarjeta.'
            : 'Escribe un nombre para la cuenta.',
        icon: 'warning',
      });
      return;
    }

    let parsedStatementBalance: number | null = null;
    if (formState.mode === 'tarjetas' && formState.statementBalanceText.trim()) {
      parsedStatementBalance = parseUsdToCents(formState.statementBalanceText.trim());
      if (parsedStatementBalance === null || parsedStatementBalance < 0) {
        soundService.playAlert();
        await showAlertDialog({
          title: 'Saldo inválido',
          message: 'Escribe un monto válido para el pago de contado.',
          icon: 'warning',
        });
        return;
      }
    }

    const nowIso = getNowIsoElSalvador();
    const existing = formState.editingId
      ? snap.accounts.find((a) => a.id === formState.editingId) ?? null
      : null;

    const savedId = existing ? existing.id : generateId('acc');
    const cleanLast4 = formState.last4.replace(/\D/g, '').slice(0, 4) || null;
    const savedAccount: Account = {
      id: savedId,
      name: cleanName,
      nickname: null,
      bank: formState.bank,
      bankNameCustom: formState.bank === 'Otro' ? formState.bankNameCustom.trim() || null : null,
      cardBrand: existing?.cardBrand ?? null,
      cardNetwork: formState.mode === 'tarjetas' ? formState.cardNetwork : null,
      cardStyle: formState.mode === 'tarjetas' ? formState.cardStyle : null,
      type: formState.type,
      last4: cleanLast4,
      holder: formState.holder,
      includeInMyExpenses: formState.holder === 'propia' ? true : formState.includeInMyExpenses,
      lastStatementBalanceCents:
        formState.mode === 'tarjetas' ? parsedStatementBalance : null,
      lastStatementMinimumPaymentCents:
        formState.mode === 'tarjetas' ? (existing?.lastStatementMinimumPaymentCents ?? null) : null,
      lastStatementDate:
        formState.mode === 'tarjetas' ? formState.statementDate.trim() || null : null,
      lastPaymentDueDate:
        formState.mode === 'tarjetas' ? formState.paymentDueDate.trim() || null : null,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    };

    await app.store.saveAccount(savedAccount);

    if (!existing && formState.mode === 'tarjetas' && cleanLast4) {
      const bankMatchKey = (savedAccount.bankNameCustom?.trim() || savedAccount.bank).toLowerCase();
      for (const tx of snap.transactions) {
        if (tx.accountId || tx.detectedLast4 !== cleanLast4 || !tx.detectedBank) continue;
        const txBankLower = tx.detectedBank.trim().toLowerCase();
        if (txBankLower === bankMatchKey || txBankLower.includes(bankMatchKey)) {
          await app.store.saveTransaction({
            ...tx,
            accountId: savedId,
            updatedAt: nowIso,
          });
        }
      }
    }

    if (formState.mode === 'tarjetas') {
      saveLastViewedCardId(savedId);
    }

    soundService.playSave();
    formState.isOpen = false;
    scannedCardCandidates = null;
    scannedCardBankCount = 0;
    await app.reloadAndRender();
  });

  // --- Editar cuenta desde la lista de Cuentas ---
  container.querySelectorAll<HTMLButtonElement>('[data-edit-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const acc = snap.accounts.find((a) => a.id === btn.dataset.editAcc);
      if (acc) {
        soundService.playClick();
        showDetectedPanel = false;
        openEditForm(acc);
        renderAccountsView(container, app);
      }
    });
  });

  // --- Eliminar tarjeta o cuenta (dentro del formulario de edición) ---
  container.querySelectorAll<HTMLButtonElement>('[data-delete-acc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const acc = snap.accounts.find((a) => a.id === btn.dataset.deleteAcc);
      if (!acc) return;
      const isCard = isCardAccountType(acc.type);
      const ok = await showConfirmDialog({
        title: isCard ? 'Eliminar tarjeta' : 'Eliminar cuenta',
        message: isCard
          ? `¿Eliminar la tarjeta ${acc.nickname?.trim() || acc.name}? Los movimientos asociados quedarán sin tarjeta.`
          : `¿Eliminar la cuenta ${acc.nickname?.trim() || acc.name}? Los movimientos asociados quedarán sin cuenta.`,
        confirmLabel: 'Eliminar',
        cancelLabel: 'Cancelar',
        icon: 'warning',
      });
      if (!ok) return;
      await app.store.deleteAccount(acc.id);
      if (lastViewedCardId === acc.id) {
        saveLastViewedCardId(null);
      }
      if (formState.editingId === acc.id) {
        formState.isOpen = false;
      }
      soundService.playClick();
      await app.reloadAndRender();
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-toggle-include]').forEach((chk) => {
    chk.addEventListener('change', async () => {
      const acc = snap.accounts.find((a) => a.id === chk.dataset.toggleInclude);
      if (!acc) return;
      await app.store.saveAccount({
        ...acc,
        includeInMyExpenses: chk.checked,
        updatedAt: getNowIsoElSalvador(),
      });
      soundService.playClick();
      await app.reloadAndRender();
    });
  });
}
