import {
  evaluateBudgetSummary,
  getDisplayDaysRemaining,
  isExpenseType,
} from '../../domain/budget';
import { getConnectedGmailAccounts } from '../../domain/gmailAccounts';
import { evaluateMichitoStatus } from '../../domain/michitoMood';
import { formatCentsToUsd } from '../../domain/money';
import { evaluateOnboardingEntry } from '../../domain/onboarding';
import {
  diffDays,
  extractTimeHmFromIso,
  formatYmdIso,
  getNowIsoElSalvador,
  getPayPeriodConfigFromSettings,
  getPayPeriodForDate,
  getTodayElSalvador,
} from '../../domain/payPeriod';
import {
  formatDateForLocale,
  formatShortPeriodRange,
  getCategoryDisplayName,
  tr,
} from '../../i18n/i18n';
import {
  manualRefreshBankEmails,
  syncBankEmailsFromGmail,
} from '../../services/gmailSyncService';
import { soundService } from '../../services/soundService';
import {
  renderBarra,
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderPixelDigitsSvg,
  renderTarjeta,
} from '../components/index';
import { escapeHtml } from '../dom';
import type { AppController } from '../types';

let retryingEmails = false;
let manualRefreshing = false;
let manualRefreshNotice = '';

export function clearSummaryRefreshNotice(): void {
  manualRefreshNotice = '';
}

export function renderSummaryView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const today = getTodayElSalvador();
  const periodConfig = getPayPeriodConfigFromSettings(snap.settings);
  const period = getPayPeriodForDate(today, periodConfig);
  const daysRemaining = getDisplayDaysRemaining(today, period, snap.budget);

  const summary = evaluateBudgetSummary({
    transactions: snap.transactions,
    accounts: snap.accounts,
    categories: snap.categories,
    budget: snap.budget,
    period,
  });

  const totalPeriodDays = Math.max(1, diffDays(period.start, period.end) + 1);
  const elapsedDays = Math.max(1, Math.min(totalPeriodDays, diffDays(period.start, today) + 1));

  const categoriesById = new Map(
    snap.categories.map((c) => [c.id, getCategoryDisplayName(c)]),
  );
  const accountsById = new Map(
    snap.accounts.map((a) => [a.id, a.nickname?.trim() || a.name]),
  );
  const latestEight = snap.transactions.slice(0, 8);

  const hasBudget = Boolean(snap.budget.isConfigured) && summary.totalBudgetCents > 0;
  const budgetExceeded = hasBudget && summary.totalAlertLevel === 'exceeded_100';
  const availableCents = hasBudget ? summary.availableCents : 0;

  const periodRangeText = formatShortPeriodRange(
    formatYmdIso(period.start),
    formatYmdIso(period.end),
  );

  const michitoStatus = evaluateMichitoStatus({
    spentCents: summary.totalSpentCents,
    budgetCents: summary.totalBudgetCents,
    hasBudgetConfigured: hasBudget,
    elapsedDays,
    totalDays: totalPeriodDays,
    percent: summary.totalPercent,
    periodMode: periodConfig.mode,
  });

  const budgetButtonLabel = tr('summary.configureBudget');

  const connectedGmailAccounts = getConnectedGmailAccounts(snap.settings);
  const accountsNeedingReconnect = connectedGmailAccounts.filter(
    (a) => a.status === 'needs_reconnect',
  );
  const reconnectBannerHtml =
    accountsNeedingReconnect.length > 0
      ? `
        <div class="ra-banner" role="status">
          <span>${escapeHtml(tr('summary.reconnectBanner'))}</span>
          ${renderBoton({
            label: tr('summary.reconnectBtn'),
            variant: 'secondary',
            attrs: 'data-action="go-config-reconnect"',
          })}
        </div>
      `
      : '';

  const unreadableCount = snap.unreadableEmails.length;
  const unreadableBannerHtml =
    unreadableCount > 0
      ? `
        <div class="ra-banner" role="status">
          <span>${escapeHtml(
            tr('summary.unreadableBanner', {
              count: unreadableCount,
              unit: unreadableCount === 1 ? tr('common.emailSingular') : tr('common.emailPlural'),
            }),
          )}</span>
          ${renderBoton({
            label: retryingEmails ? tr('common.updating') : tr('common.retry'),
            variant: 'secondary',
            disabled: retryingEmails,
            attrs: 'data-action="retry-unreadable"',
          })}
        </div>
      `
      : '';

  const latestListHtml =
    latestEight.length === 0
      ? renderPanelHundido({
          white: true,
          content: `<div class="ra-muted">${escapeHtml(tr('summary.emptyTitle'))}</div>`,
        })
      : renderPanelHundido({
          white: true,
          content: `
            <div class="ra-list">
              ${latestEight
                .map((tx) => {
                  const catName = tx.categoryId
                    ? categoriesById.get(tx.categoryId) ?? tr('common.noCategory')
                    : tr('common.noCategory');
                  const accName = tx.accountId
                    ? accountsById.get(tx.accountId) ?? tr('common.noAccount')
                    : tr('common.noAccount');
                  const isExp = isExpenseType(tx.type);
                  const amountText = isExp
                    ? `-${formatCentsToUsd(tx.amountCents)}`
                    : `+${formatCentsToUsd(tx.amountCents)}`;
                  return `
                    <button type="button" class="ra-list-row" data-edit-tx="${escapeHtml(tx.id)}">
                      <div style="min-width:0;flex:1">
                        <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                          ${escapeHtml(tx.merchant || catName)}
                        </div>
                        <div class="ra-muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                          ${escapeHtml(formatDateForLocale(tx.occurredAt))} ${escapeHtml(extractTimeHmFromIso(tx.occurredAt))} · ${escapeHtml(catName)} · ${escapeHtml(accName)}
                        </div>
                      </div>
                      <strong class="ra-nowrap" style="flex-shrink:0;font-variant-numeric:tabular-nums">${amountText}</strong>
                    </button>
                  `;
                })
                .join('')}
            </div>
          `,
        });

  const periodHeading =
    periodConfig.mode === 'monthly'
      ? tr('period.currentMonthly')
      : tr('period.currentBiweekly');

  const dayUnit = daysRemaining === 1 ? tr('common.daySingular') : tr('common.dayPlural');

  const onboardingDecision = evaluateOnboardingEntry(snap);
  const optionalGuideBannerHtml = onboardingDecision.showOptionalPrompt
    ? `
      <div class="ra-banner" data-optional-guide-banner>
        <span>${escapeHtml(tr('guide.optionalPrompt'))}</span>
        <div class="ra-row" style="gap:6px;flex-shrink:0">
          ${renderBoton({ label: tr('guide.optionalOpenBtn'), variant: 'secondary', attrs: 'data-action="open-optional-guide"' })}
          <button type="button" class="ra-btn-ghost" data-action="dismiss-optional-guide">${escapeHtml(tr('guide.optionalDismissBtn'))}</button>
        </div>
      </div>
    `
    : '';

  container.innerHTML = `
    <div class="ra-row-between">
      <div>
        <h2 class="ra-display-title">${escapeHtml(periodHeading)}</h2>
        <p class="ra-period-date">${escapeHtml(periodRangeText)}</p>
      </div>
      ${renderBoton({
        label: manualRefreshing ? tr('common.updating') : tr('common.refresh'),
        variant: 'secondary',
        disabled: manualRefreshing,
        attrs: `data-action="manual-refresh"${manualRefreshing ? ' aria-busy="true"' : ''}`,
      })}
    </div>

    ${optionalGuideBannerHtml}

    ${reconnectBannerHtml}

    ${manualRefreshNotice ? `<div class="ra-banner" role="status"><span>${escapeHtml(manualRefreshNotice)}</span></div>` : ''}

    ${renderGloboMichito({
      mood: michitoStatus.mood,
      text: michitoStatus.message,
      alert: michitoStatus.isBudgetExceeded,
    })}

    ${unreadableBannerHtml}

    ${renderTarjeta({
      eyebrow: tr('summary.spent'),
      content: `
        <div class="ra-row-baseline">
          <span class="ra-hero-figure">${renderPixelDigitsSvg(
            formatCentsToUsd(summary.totalSpentCents),
            { height: 28, color: 'currentColor' },
          )}</span>
          <span class="ra-muted">${escapeHtml(
            tr('summary.ofBudget', {
              total: formatCentsToUsd(hasBudget ? summary.totalBudgetCents : 0),
              percent: hasBudget ? summary.totalPercent : 0,
            }),
          )}</span>
        </div>

        ${renderBarra({
          percent: hasBudget ? summary.totalPercent : 0,
          exceeded: budgetExceeded,
        })}

        <div class="ra-grid-2">
          ${renderPanelHundido({
            content: `
              <div class="ra-muted">${escapeHtml(tr('summary.available'))}</div>
              <div class="ra-kpi-figure${budgetExceeded ? ' ra-alert-text' : ''}">
                ${renderPixelDigitsSvg(formatCentsToUsd(availableCents), {
                  height: 16,
                  color: 'currentColor',
                })}
              </div>
            `,
          })}
          ${renderPanelHundido({
            content: `
              <div class="ra-muted">${escapeHtml(tr('summary.daysRemaining'))}</div>
              <div class="ra-kpi-figure ra-nowrap">${daysRemaining} ${escapeHtml(dayUnit)}</div>
            `,
          })}
        </div>

        ${renderBoton({
          label: budgetButtonLabel,
          variant: 'secondary',
          fullWidth: true,
          attrs: 'data-action="go-budget"',
        })}
      `,
    })}

    ${renderTarjeta({
      title: tr('summary.recentTitle'),
      content: latestListHtml,
    })}
  `;

  container.querySelector('[data-action="open-optional-guide"]')?.addEventListener('click', async () => {
    soundService.playClick();
    const fresh = await app.store.getSettings();
    await app.store.saveSettings({
      ...fresh,
      onboardingOptionalPromptDismissed: true,
      updatedAt: getNowIsoElSalvador(),
    });
    await app.reloadAndRender();
    app.openOnboardingGuide({ initialStep: 0, isReplay: true });
  });

  container.querySelector('[data-action="dismiss-optional-guide"]')?.addEventListener('click', async () => {
    soundService.playClick();
    const fresh = await app.store.getSettings();
    await app.store.saveSettings({
      ...fresh,
      onboardingOptionalPromptDismissed: true,
      updatedAt: getNowIsoElSalvador(),
    });
    await app.reloadAndRender();
  });

  container.querySelector('[data-action="go-config-reconnect"]')?.addEventListener('click', () => {
    soundService.playClick();
    app.openWindow('config');
  });

  container.querySelector('[data-action="manual-refresh"]')?.addEventListener('click', async () => {
    soundService.playClick();
    if (getConnectedGmailAccounts(snap.settings).length === 0) {
      manualRefreshNotice = tr('summary.noGmailConnected');
      renderSummaryView(container, app);
      return;
    }

    manualRefreshing = true;
    manualRefreshNotice = '';
    renderSummaryView(container, app);

    try {
      const res = await manualRefreshBankEmails(app.store);
      if (!res.ok) {
        soundService.playAlert();
        manualRefreshNotice =
          res.errorCode === 'ACCESS_REVOKED'
            ? ''
            : res.errorMessage ?? tr('gmail.errGeneric');
        return;
      }
      if (res.skippedNoSenders) {
        manualRefreshNotice = tr('summary.noBanksEnabled');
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
        manualRefreshNotice = parts.length > 0 ? parts.join(' ') : tr('summary.noNewEmails');
      }
      soundService.playSave();
    } finally {
      manualRefreshing = false;
      await app.reloadAndRender();
    }
  });

  container.querySelector('[data-action="go-budget"]')?.addEventListener('click', () => {
    soundService.playClick();
    app.openWindow('presupuesto');
  });

  container.querySelector('[data-action="retry-unreadable"]')?.addEventListener('click', async () => {
    soundService.playClick();
    retryingEmails = true;
    renderSummaryView(container, app);
    try {
      await syncBankEmailsFromGmail(app.store, { isUserInitiated: true });
    } finally {
      retryingEmails = false;
      await app.reloadAndRender();
    }
  });

  container.querySelectorAll<HTMLElement>('[data-edit-tx]').forEach((el) => {
    el.addEventListener('click', () => {
      soundService.playClick();
      app.openTransactionForm(el.dataset.editTx ?? null);
    });
  });
}
