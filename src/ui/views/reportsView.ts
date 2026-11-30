import { formatCentsToUsd } from '../../domain/money';
import {
  formatYmdIso,
  getNextPayPeriod,
  getPayPeriodConfigFromSettings,
  getPayPeriodForDate,
  getPreviousPayPeriod,
  getTodayElSalvador,
  type PayPeriod,
} from '../../domain/payPeriod';
import { buildPeriodReport } from '../../domain/reports';
import { formatShortPeriodRange, formatTxCount, tr } from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import {
  renderBarra,
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderTarjeta,
} from '../components/index';
import { escapeHtml } from '../dom';
import type { AppController } from '../types';

let selectedPeriod: PayPeriod | null = null;
let lastConfigKey = '';

export function resetReportsPeriod(): void {
  selectedPeriod = null;
  lastConfigKey = '';
}

export function renderReportsView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const paydayConfig = getPayPeriodConfigFromSettings(snap.settings);
  const configKey = `${paydayConfig.mode}|${paydayConfig.start1}|${paydayConfig.start2}|${paydayConfig.monthlyStartDay}`;

  if (!selectedPeriod || lastConfigKey !== configKey) {
    selectedPeriod = getPayPeriodForDate(getTodayElSalvador(), paydayConfig);
    lastConfigKey = configKey;
  }

  const report = buildPeriodReport({
    transactions: snap.transactions,
    accounts: snap.accounts,
    categories: snap.categories,
    period: selectedPeriod,
    paydayConfig,
  });

  const isMonthly = paydayConfig.mode === 'monthly';
  const maxCatSpent = report.byCategory.reduce((m, r) => Math.max(m, r.spentCents), 0);
  const comp = report.comparison;

  const currentRangeShort = formatShortPeriodRange(
    formatYmdIso(report.period.start),
    formatYmdIso(report.period.end),
  );
  const prevRangeShort = formatShortPeriodRange(
    formatYmdIso(comp.previousPeriod.start),
    formatYmdIso(comp.previousPeriod.end),
  );

  const absDiffUsd = formatCentsToUsd(Math.abs(comp.diffCents));
  const absPct = comp.diffPercent !== null ? Math.abs(comp.diffPercent) : null;

  let diffHtml = '';
  let diffAria = tr('reports.sameAsPrevious');
  if (comp.diffCents === 0) {
    diffHtml = `<span class="ra-report-diff-val ra-muted">${escapeHtml(tr('reports.sameAsPrevious'))}</span>`;
  } else if (comp.diffCents < 0) {
    const pctPart = absPct !== null ? ` (−${absPct}%)` : '';
    diffAria = tr('reports.spentLessSr', { amount: absDiffUsd, pct: absPct ?? 0 });
    diffHtml = `<span class="ra-report-diff-val is-down" aria-label="${escapeHtml(diffAria)}">▼ ${escapeHtml(absDiffUsd)}${escapeHtml(pctPart)}</span>`;
  } else {
    const pctPart = absPct !== null ? ` (+${absPct}%)` : '';
    diffAria = tr('reports.spentMoreSr', { amount: absDiffUsd, pct: absPct ?? 0 });
    diffHtml = `<span class="ra-report-diff-val is-up" aria-label="${escapeHtml(diffAria)}">▲ ${escapeHtml(absDiffUsd)}${escapeHtml(pctPart)}</span>`;
  }

  const thisPeriodLabel = isMonthly
    ? tr('reports.thisPeriodMonthly')
    : tr('reports.thisPeriod');

  container.innerHTML = `
    <div class="ra-row-between">
      ${renderBoton({ label: '◀', variant: 'secondary', attrs: 'data-nav="prev"', ariaLabel: tr('reports.prevAria') })}
      <div style="text-align:center;flex:1;min-width:0">
        <div class="ra-label">${escapeHtml(isMonthly ? tr('period.monthly') : tr('period.biweekly'))}</div>
        <div class="ra-muted ra-nowrap">${escapeHtml(currentRangeShort)}</div>
      </div>
      ${renderBoton({ label: '▶', variant: 'secondary', attrs: 'data-nav="next"', ariaLabel: tr('reports.nextAria') })}
    </div>

    ${renderTarjeta({
      eyebrow: tr('reports.comparisonTitle'),
      content: `
        <div class="ra-grid-2">
          ${renderPanelHundido({
            content: `
              <div class="ra-label-compact">${escapeHtml(thisPeriodLabel)}</div>
              <div class="ra-muted ra-report-range">${escapeHtml(currentRangeShort)}</div>
              <div class="ra-kpi-figure ra-report-figure">${formatCentsToUsd(comp.currentSpentCents)}</div>
            `,
          })}
          ${renderPanelHundido({
            content: `
              <div class="ra-label-compact">${escapeHtml(tr('reports.previousPeriod'))}</div>
              <div class="ra-muted ra-report-range">${escapeHtml(prevRangeShort)}</div>
              <div class="ra-kpi-figure ra-report-figure">${formatCentsToUsd(comp.previousSpentCents)}</div>
            `,
          })}
        </div>
        <div class="ra-report-diff-row">
          <span class="ra-muted ra-nowrap">${escapeHtml(prevRangeShort)}</span>
          ${diffHtml}
        </div>
      `,
    })}

    ${renderTarjeta({
      eyebrow: tr('reports.byCategory'),
      content:
        report.byCategory.length === 0
          ? renderGloboMichito({
              mood: 'dormido',
              text: tr('reports.noExpenses'),
            })
          : report.byCategory
              .map((row) => {
                const widthPct =
                  maxCatSpent > 0 ? Math.max(4, Math.round((row.spentCents * 100) / maxCatSpent)) : 0;
                return `
                  <div style="display:flex;flex-direction:column;gap:4px">
                    <div class="ra-row-between">
                      <span class="ra-truncate">${escapeHtml(row.categoryName)} (${row.sharePercent}%)</span>
                      <strong class="ra-nowrap">${formatCentsToUsd(row.spentCents)}</strong>
                    </div>
                    ${renderBarra({ percent: widthPct })}
                  </div>
                `;
              })
              .join(''),
    })}

    ${renderTarjeta({
      eyebrow: tr('reports.topMerchants'),
      content:
        report.topMerchants.length === 0
          ? renderPanelHundido({
              white: true,
              content: `<div class="ra-muted">${escapeHtml(tr('reports.noMerchants'))}</div>`,
            })
          : renderPanelHundido({
              white: true,
              content: `
                <div class="ra-list">
                  ${report.topMerchants
                    .map(
                      (m, idx) => `
                    <div class="ra-list-row" style="cursor:default">
                      <div style="min-width:0;flex:1">
                        <div class="ra-truncate" style="font-weight:600">${idx + 1}. ${escapeHtml(m.merchantDisplay)}</div>
                        <div class="ra-muted">${escapeHtml(formatTxCount(m.count))}</div>
                      </div>
                      <strong class="ra-nowrap">${formatCentsToUsd(m.spentCents)}</strong>
                    </div>
                  `,
                    )
                    .join('')}
                </div>
              `,
            }),
    })}
  `;

  container.querySelector('[data-nav="prev"]')?.addEventListener('click', () => {
    soundService.playClick();
    selectedPeriod = getPreviousPayPeriod(selectedPeriod!, paydayConfig);
    renderReportsView(container, app);
  });

  container.querySelector('[data-nav="next"]')?.addEventListener('click', () => {
    soundService.playClick();
    selectedPeriod = getNextPayPeriod(selectedPeriod!, paydayConfig);
    renderReportsView(container, app);
  });
}
