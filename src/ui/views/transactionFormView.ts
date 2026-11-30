import {
  buildDedupeKey,
  findMatchingMerchantRule,
  normalizeMerchant,
} from '../../domain/merchantRules';
import { formatCentsToPlainDecimal, formatCentsToUsd, parseUsdToCents } from '../../domain/money';
import {
  buildElSalvadorIso,
  extractTimeHmFromIso,
  getNowIsoElSalvador,
} from '../../domain/payPeriod';
import {
  ALL_TRANSACTION_TYPES,
  type Transaction,
  type TransactionType,
} from '../../domain/types';
import { getCategoryDisplayName, getTxTypeLabel, tr } from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import { renderBoton, renderTarjeta } from '../components/index';
import { showAlertDialog, showConfirmDialog } from '../dialogs';
import { escapeHtml, generateId } from '../dom';
import { getCategoryIconName, renderPixelIcon } from '../icons';
import type { AppController } from '../types';

interface FormDraft {
  editingId: string | null;
  amountInput: string;
  merchant: string;
  categoryId: string | null;
  accountId: string | null;
  type: TransactionType;
  dateIso: string;
  timeHm: string;
  note: string;
  rememberRule: boolean;
  ruleAppliedHint: string | null;
  showMoreDetails: boolean;
}

let currentDraft: FormDraft | null = null;

export function resetTransactionFormDraft(): void {
  currentDraft = null;
}

function initDraft(app: AppController): FormDraft {
  const snap = app.getSnapshot();
  const editId = app.getEditingTransactionId();

  if (currentDraft && currentDraft.editingId === editId) {
    return currentDraft;
  }

  if (editId) {
    const existing = snap.transactions.find((t) => t.id === editId);
    if (existing) {
      currentDraft = {
        editingId: existing.id,
        amountInput: formatCentsToPlainDecimal(existing.amountCents),
        merchant: existing.merchant,
        categoryId: existing.categoryId,
        accountId: existing.accountId,
        type: existing.type,
        dateIso: existing.occurredAt.slice(0, 10),
        timeHm: extractTimeHmFromIso(existing.occurredAt),
        note: existing.note,
        rememberRule: false,
        ruleAppliedHint: null,
        showMoreDetails: true,
      };
      return currentDraft;
    }
  }

  const nowIso = getNowIsoElSalvador();
  const defaultAccount =
    snap.accounts.find((a) => a.holder === 'propia') ?? snap.accounts[0] ?? null;

  currentDraft = {
    editingId: null,
    amountInput: '',
    merchant: '',
    categoryId: null,
    accountId: defaultAccount ? defaultAccount.id : null,
    type: 'compra',
    dateIso: nowIso.slice(0, 10),
    timeHm: extractTimeHmFromIso(nowIso),
    note: '',
    rememberRule: false,
    ruleAppliedHint: null,
    showMoreDetails: false,
  };
  return currentDraft;
}

function appendKeypadChar(current: string, key: string): string {
  if (key === 'BACK') return current.slice(0, -1);
  if (key === '.') {
    if (current.includes('.')) return current;
    return current === '' ? '0.' : `${current}.`;
  }
  const dotIdx = current.indexOf('.');
  if (dotIdx !== -1 && current.length - dotIdx > 2) return current;
  if (current === '0') return key;
  if (current.length >= 10) return current;
  return `${current}${key}`;
}

export function renderTransactionFormView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const draft = initDraft(app);

  const parsedCents = draft.amountInput ? parseUsdToCents(draft.amountInput) : 0;
  const displayAmount = draft.amountInput === '' ? '$0.00' : `$${draft.amountInput}`;
  const canRememberRule = draft.merchant.trim().length > 0 && draft.categoryId !== null;

  container.innerHTML = `
    <div class="ra-amount-display" data-amount-display aria-label="${escapeHtml(tr('txForm.amountAria'))}">${escapeHtml(displayAmount)}</div>

    <div class="ra-keypad" aria-label="${escapeHtml(tr('txForm.keypadAria'))}">
      ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'BACK']
        .map(
          (k) => `
        <button type="button" class="ra-btn ra-btn-secondary ra-key" data-key="${k}">
          ${k === 'BACK' ? '⌫' : k}
        </button>
      `,
        )
        .join('')}
    </div>

    ${renderTarjeta({
      eyebrow: tr('txForm.categoryLabel'),
      content: `
        <div class="ra-cat-grid">
          ${snap.categories
            .map((cat) => {
              const label = getCategoryDisplayName(cat);
              return `
                <button
                  type="button"
                  class="ra-cat-btn${draft.categoryId === cat.id ? ' is-selected' : ''}"
                  data-pick-cat="${escapeHtml(cat.id)}"
                  title="${escapeHtml(label)}"
                >
                  ${renderPixelIcon(getCategoryIconName(cat.id), 20)}
                  <span>${escapeHtml(label)}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      `,
    })}

    <div class="ra-row">
      <div style="flex:1">
        ${renderBoton({
          label: draft.editingId ? tr('txForm.saveChanges') : tr('txForm.save'),
          variant: 'primary',
          fullWidth: true,
          attrs: 'data-action="save"',
        })}
      </div>
      ${renderBoton({
        label: draft.showMoreDetails ? tr('common.close') : tr('common.moreOptions'),
        variant: 'secondary',
        attrs: 'data-action="toggle-details"',
      })}
    </div>

    ${
      draft.showMoreDetails
        ? renderTarjeta({
            eyebrow: tr('common.moreOptions'),
            content: `
              <div class="ra-field">
                <label class="ra-label" for="tx-merchant">${escapeHtml(tr('txForm.merchant'))}</label>
                <input
                  id="tx-merchant"
                  type="text"
                  class="ra-input"
                  value="${escapeHtml(draft.merchant)}"
                  data-field="merchant"
                />
                ${
                  draft.ruleAppliedHint
                    ? `<div class="ra-banner"><span>${escapeHtml(draft.ruleAppliedHint)}</span></div>`
                    : ''
                }
              </div>

              ${
                canRememberRule
                  ? `
                <label class="ra-checkbox-row">
                  <input type="checkbox" data-field="rememberRule" ${draft.rememberRule ? 'checked' : ''} />
                  <span>${escapeHtml(tr('txForm.rememberRule'))}</span>
                </label>
              `
                  : ''
              }

              <div class="ra-field">
                <label class="ra-label" for="tx-type">${escapeHtml(tr('txForm.type'))}</label>
                <select id="tx-type" class="ra-select" data-field="type">
                  ${ALL_TRANSACTION_TYPES.map(
                    (t) =>
                      `<option value="${t}"${draft.type === t ? ' selected' : ''}>${escapeHtml(getTxTypeLabel(t))}</option>`,
                  ).join('')}
                </select>
              </div>

              <div class="ra-field">
                <label class="ra-label" for="tx-account">${escapeHtml(tr('txForm.account'))}</label>
                <select id="tx-account" class="ra-select" data-field="accountId">
                  <option value="">${escapeHtml(tr('txForm.noAccountOption'))}</option>
                  ${snap.accounts
                    .map(
                      (a) =>
                        `<option value="${escapeHtml(a.id)}"${draft.accountId === a.id ? ' selected' : ''}>${escapeHtml(a.nickname?.trim() || a.name)}${a.last4 ? ` (••${escapeHtml(a.last4)})` : ''}</option>`,
                    )
                    .join('')}
                </select>
              </div>

              <div class="ra-grid-2">
                <div class="ra-field">
                  <label class="ra-label" for="tx-date">${escapeHtml(tr('txForm.date'))}</label>
                  <input id="tx-date" type="date" class="ra-input" value="${escapeHtml(draft.dateIso)}" data-field="dateIso" />
                </div>
                <div class="ra-field">
                  <label class="ra-label" for="tx-time">${escapeHtml(tr('txForm.time'))}</label>
                  <input id="tx-time" type="time" class="ra-input" value="${escapeHtml(draft.timeHm)}" data-field="timeHm" />
                </div>
              </div>

              <div class="ra-field">
                <label class="ra-label" for="tx-note">${escapeHtml(tr('txForm.note'))}</label>
                <textarea id="tx-note" class="ra-textarea" data-field="note">${escapeHtml(draft.note)}</textarea>
              </div>
            `,
          })
        : ''
    }

    ${
      draft.editingId
        ? renderBoton({
            label: tr('txForm.deleteBtn'),
            variant: 'secondary',
            fullWidth: true,
            attrs: 'data-action="delete"',
          })
        : ''
    }
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      const key = btn.dataset.key ?? '';
      draft.amountInput = appendKeypadChar(draft.amountInput, key);
      const display = container.querySelector('[data-amount-display]');
      if (display) {
        display.textContent = draft.amountInput === '' ? '$0.00' : `$${draft.amountInput}`;
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-pick-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      const catId = btn.dataset.pickCat ?? null;
      draft.categoryId = draft.categoryId === catId ? null : catId;
      renderTransactionFormView(container, app);
    });
  });

  container.querySelector('[data-action="toggle-details"]')?.addEventListener('click', () => {
    soundService.playClick();
    draft.showMoreDetails = !draft.showMoreDetails;
    renderTransactionFormView(container, app);
  });

  const merchantInput = container.querySelector<HTMLInputElement>('[data-field="merchant"]');
  merchantInput?.addEventListener('input', (e) => {
    draft.merchant = (e.target as HTMLInputElement).value;
  });
  merchantInput?.addEventListener('change', () => {
    const matched = findMatchingMerchantRule(draft.merchant, snap.merchantRules);
    if (matched) {
      draft.categoryId = matched.categoryId;
      if (matched.accountId) {
        draft.accountId = matched.accountId;
      }
      const catObj = snap.categories.find((c) => c.id === matched.categoryId);
      const catName = catObj ? getCategoryDisplayName(catObj) : '';
      draft.ruleAppliedHint = tr('txForm.ruleApplied', { category: catName });
    } else {
      draft.ruleAppliedHint = null;
    }
    renderTransactionFormView(container, app);
  });

  container
    .querySelector<HTMLInputElement>('[data-field="rememberRule"]')
    ?.addEventListener('change', (e) => {
      draft.rememberRule = (e.target as HTMLInputElement).checked;
    });

  container
    .querySelector<HTMLSelectElement>('[data-field="type"]')
    ?.addEventListener('change', (e) => {
      draft.type = (e.target as HTMLSelectElement).value as TransactionType;
    });

  container
    .querySelector<HTMLSelectElement>('[data-field="accountId"]')
    ?.addEventListener('change', (e) => {
      draft.accountId = (e.target as HTMLSelectElement).value || null;
    });

  container
    .querySelector<HTMLInputElement>('[data-field="dateIso"]')
    ?.addEventListener('change', (e) => {
      draft.dateIso = (e.target as HTMLInputElement).value || draft.dateIso;
    });

  container
    .querySelector<HTMLInputElement>('[data-field="timeHm"]')
    ?.addEventListener('change', (e) => {
      draft.timeHm = (e.target as HTMLInputElement).value || draft.timeHm;
    });

  container
    .querySelector<HTMLTextAreaElement>('[data-field="note"]')
    ?.addEventListener('input', (e) => {
      draft.note = (e.target as HTMLTextAreaElement).value;
    });

  container.querySelector('[data-action="save"]')?.addEventListener('click', async () => {
    const amountCents = parseUsdToCents(draft.amountInput);
    if (amountCents === null || amountCents <= 0) {
      soundService.playAlert();
      await showAlertDialog({
        title: tr('txForm.amountRequiredTitle'),
        message: tr('txForm.amountRequiredMsg'),
        icon: 'warning',
      });
      return;
    }

    const nowIso = getNowIsoElSalvador();
    const existing = draft.editingId
      ? snap.transactions.find((t) => t.id === draft.editingId) ?? null
      : null;

    const occurredAt = buildElSalvadorIso(draft.dateIso, draft.timeHm);
    const id = existing ? existing.id : generateId('tx');
    const isComplete = Boolean(draft.categoryId && draft.accountId);

    const record: Transaction = {
      id,
      amountCents,
      currency: 'USD',
      merchant: draft.merchant.trim(),
      occurredAt,
      categoryId: draft.categoryId,
      accountId: draft.accountId,
      type: draft.type,
      note: draft.note.trim(),
      status: isComplete ? 'confirmado' : 'por_revisar',
      source: existing ? existing.source : 'manual',
      sourceRef: existing ? existing.sourceRef : null,
      dedupeKey: buildDedupeKey({
        occurredAt,
        amountCents,
        merchant: draft.merchant.trim(),
        accountId: draft.accountId,
        type: draft.type,
        source: existing ? existing.source : 'manual',
        uniqueHint: id,
      }),
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    };

    await app.store.saveTransaction(record);

    if (draft.rememberRule && draft.merchant.trim() && draft.categoryId) {
      await app.store.saveMerchantRule({
        id: generateId('rule'),
        merchantNormalized: normalizeMerchant(draft.merchant),
        merchantDisplay: draft.merchant.trim(),
        categoryId: draft.categoryId,
        accountId: draft.accountId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    soundService.playSave();
    resetTransactionFormDraft();
    app.clearEditingTransaction();
    app.closeWindow('nuevo_movimiento');
    await app.reloadAndRender();
  });

  container.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
    if (!draft.editingId) return;
    const confirmed = await showConfirmDialog({
      title: tr('txForm.deleteTitle'),
      message: tr('txForm.deleteMsg', { amount: formatCentsToUsd(parsedCents ?? 0) }),
      confirmLabel: tr('common.delete'),
      cancelLabel: tr('common.cancel'),
      icon: 'warning',
    });
    if (!confirmed) return;

    await app.store.deleteTransaction(draft.editingId);
    soundService.playClick();
    resetTransactionFormDraft();
    app.clearEditingTransaction();
    app.closeWindow('nuevo_movimiento');
    await app.reloadAndRender();
  });
}
