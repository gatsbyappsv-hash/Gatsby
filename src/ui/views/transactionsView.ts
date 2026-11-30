import { isExpenseType } from '../../domain/budget';
import { formatCentsToUsd } from '../../domain/money';
import { normalizeMerchant } from '../../domain/merchantRules';
import { extractTimeHmFromIso } from '../../domain/payPeriod';
import {
  ALL_TRANSACTION_TYPES,
  type Transaction,
  type TransactionType,
} from '../../domain/types';
import {
  formatDateForLocale,
  formatTxCount,
  getCategoryDisplayName,
  getTxTypeLabel,
  tr,
} from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import {
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderTarjeta,
} from '../components/index';
import { escapeHtml } from '../dom';
import type { AppController } from '../types';

interface TxFiltersState {
  search: string;
  dateFrom: string;
  dateTo: string;
  categoryId: string;
  accountId: string;
  type: TransactionType | 'ALL';
  showFilters: boolean;
}

const filters: TxFiltersState = {
  search: '',
  dateFrom: '',
  dateTo: '',
  categoryId: 'ALL',
  accountId: 'ALL',
  type: 'ALL',
  showFilters: false,
};

function applyFilters(transactions: readonly Transaction[]): Transaction[] {
  const q = normalizeMerchant(filters.search);
  return transactions.filter((tx) => {
    if (filters.type !== 'ALL' && tx.type !== filters.type) return false;
    if (filters.categoryId !== 'ALL') {
      if (filters.categoryId === 'NONE') {
        if (tx.categoryId !== null) return false;
      } else if (tx.categoryId !== filters.categoryId) {
        return false;
      }
    }
    if (filters.accountId !== 'ALL') {
      if (filters.accountId === 'NONE') {
        if (tx.accountId !== null) return false;
      } else if (tx.accountId !== filters.accountId) {
        return false;
      }
    }
    const dayIso = tx.occurredAt.slice(0, 10);
    if (filters.dateFrom && dayIso < filters.dateFrom) return false;
    if (filters.dateTo && dayIso > filters.dateTo) return false;
    if (q) {
      const hay = normalizeMerchant(`${tx.merchant} ${tx.note}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function groupByDay(transactions: readonly Transaction[]): Array<{
  dayIso: string;
  dayDisplay: string;
  items: Transaction[];
}> {
  const map = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    const key = tx.occurredAt.slice(0, 10);
    const list = map.get(key);
    if (list) list.push(tx);
    else map.set(key, [tx]);
  }

  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([dayIso, items]) => ({
      dayIso,
      dayDisplay: formatDateForLocale(`${dayIso}T00:00:00-06:00`),
      items,
    }));
}

export function renderTransactionsView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const filtered = applyFilters(snap.transactions);
  const grouped = groupByDay(filtered);

  const catMap = new Map(snap.categories.map((c) => [c.id, getCategoryDisplayName(c)]));
  const accMap = new Map(snap.accounts.map((a) => [a.id, a.nickname?.trim() || a.name]));

  const hasActiveFilter =
    Boolean(filters.search) ||
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    filters.categoryId !== 'ALL' ||
    filters.accountId !== 'ALL' ||
    filters.type !== 'ALL';

  container.innerHTML = `
    <div class="ra-row">
      <input
        type="search"
        class="ra-input"
        style="flex:1"
        placeholder="${escapeHtml(tr('txList.searchPlaceholder'))}"
        value="${escapeHtml(filters.search)}"
        data-filter="search"
      />
      ${renderBoton({
        label: filters.showFilters
          ? tr('common.close')
          : hasActiveFilter
            ? `${tr('txList.filters')}*`
            : tr('txList.filters'),
        variant: 'secondary',
        attrs: 'data-action="toggle-filters"',
      })}
    </div>

    ${
      hasActiveFilter
        ? `
      <div class="ra-row-between">
        <span class="ra-muted">${escapeHtml(formatTxCount(filtered.length))}</span>
        ${renderBoton({ label: tr('common.clear'), variant: 'secondary', attrs: 'data-action="clear-filters"' })}
      </div>
    `
        : ''
    }

    ${
      filters.showFilters
        ? renderTarjeta({
            eyebrow: tr('txList.filters'),
            content: `
              <div class="ra-grid-2">
                <div class="ra-field">
                  <label class="ra-label" for="f-from">${escapeHtml(tr('txList.from'))}</label>
                  <input id="f-from" type="date" class="ra-input" value="${escapeHtml(filters.dateFrom)}" data-filter="dateFrom" />
                </div>
                <div class="ra-field">
                  <label class="ra-label" for="f-to">${escapeHtml(tr('txList.to'))}</label>
                  <input id="f-to" type="date" class="ra-input" value="${escapeHtml(filters.dateTo)}" data-filter="dateTo" />
                </div>
              </div>
              <div class="ra-field">
                <label class="ra-label" for="f-cat">${escapeHtml(tr('txList.category'))}</label>
                <select id="f-cat" class="ra-select" data-filter="categoryId">
                  <option value="ALL"${filters.categoryId === 'ALL' ? ' selected' : ''}>${escapeHtml(tr('txList.all'))}</option>
                  <option value="NONE"${filters.categoryId === 'NONE' ? ' selected' : ''}>${escapeHtml(tr('common.noCategory'))}</option>
                  ${snap.categories
                    .map(
                      (c) =>
                        `<option value="${escapeHtml(c.id)}"${filters.categoryId === c.id ? ' selected' : ''}>${escapeHtml(getCategoryDisplayName(c))}</option>`,
                    )
                    .join('')}
                </select>
              </div>
              <div class="ra-field">
                <label class="ra-label" for="f-acc">${escapeHtml(tr('txList.account'))}</label>
                <select id="f-acc" class="ra-select" data-filter="accountId">
                  <option value="ALL"${filters.accountId === 'ALL' ? ' selected' : ''}>${escapeHtml(tr('txList.all'))}</option>
                  <option value="NONE"${filters.accountId === 'NONE' ? ' selected' : ''}>${escapeHtml(tr('common.noAccount'))}</option>
                  ${snap.accounts
                    .map(
                      (a) =>
                        `<option value="${escapeHtml(a.id)}"${filters.accountId === a.id ? ' selected' : ''}>${escapeHtml(a.nickname?.trim() || a.name)}</option>`,
                    )
                    .join('')}
                </select>
              </div>
              <div class="ra-field">
                <label class="ra-label" for="f-type">${escapeHtml(tr('txList.type'))}</label>
                <select id="f-type" class="ra-select" data-filter="type">
                  <option value="ALL"${filters.type === 'ALL' ? ' selected' : ''}>${escapeHtml(tr('txList.all'))}</option>
                  ${ALL_TRANSACTION_TYPES.map(
                    (t) =>
                      `<option value="${t}"${filters.type === t ? ' selected' : ''}>${escapeHtml(getTxTypeLabel(t))}</option>`,
                  ).join('')}
                </select>
              </div>
            `,
          })
        : ''
    }

    ${
      grouped.length === 0
        ? renderGloboMichito({
            mood: 'dormido',
            text: hasActiveFilter ? tr('txList.emptyFiltered') : tr('txList.emptyAll'),
          })
        : grouped
            .map((group) =>
              renderTarjeta({
                content: `
                  <div class="ra-day-header">
                    <span>${escapeHtml(group.dayDisplay)}</span>
                    <span>${escapeHtml(formatTxCount(group.items.length))}</span>
                  </div>
                  ${renderPanelHundido({
                    white: true,
                    content: `
                      <div class="ra-list">
                        ${group.items
                          .map((tx) => {
                            const catName = tx.categoryId
                              ? catMap.get(tx.categoryId) ?? tr('common.noCategory')
                              : tr('common.noCategory');
                            const accName = tx.accountId
                              ? accMap.get(tx.accountId) ?? tr('common.noAccount')
                              : tr('common.noAccount');
                            const isExp = isExpenseType(tx.type);
                            const amt = isExp
                              ? `-${formatCentsToUsd(tx.amountCents)}`
                              : `+${formatCentsToUsd(tx.amountCents)}`;
                            return `
                              <button type="button" class="ra-list-row" data-edit-tx="${escapeHtml(tx.id)}">
                                <div style="min-width:0;flex:1">
                                  <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                                    ${escapeHtml(tx.merchant || catName)}
                                    ${tx.status === 'por_revisar' ? `<span class="ra-tag">${escapeHtml(tr('common.toReview'))}</span>` : ''}
                                  </div>
                                  <div class="ra-muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                                    ${escapeHtml(extractTimeHmFromIso(tx.occurredAt))} · ${escapeHtml(getTxTypeLabel(tx.type))} · ${escapeHtml(catName)} · ${escapeHtml(accName)}
                                  </div>
                                </div>
                                <strong class="ra-nowrap" style="flex-shrink:0;font-variant-numeric:tabular-nums">${amt}</strong>
                              </button>
                            `;
                          })
                          .join('')}
                      </div>
                    `,
                  })}
                `,
              }),
            )
            .join('')
    }
  `;

  container.querySelector('[data-action="toggle-filters"]')?.addEventListener('click', () => {
    soundService.playClick();
    filters.showFilters = !filters.showFilters;
    renderTransactionsView(container, app);
  });

  container.querySelector('[data-action="clear-filters"]')?.addEventListener('click', () => {
    soundService.playClick();
    filters.search = '';
    filters.dateFrom = '';
    filters.dateTo = '';
    filters.categoryId = 'ALL';
    filters.accountId = 'ALL';
    filters.type = 'ALL';
    renderTransactionsView(container, app);
  });

  const searchInput = container.querySelector<HTMLInputElement>('[data-filter="search"]');
  searchInput?.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    const pos = el.selectionStart ?? el.value.length;
    filters.search = el.value;
    renderTransactionsView(container, app);
    const nextInput = container.querySelector<HTMLInputElement>('[data-filter="search"]');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  container
    .querySelector<HTMLInputElement>('[data-filter="dateFrom"]')
    ?.addEventListener('change', (e) => {
      filters.dateFrom = (e.target as HTMLInputElement).value;
      renderTransactionsView(container, app);
    });
  container
    .querySelector<HTMLInputElement>('[data-filter="dateTo"]')
    ?.addEventListener('change', (e) => {
      filters.dateTo = (e.target as HTMLInputElement).value;
      renderTransactionsView(container, app);
    });
  container
    .querySelector<HTMLSelectElement>('[data-filter="categoryId"]')
    ?.addEventListener('change', (e) => {
      filters.categoryId = (e.target as HTMLSelectElement).value;
      renderTransactionsView(container, app);
    });
  container
    .querySelector<HTMLSelectElement>('[data-filter="accountId"]')
    ?.addEventListener('change', (e) => {
      filters.accountId = (e.target as HTMLSelectElement).value;
      renderTransactionsView(container, app);
    });
  container
    .querySelector<HTMLSelectElement>('[data-filter="type"]')
    ?.addEventListener('change', (e) => {
      filters.type = (e.target as HTMLSelectElement).value as TransactionType | 'ALL';
      renderTransactionsView(container, app);
    });

  container.querySelectorAll<HTMLElement>('[data-edit-tx]').forEach((row) => {
    row.addEventListener('click', () => {
      soundService.playClick();
      app.openTransactionForm(row.dataset.editTx ?? null);
    });
  });
}
