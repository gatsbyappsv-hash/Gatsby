import {
  buildChart1DailySpend,
  buildChart2CategoryDonut,
  buildChart3IncomeExpensesSavings,
  buildChart4SpendingTrend,
  buildChart5TopMerchants,
  buildChart6SpendByCard,
} from '../../domain/dashboardCharts';
import { formatCentsToUsd } from '../../domain/money';
import {
  formatYmdIso,
  getPayPeriodConfigFromSettings,
  getPayPeriodForDate,
  getPreviousPayPeriod,
  getTodayElSalvador,
} from '../../domain/payPeriod';
import { formatShortPeriodRange, formatTxCount, tr } from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import {
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderPixelDigitsSvg,
  renderTarjeta,
} from '../components/index';
import { escapeHtml } from '../dom';
import type { AppController } from '../types';

const STORAGE_SLIDE_KEY = 'michi_dashboard_chart_idx';
const TOTAL_CHARTS = 6;

type DashboardPeriodChoice = 'current' | 'previous';

let activeSlideIndex = loadSavedSlideIndex();
let periodChoice: DashboardPeriodChoice = 'current';
let selectedDailyBarIso: string | null = null;

function loadSavedSlideIndex(): number {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_SLIDE_KEY);
      const parsed = raw !== null ? Number.parseInt(raw, 10) : 0;
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < TOTAL_CHARTS) {
        return parsed;
      }
    }
  } catch {
    // Entornos sin localStorage
  }
  return 0;
}

function saveSlideIndex(idx: number): void {
  const clamped = Math.max(0, Math.min(TOTAL_CHARTS - 1, idx));
  activeSlideIndex = clamped;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_SLIDE_KEY, String(clamped));
    }
  } catch {
    // Ignorar
  }
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildSvgArcSlice(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startAngle: number,
  endAngle: number,
): string {
  const safeEnd = Math.min(startAngle + 359.6, endAngle);
  const largeArc = safeEnd - startAngle > 180 ? 1 : 0;
  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, safeEnd);

  if (rInner <= 0) {
    return `M ${cx} ${cy} L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} Z`;
  }

  const p3 = polarToCartesian(cx, cy, rInner, safeEnd);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);
  return [
    `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`,
    `L ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(1)} ${p4.y.toFixed(1)}`,
    'Z',
  ].join(' ');
}

function renderPeriodToggleHtml(isMonthly: boolean): string {
  const currentLabel = isMonthly ? tr('period.thisMonthly') : tr('period.thisBiweekly');
  const prevLabel = isMonthly ? tr('period.prevMonthly') : tr('period.prevBiweekly');
  return `
    <div class="ra-dash-period-toggle" role="group">
      <button type="button" class="ra-dash-pill${periodChoice === 'current' ? ' is-active' : ''}" data-dash-period="current">${escapeHtml(currentLabel)}</button>
      <button type="button" class="ra-dash-pill${periodChoice === 'previous' ? ' is-active' : ''}" data-dash-period="previous">${escapeHtml(prevLabel)}</button>
    </div>
  `;
}

function renderSlideContent(slideIndex: number, app: AppController): string {
  const snap = app.getSnapshot();
  const today = getTodayElSalvador();
  const periodConfig = getPayPeriodConfigFromSettings(snap.settings);
  const isMonthly = periodConfig.mode === 'monthly';
  const currentPeriod = getPayPeriodForDate(today, periodConfig);
  const previousPeriod = getPreviousPayPeriod(currentPeriod, periodConfig);
  const activePeriod = periodChoice === 'previous' ? previousPeriod : currentPeriod;
  const activeRangeText = formatShortPeriodRange(
    formatYmdIso(activePeriod.start),
    formatYmdIso(activePeriod.end),
  );

  // --- GRÁFICO 1: Gasto diario ---
  if (slideIndex === 0) {
    const data = buildChart1DailySpend({
      transactions: snap.transactions,
      accounts: snap.accounts,
      budget: snap.budget,
      period: activePeriod,
      today,
    });

    const selectedBar =
      selectedDailyBarIso !== null
        ? data.days.find((d) => d.dateIso === selectedDailyBarIso) ?? null
        : null;

    const svgW = 312;
    const svgH = 166;
    const padL = 46;
    const padR = 8;
    const padT = 14;
    const padB = 24;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;
    const maxScale = data.maxBarCents > 0 ? Math.ceil((data.maxBarCents * 1.15) / 100) * 100 : 1000;
    const stepX = plotW / Math.max(1, data.days.length);
    const barW = Math.max(5, Math.floor(stepX - 2));

    const budgetLineY =
      data.dailyBudgetCents !== null
        ? Math.round(padT + plotH - (data.dailyBudgetCents / maxScale) * plotH)
        : null;

    const labelEvery = data.days.length > 20 ? 5 : 3;
    const barsSvg = data.days
      .map((day, idx) => {
        const x = Math.round(padL + idx * stepX + (stepX - barW) / 2);
        const isSel = selectedDailyBarIso === day.dateIso;
        const barH =
          day.isFuture || day.spentCents <= 0
            ? 0
            : Math.max(4, Math.round((day.spentCents / maxScale) * plotH));
        const y = padT + plotH - barH;
        const todayBg = day.isToday
          ? `<rect x="${x - 1}" y="${padT}" width="${barW + 2}" height="${plotH}" fill="var(--ra-track)" opacity="0.65" />`
          : '';
        const fill = day.exceedsDailyBudget ? 'url(#ra-dash-hatch)' : 'var(--ra-accent)';
        const barRect =
          barH > 0
            ? `<rect x="${x}" y="${y}" width="${barW}" height="${barH}" fill="${fill}" stroke="var(--ra-ink)" stroke-width="${isSel ? 2 : 1}" />`
            : '';
        const showLbl =
          idx === 0 || idx === data.days.length - 1 || day.isToday || idx % labelEvery === 0;
        const lbl = showLbl
          ? `<text x="${Math.round(x + barW / 2)}" y="${svgH - 6}" text-anchor="middle" font-size="11" font-weight="${day.isToday ? '700' : '400'}" fill="var(--ra-text)">${day.dayNumber}</text>`
          : '';
        const hit = `<rect x="${Math.round(padL + idx * stepX)}" y="${padT}" width="${Math.ceil(stepX)}" height="${plotH + padB}" fill="transparent" data-bar-date="${day.dateIso}" style="cursor:pointer" />`;
        return `${todayBg}${barRect}${lbl}${hit}`;
      })
      .join('');

    const topTick = data.hasExpenses || data.dailyBudgetCents ? formatCentsToUsd(maxScale) : '$0';
    const chartSvg = `
      <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="${svgH}" shape-rendering="crispEdges" role="img" aria-label="${escapeHtml(tr('dashboard.chart1Title'))}">
        <defs>
          <pattern id="ra-dash-hatch" width="6" height="6" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill="var(--ra-alert-red)" />
            <path d="M0,6 L6,0 M-1,1 L1,-1 M5,7 L7,5" stroke="#fff" stroke-width="1.5" />
          </pattern>
        </defs>
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--ra-ink)" stroke-width="1" />
        <line x1="${padL}" y1="${padT + plotH}" x2="${svgW - padR}" y2="${padT + plotH}" stroke="var(--ra-ink)" stroke-width="1" />
        <text x="${padL - 4}" y="${padT + 9}" text-anchor="end" font-size="11" fill="var(--ra-text)">${escapeHtml(topTick)}</text>
        <text x="${padL - 4}" y="${padT + plotH}" text-anchor="end" font-size="11" fill="var(--ra-text)">$0</text>
        ${barsSvg}
        ${
          budgetLineY !== null
            ? `<line x1="${padL}" y1="${budgetLineY}" x2="${svgW - padR}" y2="${budgetLineY}" stroke="var(--ra-ink)" stroke-width="1.5" stroke-dasharray="4 3" />`
            : ''
        }
      </svg>
    `;

    return renderTarjeta({
      eyebrow: tr('dashboard.chart1Title'),
      content: `
        <div class="ra-row-between">
          <span class="ra-dash-hero">${renderPixelDigitsSvg(formatCentsToUsd(data.totalSpentCents), { height: 22, color: 'currentColor' })}</span>
          ${renderPeriodToggleHtml(isMonthly)}
        </div>
        <div class="ra-row-between">
          <span class="ra-muted">${escapeHtml(activeRangeText)}</span>
          <span class="ra-muted">${escapeHtml(tr('dashboard.chart1DailyAvg', { amount: formatCentsToUsd(data.dailyAverageCents) }))}</span>
        </div>
        ${
          !data.hasExpenses
            ? renderGloboMichito({ mood: 'dormido', text: tr('dashboard.chart1Empty') })
            : renderPanelHundido({ white: true, content: chartSvg })
        }
        ${
          selectedBar
            ? `
              <div class="ra-chart-tooltip${selectedBar.exceedsDailyBudget ? ' is-alert' : ''}" role="status">
                <div>
                  <strong>${escapeHtml(selectedBar.dateDisplay)}${selectedBar.isToday ? ` (${escapeHtml(tr('common.today'))})` : ''}</strong>
                  <div>${selectedBar.isFuture ? escapeHtml(tr('common.futureDay')) : escapeHtml(formatTxCount(selectedBar.count))}</div>
                </div>
                <strong class="ra-nowrap">${formatCentsToUsd(selectedBar.spentCents)}</strong>
              </div>
            `
            : ''
        }
      `,
    });
  }

  // --- GRÁFICO 2: Donut por categoría ---
  if (slideIndex === 1) {
    const data = buildChart2CategoryDonut({
      transactions: snap.transactions,
      accounts: snap.accounts,
      categories: snap.categories,
      period: activePeriod,
    });

    let body = '';
    if (data.slices.length === 0) {
      body = renderGloboMichito({ mood: 'dormido', text: tr('dashboard.chart2Empty') });
    } else {
      let angle = 0;
      const paths = data.slices
        .map((slice) => {
          const sweep = data.totalSpentCents > 0 ? (slice.spentCents / data.totalSpentCents) * 360 : 0;
          const d = buildSvgArcSlice(76, 76, 66, 36, angle, angle + Math.max(2, sweep));
          angle += sweep;
          return `<path d="${d}" fill="${slice.color}" stroke="#FFFFFF" stroke-width="2" />`;
        })
        .join('');

      const legendHtml = data.slices
        .map(
          (slice) => `
          <div class="ra-dash-legend-row">
            <span class="ra-dash-swatch" style="background:${slice.color}"></span>
            <span class="ra-truncate" style="flex:1">${escapeHtml(slice.label)}</span>
            <span class="ra-muted ra-nowrap">${slice.percent}%</span>
            <strong class="ra-nowrap">${formatCentsToUsd(slice.spentCents)}</strong>
          </div>
        `,
        )
        .join('');

      body = `
        ${renderPanelHundido({
          white: true,
          content: `
            <div class="ra-dash-donut-wrap">
              <svg viewBox="0 0 152 152" width="136" height="136" shape-rendering="crispEdges" role="img" aria-label="${escapeHtml(tr('dashboard.chart2Title'))}">
                ${paths}
                <circle cx="76" cy="76" r="34" fill="#FFFFFF" stroke="var(--ra-ink)" stroke-width="2" />
              </svg>
            </div>
            <div class="ra-dash-legend">${legendHtml}</div>
          `,
        })}
      `;
    }

    return renderTarjeta({
      eyebrow: tr('dashboard.chart2Title'),
      content: `
        <div class="ra-row-between">
          <span class="ra-dash-hero">${renderPixelDigitsSvg(formatCentsToUsd(data.totalSpentCents), { height: 22, color: 'currentColor' })}</span>
          ${renderPeriodToggleHtml(isMonthly)}
        </div>
        <div class="ra-muted">${escapeHtml(activeRangeText)}</div>
        ${body}
      `,
    });
  }

  // --- GRÁFICO 3: Ingresos, gastos y ahorro ---
  if (slideIndex === 2) {
    const data = buildChart3IncomeExpensesSavings({
      transactions: snap.transactions,
      accounts: snap.accounts,
      budget: snap.budget,
      period: activePeriod,
    });

    if (!data.hasIncome) {
      return renderTarjeta({
        eyebrow: tr('dashboard.chart3Title'),
        content: `
          <div class="ra-row-between">
            <span class="ra-muted">${escapeHtml(activeRangeText)}</span>
            ${renderPeriodToggleHtml(isMonthly)}
          </div>
          ${renderGloboMichito({
            mood: 'dormido',
            text: tr('dashboard.chart3NoIncome'),
          })}
          ${renderBoton({
            label: tr('dashboard.chart3ConfigureIncome'),
            variant: 'primary',
            fullWidth: true,
            attrs: 'data-dash-action="go-budget-income"',
          })}
        `,
      });
    }

    const totalBase = Math.max(1, data.incomeCents + data.expensesCents + data.savingsCents);
    const slices = [
      {
        label: tr('dashboard.chart3Income'),
        cents: data.incomeCents,
        color: '#0057A3',
        pct: Math.round((data.incomeCents * 100) / totalBase),
      },
      {
        label: tr('dashboard.chart3Expenses'),
        cents: data.expensesCents,
        color: '#C93B3B',
        pct: data.expensesPercent,
      },
      {
        label: tr('dashboard.chart3Savings'),
        cents: data.savingsCents,
        color: '#1F7A3E',
        pct: data.savingsPercent,
      },
    ];

    let angle = 0;
    const piePaths = slices
      .filter((s) => s.cents > 0)
      .map((s) => {
        const sweep = (s.cents / totalBase) * 360;
        const d = buildSvgArcSlice(76, 76, 66, 0, angle, angle + Math.max(2, sweep));
        angle += sweep;
        return `<path d="${d}" fill="${s.color}" stroke="#FFFFFF" stroke-width="2" />`;
      })
      .join('');

    return renderTarjeta({
      eyebrow: tr('dashboard.chart3Title'),
      content: `
        <div class="ra-row-between">
          <span class="ra-dash-hero">${renderPixelDigitsSvg(formatCentsToUsd(data.savingsCents), { height: 22, color: 'currentColor' })}</span>
          ${renderPeriodToggleHtml(isMonthly)}
        </div>
        <div class="ra-muted">${escapeHtml(activeRangeText)} · ${escapeHtml(tr('dashboard.chart3Savings'))}</div>
        ${renderPanelHundido({
          white: true,
          content: `
            <div class="ra-dash-donut-wrap">
              <svg viewBox="0 0 152 152" width="136" height="136" shape-rendering="crispEdges" role="img" aria-label="${escapeHtml(tr('dashboard.chart3Title'))}">
                ${piePaths}
              </svg>
            </div>
            <div class="ra-dash-legend">
              ${slices
                .map(
                  (s) => `
                <div class="ra-dash-legend-row">
                  <span class="ra-dash-swatch" style="background:${s.color}"></span>
                  <span class="ra-truncate" style="flex:1">${escapeHtml(s.label)}</span>
                  <strong class="ra-nowrap">${formatCentsToUsd(s.cents)}</strong>
                </div>
              `,
                )
                .join('')}
            </div>
          `,
        })}
      `,
    });
  }

  // --- GRÁFICO 4: Tendencia últimos 6 periodos (línea pixel escalonada) ---
  if (slideIndex === 3) {
    const data = buildChart4SpendingTrend({
      transactions: snap.transactions,
      accounts: snap.accounts,
      latestPeriod: currentPeriod,
      paydayConfig: periodConfig,
      periodCount: 6,
    });

    let body = '';
    if (!data.hasAnyData) {
      body = renderGloboMichito({ mood: 'dormido', text: tr('dashboard.chart4Empty') });
    } else {
      const svgW = 312;
      const svgH = 166;
      const padL = 48;
      const padR = 14;
      const padT = 18;
      const padB = 28;
      const plotW = svgW - padL - padR;
      const plotH = svgH - padT - padB;
      const maxScale = Math.ceil((data.maxSpentCents * 1.15) / 100) * 100;

      const coords = data.points.map((pt, idx) => {
        const x =
          data.points.length > 1
            ? Math.round(padL + (idx / (data.points.length - 1)) * plotW)
            : Math.round(padL + plotW / 2);
        const y = Math.round(padT + plotH - (pt.spentCents / Math.max(1, maxScale)) * plotH);
        return { x, y, pt };
      });

      // Línea pixel escalonada (step path)
      const stepSegments: string[] = [];
      for (let i = 0; i < coords.length; i++) {
        const cur = coords[i];
        if (i === 0) {
          stepSegments.push(`M ${cur.x} ${cur.y}`);
        } else {
          const prev = coords[i - 1];
          const midX = Math.round((prev.x + cur.x) / 2);
          stepSegments.push(`L ${midX} ${prev.y} L ${midX} ${cur.y} L ${cur.x} ${cur.y}`);
        }
      }

      const nodesSvg = coords
        .map(({ x, y, pt }, idx) => {
          const size = pt.isLatest ? 10 : 6;
          const half = Math.floor(size / 2);
          const fill = pt.isLatest ? 'var(--ra-alert-red)' : 'var(--ra-accent)';
          const shortAxisLabel = pt.shortLabel.split('–')[0] ?? pt.shortLabel;
          const showLbl = idx === 0 || idx === coords.length - 1 || idx === 2 || idx === 4;
          return `
            <rect x="${x - half}" y="${y - half}" width="${size}" height="${size}" fill="${fill}" stroke="var(--ra-ink)" stroke-width="1.5" />
            ${
              showLbl
                ? `<text x="${x}" y="${svgH - 6}" text-anchor="middle" font-size="10" font-weight="${pt.isLatest ? '700' : '400'}" fill="var(--ra-text)">${escapeHtml(shortAxisLabel)}</text>`
                : ''
            }
          `;
        })
        .join('');

      body = renderPanelHundido({
        white: true,
        content: `
          <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="${svgH}" shape-rendering="crispEdges" role="img" aria-label="${escapeHtml(tr('dashboard.chart4Title'))}">
            <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--ra-ink)" stroke-width="1" />
            <line x1="${padL}" y1="${padT + plotH}" x2="${svgW - padR}" y2="${padT + plotH}" stroke="var(--ra-ink)" stroke-width="1" />
            <text x="${padL - 4}" y="${padT + 9}" text-anchor="end" font-size="11" fill="var(--ra-text)">${escapeHtml(formatCentsToUsd(maxScale))}</text>
            <text x="${padL - 4}" y="${padT + plotH}" text-anchor="end" font-size="11" fill="var(--ra-text)">$0</text>
            <path d="${stepSegments.join(' ')}" fill="none" stroke="var(--ra-accent)" stroke-width="2.5" />
            ${nodesSvg}
          </svg>
        `,
      });
    }

    return renderTarjeta({
      eyebrow: tr('dashboard.chart4Title'),
      content: `
        <div class="ra-row-between">
          <span class="ra-dash-hero">${renderPixelDigitsSvg(formatCentsToUsd(data.latestSpentCents), { height: 22, color: 'currentColor' })}</span>
          <span class="ra-tag">${escapeHtml(tr('dashboard.chart4Subtitle', { count: data.points.length }))}</span>
        </div>
        ${body}
      `,
    });
  }

  // --- GRÁFICO 5: Top 5 comercios (barras horizontales) ---
  if (slideIndex === 4) {
    const data = buildChart5TopMerchants({
      transactions: snap.transactions,
      accounts: snap.accounts,
      period: activePeriod,
    });
    const maxCents = data.bars.reduce((m, b) => Math.max(m, b.spentCents), 0);

    const body =
      data.bars.length === 0
        ? renderGloboMichito({ mood: 'dormido', text: tr('dashboard.chart5Empty') })
        : renderPanelHundido({
            white: true,
            content: `
              <div class="ra-dash-hbars">
                ${data.bars
                  .map((bar, idx) => {
                    const widthPct = maxCents > 0 ? Math.max(8, Math.round((bar.spentCents * 100) / maxCents)) : 0;
                    return `
                      <div class="ra-dash-hbar-item">
                        <div class="ra-row-between">
                          <span class="ra-truncate" style="font-weight:600">${idx + 1}. ${escapeHtml(bar.merchantDisplay)}</span>
                          <strong class="ra-nowrap">${formatCentsToUsd(bar.spentCents)}</strong>
                        </div>
                        <div class="ra-dash-hbar-track">
                          <div class="ra-dash-hbar-fill" style="width:${widthPct}%"></div>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `,
          });

    return renderTarjeta({
      eyebrow: tr('dashboard.chart5Title'),
      content: `
        <div class="ra-row-between">
          <span class="ra-dash-hero">${renderPixelDigitsSvg(formatCentsToUsd(data.totalSpentCents), { height: 22, color: 'currentColor' })}</span>
          ${renderPeriodToggleHtml(isMonthly)}
        </div>
        <div class="ra-muted">${escapeHtml(activeRangeText)}</div>
        ${body}
      `,
    });
  }

  // --- GRÁFICO 6: Gasto por tarjeta (barras horizontales con color de tarjeta) ---
  const data = buildChart6SpendByCard({
    transactions: snap.transactions,
    accounts: snap.accounts,
    period: activePeriod,
  });
  const maxCents = data.bars.reduce((m, b) => Math.max(m, b.spentCents), 0);

  const body =
    data.bars.length === 0
      ? renderGloboMichito({ mood: 'dormido', text: tr('dashboard.chart6Empty') })
      : renderPanelHundido({
          white: true,
          content: `
            <div class="ra-dash-hbars">
              ${data.bars
                .map((bar) => {
                  const widthPct = maxCents > 0 ? Math.max(8, Math.round((bar.spentCents * 100) / maxCents)) : 0;
                  return `
                    <div class="ra-dash-hbar-item">
                      <div class="ra-row-between">
                        <span class="ra-truncate" style="font-weight:600">${escapeHtml(bar.label)}</span>
                        <strong class="ra-nowrap">${formatCentsToUsd(bar.spentCents)}</strong>
                      </div>
                      <div class="ra-dash-hbar-track">
                        <div class="ra-dash-hbar-fill" style="width:${widthPct}%;background:${bar.color}"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `,
        });

  return renderTarjeta({
    eyebrow: tr('dashboard.chart6Title'),
    content: `
      <div class="ra-row-between">
        <span class="ra-dash-hero">${renderPixelDigitsSvg(formatCentsToUsd(data.totalSpentCents), { height: 22, color: 'currentColor' })}</span>
        ${renderPeriodToggleHtml(isMonthly)}
      </div>
      <div class="ra-muted">${escapeHtml(activeRangeText)}</div>
      ${body}
    `,
  });
}

const SLIDE_TITLE_KEYS = [
  'dashboard.chart1Title',
  'dashboard.chart2Title',
  'dashboard.chart3Title',
  'dashboard.chart4Title',
  'dashboard.chart5Title',
  'dashboard.chart6Title',
] as const;

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function renderDashboardView(container: HTMLElement, app: AppController): void {
  const renderedSlides = new Set<number>();

  const dotsHtml = Array.from({ length: TOTAL_CHARTS }, (_, idx) => {
    const active = idx === activeSlideIndex;
    return `<span class="ra-dash-dot${active ? ' is-active' : ''}" data-dash-dot="${idx}" aria-hidden="true"></span>`;
  }).join('');

  const slidesHtml = Array.from({ length: TOTAL_CHARTS }, (_, idx) => {
    const chartName = tr(SLIDE_TITLE_KEYS[idx]);
    const slideLabel = `${chartName} — ${tr('dashboard.chartAnnouncement', { current: idx + 1, total: TOTAL_CHARTS })}`;
    return `<section class="ra-dash-slide" role="group" aria-roledescription="slide" aria-label="${escapeHtml(slideLabel)}" data-dash-slide="${idx}"></section>`;
  }).join('');

  const initialAnnouncement = tr('dashboard.chartAnnouncement', {
    current: activeSlideIndex + 1,
    total: TOTAL_CHARTS,
  });

  container.innerHTML = `
    <div
      class="ra-dash-carousel-wrap"
      role="region"
      aria-roledescription="${escapeHtml(tr('dashboard.carouselRoleDesc'))}"
      aria-label="${escapeHtml(tr('dashboard.carouselAria'))}"
      tabindex="0"
      data-dash-region
    >
      <div class="ra-dash-carousel-track" data-dash-track>
        ${slidesHtml}
      </div>

      <div class="ra-dash-indicator" aria-live="polite" aria-atomic="true">
        <div class="ra-dash-dots" aria-hidden="true">${dotsHtml}</div>
        <span class="ra-muted ra-dash-counter" data-dash-counter>${escapeHtml(
          tr('dashboard.slideCounter', { current: activeSlideIndex + 1, total: TOTAL_CHARTS }),
        )}</span>
        <span class="ra-sr-only" data-dash-announce>${escapeHtml(initialAnnouncement)}</span>
      </div>
    </div>
  `;

  const region = container.querySelector<HTMLElement>('[data-dash-region]');
  const track = container.querySelector<HTMLElement>('[data-dash-track]');
  const slides = Array.from(container.querySelectorAll<HTMLElement>('[data-dash-slide]'));

  // Carga perezosa por gráfico + vecinos inmediatos para que el deslizamiento nunca muestre hueco
  const ensureSlideRendered = (idx: number, force = false): void => {
    if (idx < 0 || idx >= TOTAL_CHARTS) return;
    if (!force && renderedSlides.has(idx)) return;
    const slideEl = slides[idx];
    if (!slideEl) return;
    slideEl.innerHTML = renderSlideContent(idx, app);
    renderedSlides.add(idx);
    wireSlideInteractiveEvents(slideEl, idx);
  };

  const ensureSlideAndNeighbors = (idx: number, force = false): void => {
    ensureSlideRendered(idx, force);
    if (idx - 1 >= 0) ensureSlideRendered(idx - 1, force);
    if (idx + 1 < TOTAL_CHARTS) ensureSlideRendered(idx + 1, force);
  };

  const wireSlideInteractiveEvents = (slideEl: HTMLElement, idx: number): void => {
    slideEl.querySelectorAll<HTMLButtonElement>('[data-dash-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundService.playClick();
        periodChoice = btn.dataset.dashPeriod === 'previous' ? 'previous' : 'current';
        selectedDailyBarIso = null;
        renderedSlides.clear();
        ensureSlideAndNeighbors(activeSlideIndex, true);
      });
    });

    if (idx === 0) {
      slideEl.querySelectorAll<SVGElement>('[data-bar-date]').forEach((bar) => {
        bar.addEventListener('click', () => {
          soundService.playClick();
          const iso = bar.dataset.barDate ?? null;
          selectedDailyBarIso = selectedDailyBarIso === iso ? null : iso;
          ensureSlideRendered(0, true);
        });
      });
    }

    slideEl.querySelector('[data-dash-action="go-budget-income"]')?.addEventListener('click', () => {
      soundService.playClick();
      app.openWindow('presupuesto');
    });
  };

  const updateIndicatorUi = (): void => {
    const counter = container.querySelector<HTMLElement>('[data-dash-counter]');
    const announce = container.querySelector<HTMLElement>('[data-dash-announce]');
    if (counter) {
      counter.textContent = tr('dashboard.slideCounter', {
        current: activeSlideIndex + 1,
        total: TOTAL_CHARTS,
      });
    }
    if (announce) {
      announce.textContent = tr('dashboard.chartAnnouncement', {
        current: activeSlideIndex + 1,
        total: TOTAL_CHARTS,
      });
    }
    container.querySelectorAll<HTMLElement>('[data-dash-dot]').forEach((dot) => {
      const idx = Number.parseInt(dot.dataset.dashDot ?? '0', 10);
      dot.classList.toggle('is-active', idx === activeSlideIndex);
    });
  };

  const scrollToSlide = (idx: number, smooth = true): void => {
    const clamped = Math.max(0, Math.min(TOTAL_CHARTS - 1, idx));
    saveSlideIndex(clamped);
    ensureSlideAndNeighbors(clamped);
    updateIndicatorUi();
    if (track) {
      const slideW = track.clientWidth || 360;
      const useSmooth = smooth && !prefersReducedMotion();
      track.scrollTo({
        left: clamped * slideW,
        behavior: useSmooth ? 'smooth' : 'auto',
      });
    }
  };

  const commitScrollPosition = (): void => {
    if (!track) return;
    const slideW = track.clientWidth || 1;
    const nextIdx = Math.max(0, Math.min(TOTAL_CHARTS - 1, Math.round(track.scrollLeft / slideW)));
    if (nextIdx !== activeSlideIndex) {
      saveSlideIndex(nextIdx);
      ensureSlideAndNeighbors(nextIdx);
      updateIndicatorUi();
    }
  };

  // Renderizar gráfica activa + vecinas inmediatas y restaurar última vista sin salto
  ensureSlideAndNeighbors(activeSlideIndex);
  if (track && activeSlideIndex > 0) {
    requestAnimationFrame(() => {
      const slideW = track.clientWidth || 360;
      track.scrollLeft = activeSlideIndex * slideW;
    });
  }

  let scrollDebounce: number | null = null;
  track?.addEventListener('scroll', () => {
    if (scrollDebounce !== null) window.clearTimeout(scrollDebounce);
    scrollDebounce = window.setTimeout(commitScrollPosition, 90);
  }, { passive: true });
  track?.addEventListener('scrollend', () => {
    if (scrollDebounce !== null) {
      window.clearTimeout(scrollDebounce);
      scrollDebounce = null;
    }
    commitScrollPosition();
  });

  // Escritorio: arrastre con mouse (solo mouse; en pantalla táctil usa scroll nativo 100%)
  if (track) {
    let draggingMouse = false;
    let dragStartX = 0;
    let dragStartScrollLeft = 0;

    track.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select')) return;
      draggingMouse = true;
      dragStartX = e.clientX;
      dragStartScrollLeft = track.scrollLeft;
      track.classList.add('is-mouse-dragging');
      track.setPointerCapture(e.pointerId);
    });

    track.addEventListener('pointermove', (e: PointerEvent) => {
      if (!draggingMouse) return;
      const dx = e.clientX - dragStartX;
      track.scrollLeft = dragStartScrollLeft - dx;
    });

    const finishMouseDrag = (e: PointerEvent) => {
      if (!draggingMouse) return;
      draggingMouse = false;
      track.classList.remove('is-mouse-dragging');
      if (track.hasPointerCapture(e.pointerId)) {
        track.releasePointerCapture(e.pointerId);
      }
      const dx = e.clientX - dragStartX;
      const slideW = track.clientWidth || 360;
      const threshold = Math.min(60, slideW * 0.15);
      if (dx <= -threshold && activeSlideIndex < TOTAL_CHARTS - 1) {
        scrollToSlide(activeSlideIndex + 1, true);
      } else if (dx >= threshold && activeSlideIndex > 0) {
        scrollToSlide(activeSlideIndex - 1, true);
      } else {
        scrollToSlide(activeSlideIndex, true);
      }
    };

    track.addEventListener('pointerup', finishMouseDrag);
    track.addEventListener('pointercancel', finishMouseDrag);
  }

  // Escritorio: teclas ← →
  const handleKeyDown = (e: KeyboardEvent): void => {
    if (!region || !region.isConnected) {
      document.removeEventListener('keydown', handleKeyDown);
      return;
    }
    const activeTag = (document.activeElement?.tagName ?? '').toLowerCase();
    if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (activeSlideIndex < TOTAL_CHARTS - 1) {
        scrollToSlide(activeSlideIndex + 1, true);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (activeSlideIndex > 0) {
        scrollToSlide(activeSlideIndex - 1, true);
      }
    }
  };
  document.addEventListener('keydown', handleKeyDown);
}
