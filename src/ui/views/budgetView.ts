import { evaluateBudgetSummary } from '../../domain/budget';
import {
  formatCentsToPlainDecimal,
  formatCentsToUsd,
  parseUsdToCents,
} from '../../domain/money';
import {
  formatYmdIso,
  getNowIsoElSalvador,
  getPayPeriodConfigFromSettings,
  getPayPeriodForDate,
  getTodayElSalvador,
  normalizePaydayConfig,
} from '../../domain/payPeriod';
import type { Category, PeriodMode } from '../../domain/types';
import { formatShortPeriodRange, getCategoryDisplayName, tr } from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import {
  renderBarra,
  renderBoton,
  renderGloboMichito,
  renderTarjeta,
} from '../components/index';
import { showAlertDialog, showConfirmDialog } from '../dialogs';
import { escapeHtml, generateId } from '../dom';
import type { AppController } from '../types';

export type BudgetTab = 'presupuesto' | 'categorias' | 'reglas';

let activeTab: BudgetTab = 'presupuesto';
let editingCategoryId: string | null = null;
let catFormOpen = false;
let catNameDraft = '';
let catDiscretionaryDraft = false;

let budgetDraftLoadedKey: string | null = null;
let totalBudgetDraft = '';
let expectedIncomeDraft = '';
let discretionaryBudgetDraft = '';
let periodModeDraft: PeriodMode = 'biweekly';
let paydayStart1Draft = '1';
let paydayStart2Draft = '16';
let monthlyStartDayDraft = '1';
let categoryLimitDrafts: Record<string, string> = {};
let expandedLimitCatId: string | null = null;
let budgetMoreOpen = false;

export function setBudgetActiveTab(tab: BudgetTab): void {
  activeTab = tab;
}

function syncBudgetDraftFromSnapshot(app: AppController): void {
  const snap = app.getSnapshot();
  const key = `${snap.budget.updatedAt}|${snap.settings.periodMode ?? 'biweekly'}|${snap.settings.paydayStart1}|${snap.settings.paydayStart2}|${snap.settings.monthlyStartDay ?? 1}|${snap.categories.length}`;
  if (budgetDraftLoadedKey === key) return;

  budgetDraftLoadedKey = key;
  totalBudgetDraft =
    snap.budget.totalBudgetCents > 0
      ? formatCentsToPlainDecimal(snap.budget.totalBudgetCents)
      : '';
  expectedIncomeDraft =
    snap.budget.expectedIncomeCents > 0
      ? formatCentsToPlainDecimal(snap.budget.expectedIncomeCents)
      : '';
  discretionaryBudgetDraft =
    snap.budget.discretionaryBudgetCents > 0
      ? formatCentsToPlainDecimal(snap.budget.discretionaryBudgetCents)
      : '';
  periodModeDraft = snap.settings.periodMode === 'monthly' ? 'monthly' : 'biweekly';
  paydayStart1Draft = String(snap.settings.paydayStart1);
  paydayStart2Draft = String(snap.settings.paydayStart2);
  monthlyStartDayDraft = String(snap.settings.monthlyStartDay ?? 1);

  categoryLimitDrafts = {};
  for (const cat of snap.categories) {
    const cents = snap.budget.categoryLimits[cat.id] ?? 0;
    categoryLimitDrafts[cat.id] = cents > 0 ? formatCentsToPlainDecimal(cents) : '';
  }
}

export function renderBudgetView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  syncBudgetDraftFromSnapshot(app);

  const today = getTodayElSalvador();
  const periodConfig = getPayPeriodConfigFromSettings(snap.settings);
  const period = getPayPeriodForDate(today, periodConfig);

  const summary = evaluateBudgetSummary({
    transactions: snap.transactions,
    accounts: snap.accounts,
    categories: snap.categories,
    budget: snap.budget,
    period,
  });

  container.innerHTML = `
    <div class="ra-tabs" role="tablist">
      <button type="button" class="ra-tab${activeTab === 'presupuesto' ? ' is-active' : ''}" data-tab="presupuesto">${escapeHtml(tr('budget.tabBudget'))}</button>
      <button type="button" class="ra-tab${activeTab === 'categorias' ? ' is-active' : ''}" data-tab="categorias">${escapeHtml(tr('budget.tabCategories'))}</button>
      <button type="button" class="ra-tab${activeTab === 'reglas' ? ' is-active' : ''}" data-tab="reglas">${escapeHtml(tr('budget.tabRules'))} (${snap.merchantRules.length})</button>
    </div>

    ${activeTab === 'presupuesto' ? renderBudgetTabHtml(period, summary, snap.categories, periodConfig.mode === 'monthly') : ''}
    ${activeTab === 'categorias' ? renderCategoriesTabHtml(snap.categories) : ''}
    ${activeTab === 'reglas' ? renderRulesTabHtml(app) : ''}
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      soundService.playClick();
      activeTab = tab.dataset.tab as BudgetTab;
      renderBudgetView(container, app);
    });
  });

  if (activeTab === 'presupuesto') {
    wireBudgetTabEvents(container, app);
  } else if (activeTab === 'categorias') {
    wireCategoriesTabEvents(container, app);
  } else {
    wireRulesTabEvents(container, app);
  }
}

function renderBudgetTabHtml(
  period: ReturnType<typeof getPayPeriodForDate>,
  summary: ReturnType<typeof evaluateBudgetSummary>,
  categories: readonly Category[],
  isMonthly: boolean,
): string {
  const periodStr = formatShortPeriodRange(
    formatYmdIso(period.start),
    formatYmdIso(period.end),
  );
  const catById = new Map(categories.map((c) => [c.id, c]));

  return `
    ${renderTarjeta({
      content: `
        <div class="ra-row-between">
          <span class="ra-section-label">${escapeHtml(isMonthly ? tr('period.monthly') : tr('period.biweekly'))}</span>
          <span class="ra-muted">${escapeHtml(periodStr)}</span>
        </div>

        <div class="ra-grid-2">
          <div class="ra-field">
            <label class="ra-label" for="b-total">${escapeHtml(tr('budget.totalBudget'))}</label>
            <div class="ra-money-wrap">
              <span class="ra-money-prefix">$</span>
              <input id="b-total" type="text" inputmode="decimal" class="ra-input" value="${escapeHtml(totalBudgetDraft)}" data-budget="totalBudget" />
            </div>
          </div>
          <div class="ra-field">
            <label class="ra-label" for="b-income">${escapeHtml(tr('budget.expectedIncome'))}</label>
            <div class="ra-money-wrap">
              <span class="ra-money-prefix">$</span>
              <input id="b-income" type="text" inputmode="decimal" class="ra-input" value="${escapeHtml(expectedIncomeDraft)}" data-budget="expectedIncome" />
            </div>
          </div>
        </div>

        <details class="ra-disclosure" data-budget-more${budgetMoreOpen ? ' open' : ''}>
          <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
          <div class="ra-disclosure-body">
            <div class="ra-field">
              <label class="ra-label" for="b-disc">${escapeHtml(tr('budget.discretionary'))}</label>
              <div class="ra-money-wrap">
                <span class="ra-money-prefix">$</span>
                <input id="b-disc" type="text" inputmode="decimal" class="ra-input" value="${escapeHtml(discretionaryBudgetDraft)}" data-budget="discretionaryBudget" />
              </div>
              ${
                summary.discretionaryBudgetCents > 0
                  ? `
                <div class="ra-row-between" style="margin-top:4px">
                  <span class="ra-muted">${formatCentsToUsd(summary.discretionarySpentCents)} / ${formatCentsToUsd(summary.discretionaryBudgetCents)}</span>
                  <span class="ra-muted">${summary.discretionaryPercent}%</span>
                </div>
                ${renderBarra({
                  percent: summary.discretionaryPercent,
                  exceeded: summary.discretionaryAlertLevel === 'exceeded_100',
                })}
              `
                  : ''
              }
            </div>

            <div class="ra-field">
              <label class="ra-label" for="b-period-mode">${escapeHtml(tr('period.modeLabel'))}</label>
              <select id="b-period-mode" class="ra-select" data-payday="mode">
                <option value="biweekly"${periodModeDraft === 'biweekly' ? ' selected' : ''}>${escapeHtml(tr('period.biweekly'))}</option>
                <option value="monthly"${periodModeDraft === 'monthly' ? ' selected' : ''}>${escapeHtml(tr('period.monthly'))}</option>
              </select>
            </div>

            ${
              periodModeDraft === 'monthly'
                ? `
                  <div class="ra-field">
                    <label class="ra-label" for="pay-m1">${escapeHtml(tr('period.monthlyStart'))}</label>
                    <input id="pay-m1" type="number" min="1" max="31" class="ra-input" value="${escapeHtml(monthlyStartDayDraft)}" data-payday="monthlyStartDay" />
                  </div>
                `
                : `
                  <div class="ra-grid-2">
                    <div class="ra-field">
                      <label class="ra-label" for="pay-s1">${escapeHtml(tr('period.start1'))}</label>
                      <input id="pay-s1" type="number" min="1" max="31" class="ra-input" value="${escapeHtml(paydayStart1Draft)}" data-payday="start1" />
                    </div>
                    <div class="ra-field">
                      <label class="ra-label" for="pay-s2">${escapeHtml(tr('period.start2'))}</label>
                      <input id="pay-s2" type="number" min="1" max="31" class="ra-input" value="${escapeHtml(paydayStart2Draft)}" data-payday="start2" />
                    </div>
                  </div>
                `
            }
          </div>
        </details>
      `,
    })}

    <div class="ra-section-label">${escapeHtml(tr('budget.byCategory'))}</div>

    <div class="ra-hairline-list">
      ${summary.categoryBreakdowns
        .map((row) => {
          const catObj = catById.get(row.categoryId);
          const displayName = catObj ? getCategoryDisplayName(catObj) : row.categoryName;
          const draftStr = categoryLimitDrafts[row.categoryId] ?? '';
          const draftCents = draftStr.trim() ? parseUsdToCents(draftStr.trim()) : 0;
          const displayLimitCents = draftCents !== null && draftCents > 0 ? draftCents : 0;
          const displayPercent =
            displayLimitCents > 0
              ? Math.min(100, Math.round((row.spentCents / displayLimitCents) * 100))
              : 0;
          const isExceeded = displayLimitCents > 0 && row.spentCents >= displayLimitCents;
          const isEditing = expandedLimitCatId === row.categoryId;

          const amountLabel =
            displayLimitCents > 0
              ? `${formatCentsToUsd(row.spentCents)} / ${formatCentsToUsd(displayLimitCents)}`
              : formatCentsToUsd(row.spentCents);

          return `
            <div class="ra-cat-budget-item">
              <button
                type="button"
                class="ra-cat-budget-row"
                data-toggle-cat-limit="${escapeHtml(row.categoryId)}"
                aria-expanded="${isEditing ? 'true' : 'false'}"
              >
                <div class="ra-row-between">
                  <span style="font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                    ${escapeHtml(displayName)}
                  </span>
                  <span
                    class="${isExceeded ? 'ra-alert-text' : 'ra-muted'} ra-nowrap"
                    style="flex-shrink:0;font-variant-numeric:tabular-nums"
                  >${amountLabel}</span>
                </div>
                <div class="ra-bar ra-cat-bar-thin" role="progressbar" aria-valuenow="${displayPercent}" aria-valuemin="0" aria-valuemax="100">
                  <div class="ra-bar-fill${isExceeded ? ' is-exceeded' : ''}" style="width:${displayPercent}%"></div>
                </div>
              </button>

              ${
                isEditing
                  ? `
                <div class="ra-cat-edit-inline">
                  <div class="ra-money-wrap" style="flex:1">
                    <span class="ra-money-prefix">$</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      class="ra-input"
                      aria-label="${escapeHtml(displayName)}"
                      value="${escapeHtml(draftStr)}"
                      data-cat-limit="${escapeHtml(row.categoryId)}"
                    />
                  </div>
                  ${renderBoton({
                    label: tr('common.ok'),
                    variant: 'secondary',
                    attrs: `data-close-cat-limit="${escapeHtml(row.categoryId)}"`,
                  })}
                </div>
              `
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>

    ${renderBoton({ label: tr('common.save'), variant: 'primary', fullWidth: true, attrs: 'data-action="save-all-budget"' })}
  `;
}

function wireBudgetTabEvents(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();

  container.querySelector<HTMLDetailsElement>('[data-budget-more]')?.addEventListener('toggle', (e) => {
    budgetMoreOpen = (e.currentTarget as HTMLDetailsElement).open;
  });

  container
    .querySelector<HTMLInputElement>('[data-budget="totalBudget"]')
    ?.addEventListener('input', (e) => {
      totalBudgetDraft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-budget="expectedIncome"]')
    ?.addEventListener('input', (e) => {
      expectedIncomeDraft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-budget="discretionaryBudget"]')
    ?.addEventListener('input', (e) => {
      discretionaryBudgetDraft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLSelectElement>('[data-payday="mode"]')
    ?.addEventListener('change', (e) => {
      periodModeDraft = (e.target as HTMLSelectElement).value === 'monthly' ? 'monthly' : 'biweekly';
      renderBudgetView(container, app);
    });

  container
    .querySelector<HTMLInputElement>('[data-payday="start1"]')
    ?.addEventListener('input', (e) => {
      paydayStart1Draft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-payday="start2"]')
    ?.addEventListener('input', (e) => {
      paydayStart2Draft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-payday="monthlyStartDay"]')
    ?.addEventListener('input', (e) => {
      monthlyStartDayDraft = (e.target as HTMLInputElement).value;
    });

  container.querySelectorAll<HTMLButtonElement>('[data-toggle-cat-limit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      const catId = btn.dataset.toggleCatLimit ?? null;
      expandedLimitCatId = expandedLimitCatId === catId ? null : catId;
      renderBudgetView(container, app);
      if (expandedLimitCatId) {
        container
          .querySelector<HTMLInputElement>(`[data-cat-limit="${expandedLimitCatId}"]`)
          ?.focus();
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-close-cat-limit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      expandedLimitCatId = null;
      renderBudgetView(container, app);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-cat-limit]').forEach((input) => {
    input.addEventListener('input', () => {
      const catId = input.dataset.catLimit;
      if (catId) {
        categoryLimitDrafts[catId] = input.value;
      }
    });
  });

  container.querySelector('[data-action="save-all-budget"]')?.addEventListener('click', async () => {
    const s1 = Number.parseInt(paydayStart1Draft, 10);
    const s2 = Number.parseInt(paydayStart2Draft, 10);
    const m1 = Number.parseInt(monthlyStartDayDraft, 10);

    if (periodModeDraft === 'biweekly') {
      if (
        Number.isNaN(s1) ||
        Number.isNaN(s2) ||
        s1 < 1 ||
        s1 > 31 ||
        s2 < 1 ||
        s2 > 31 ||
        s1 === s2
      ) {
        soundService.playAlert();
        await showAlertDialog({
          title: tr('budget.invalidAmountTitle'),
          message: tr('period.invalidBiweekly'),
          icon: 'warning',
        });
        return;
      }
    } else if (Number.isNaN(m1) || m1 < 1 || m1 > 31) {
      soundService.playAlert();
      await showAlertDialog({
        title: tr('budget.invalidAmountTitle'),
        message: tr('period.invalidMonthly'),
        icon: 'warning',
      });
      return;
    }

    const totalCents = totalBudgetDraft.trim() ? parseUsdToCents(totalBudgetDraft.trim()) : 0;
    const incomeCents = expectedIncomeDraft.trim()
      ? parseUsdToCents(expectedIncomeDraft.trim())
      : 0;
    const discCents = discretionaryBudgetDraft.trim()
      ? parseUsdToCents(discretionaryBudgetDraft.trim())
      : 0;

    if (
      incomeCents === null ||
      incomeCents < 0 ||
      totalCents === null ||
      totalCents < 0 ||
      discCents === null ||
      discCents < 0
    ) {
      soundService.playAlert();
      await showAlertDialog({
        title: tr('budget.invalidAmountTitle'),
        message: tr('budget.invalidAmountMsg'),
        icon: 'warning',
      });
      return;
    }

    const categoryLimits: Record<string, number> = {};
    for (const cat of snap.categories) {
      const raw = (categoryLimitDrafts[cat.id] ?? '').trim();
      if (!raw) continue;
      const val = parseUsdToCents(raw);
      if (val === null || val < 0) {
        soundService.playAlert();
        await showAlertDialog({
          title: tr('budget.invalidAmountTitle'),
          message: tr('budget.invalidAmountMsg'),
          icon: 'warning',
        });
        return;
      }
      if (val > 0) {
        categoryLimits[cat.id] = val;
      }
    }

    const nowIso = getNowIsoElSalvador();
    const norm =
      periodModeDraft === 'biweekly'
        ? normalizePaydayConfig(s1, s2)
        : { start1: snap.settings.paydayStart1, start2: snap.settings.paydayStart2 };
    const safeM1 = periodModeDraft === 'monthly' ? m1 : snap.settings.monthlyStartDay ?? 1;

    await app.store.saveSettings({
      ...snap.settings,
      periodMode: periodModeDraft,
      paydayStart1: norm.start1,
      paydayStart2: norm.start2,
      monthlyStartDay: safeM1,
      updatedAt: nowIso,
    });

    await app.store.saveBudget({
      id: 'default',
      isConfigured: true,
      expectedIncomeCents: incomeCents,
      totalBudgetCents: totalCents,
      discretionaryBudgetCents: discCents,
      categoryLimits,
      updatedAt: nowIso,
    });

    expandedLimitCatId = null;
    budgetDraftLoadedKey = null;
    soundService.playSave();
    await app.reloadAndRender();
    await showAlertDialog({
      title: tr('budget.savedTitle'),
      message: tr('budget.savedMsg'),
      icon: 'info',
    });
  });
}

function renderCategoriesTabHtml(categories: readonly Category[]): string {
  return `
    ${
      catFormOpen
        ? renderTarjeta({
            eyebrow: editingCategoryId ? tr('budget.editCategory') : tr('budget.newCategory'),
            content: `
              <div class="ra-field">
                <label class="ra-label" for="cat-name">${escapeHtml(tr('budget.categoryName'))}</label>
                <input id="cat-name" type="text" class="ra-input" value="${escapeHtml(catNameDraft)}" data-cat-field="name" />
              </div>
              <label class="ra-checkbox-row">
                <input type="checkbox" data-cat-field="isDiscretionary" ${catDiscretionaryDraft ? 'checked' : ''} />
                <span>${escapeHtml(tr('budget.markDiscretionary'))}</span>
              </label>
              ${renderBoton({ label: tr('common.save'), variant: 'primary', fullWidth: true, attrs: 'data-action="save-cat"' })}
              <div class="ra-row-between">
                <button type="button" class="ra-btn-ghost" data-action="cancel-cat">${escapeHtml(tr('common.cancel'))}</button>
                ${
                  editingCategoryId
                    ? `<button type="button" class="ra-btn-ghost ra-btn-danger-ghost" data-action="delete-cat">${escapeHtml(tr('common.delete'))}</button>`
                    : ''
                }
              </div>
            `,
          })
        : ''
    }

    <div class="ra-hairline-list">
      ${categories
        .map(
          (cat) => `
        <button type="button" class="ra-list-row" data-edit-cat="${escapeHtml(cat.id)}">
          <div style="min-width:0;flex:1">
            <div style="font-weight:600">${escapeHtml(getCategoryDisplayName(cat))}</div>
            ${cat.isDiscretionary ? `<div class="ra-muted">${escapeHtml(tr('budget.discretionaryType'))}</div>` : ''}
          </div>
          <span class="ra-muted">›</span>
        </button>
      `,
        )
        .join('')}
    </div>

    ${
      !catFormOpen
        ? renderBoton({ label: tr('budget.newCategory'), variant: 'primary', fullWidth: true, attrs: 'data-action="new-cat"' })
        : ''
    }
  `;
}

function wireCategoriesTabEvents(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();

  container.querySelector('[data-action="new-cat"]')?.addEventListener('click', () => {
    soundService.playClick();
    editingCategoryId = null;
    catNameDraft = '';
    catDiscretionaryDraft = false;
    catFormOpen = true;
    renderBudgetView(container, app);
  });

  container.querySelector('[data-action="cancel-cat"]')?.addEventListener('click', () => {
    soundService.playClick();
    catFormOpen = false;
    renderBudgetView(container, app);
  });

  container
    .querySelector<HTMLInputElement>('[data-cat-field="name"]')
    ?.addEventListener('input', (e) => {
      catNameDraft = (e.target as HTMLInputElement).value;
    });

  container
    .querySelector<HTMLInputElement>('[data-cat-field="isDiscretionary"]')
    ?.addEventListener('change', (e) => {
      catDiscretionaryDraft = (e.target as HTMLInputElement).checked;
    });

  container.querySelectorAll<HTMLButtonElement>('[data-edit-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = snap.categories.find((c) => c.id === btn.dataset.editCat);
      if (!cat) return;
      soundService.playClick();
      editingCategoryId = cat.id;
      catNameDraft = getCategoryDisplayName(cat);
      catDiscretionaryDraft = cat.isDiscretionary;
      catFormOpen = true;
      renderBudgetView(container, app);
    });
  });

  container.querySelector('[data-action="save-cat"]')?.addEventListener('click', async () => {
    if (!catNameDraft.trim()) {
      soundService.playAlert();
      await showAlertDialog({
        title: tr('accounts.nameRequiredTitle'),
        message: tr('accounts.nameRequiredMsg'),
        icon: 'warning',
      });
      return;
    }

    const nowIso = getNowIsoElSalvador();
    const existing = editingCategoryId
      ? snap.categories.find((c) => c.id === editingCategoryId) ?? null
      : null;

    await app.store.saveCategory({
      id: existing ? existing.id : generateId('cat'),
      name: catNameDraft.trim(),
      isDiscretionary: catDiscretionaryDraft,
      isSystem: existing ? existing.isSystem : false,
      sortOrder: existing ? existing.sortOrder : snap.categories.length + 1,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    });

    soundService.playSave();
    catFormOpen = false;
    budgetDraftLoadedKey = null;
    await app.reloadAndRender();
  });

  container.querySelector('[data-action="delete-cat"]')?.addEventListener('click', async () => {
    if (!editingCategoryId) return;
    const ok = await showConfirmDialog({
      title: tr('budget.deleteCatTitle'),
      message: tr('budget.deleteCatMsg'),
      confirmLabel: tr('common.delete'),
      icon: 'warning',
    });
    if (!ok) return;
    await app.store.deleteCategory(editingCategoryId);
    soundService.playClick();
    catFormOpen = false;
    budgetDraftLoadedKey = null;
    await app.reloadAndRender();
  });
}

function renderRulesTabHtml(app: AppController): string {
  const snap = app.getSnapshot();
  const catMap = new Map(snap.categories.map((c) => [c.id, getCategoryDisplayName(c)]));
  const accMap = new Map(snap.accounts.map((a) => [a.id, a.nickname?.trim() || a.name]));

  if (snap.merchantRules.length === 0) {
    return renderGloboMichito({
      mood: 'dormido',
      text: tr('budget.noRules'),
    });
  }

  return `
    <div class="ra-hairline-list">
      ${snap.merchantRules
        .map(
          (rule) => `
        <div class="ra-list-row" style="cursor:default">
          <div style="min-width:0;flex:1">
            <div style="font-weight:600">${escapeHtml(rule.merchantDisplay)}</div>
            <div class="ra-muted">
              ${escapeHtml(catMap.get(rule.categoryId) ?? '—')}${
                rule.accountId ? ` · ${escapeHtml(accMap.get(rule.accountId) ?? '—')}` : ''
              }
            </div>
          </div>
          <button type="button" class="ra-btn-ghost ra-btn-danger-ghost" data-del-rule="${escapeHtml(rule.id)}">${escapeHtml(tr('common.delete'))}</button>
        </div>
      `,
        )
        .join('')}
    </div>
  `;
}

function wireRulesTabEvents(container: HTMLElement, app: AppController): void {
  container.querySelectorAll<HTMLButtonElement>('[data-del-rule]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await showConfirmDialog({
        title: tr('budget.deleteRuleTitle'),
        message: tr('budget.deleteRuleMsg'),
        confirmLabel: tr('common.delete'),
        icon: 'question',
      });
      if (!ok) return;
      await app.store.deleteMerchantRule(btn.dataset.delRule!);
      soundService.playClick();
      await app.reloadAndRender();
    });
  });
}
