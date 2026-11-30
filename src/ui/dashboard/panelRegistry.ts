import { buildDailySpendSummary, type DailySpendBar } from '../../domain/dailySpend';
import { formatCentsToUsd } from '../../domain/money';
import {
  formatYmdDisplay,
  getPayPeriodForDate,
  getTodayElSalvador,
} from '../../domain/payPeriod';
import { soundService } from '../../services/soundService';
import {
  renderGloboMichito,
  renderPanelHundido,
  renderTarjeta,
} from '../components/index';
import { escapeHtml } from '../dom';
import type { AppController } from '../types';

export interface DashboardPanelDefinition {
  id: string;
  title: string;
  render(container: HTMLElement, app: AppController): void;
}

let selectedDateIso: string | null = null;

function renderDailySpendPanel(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const today = getTodayElSalvador();
  const period = getPayPeriodForDate(today, {
    start1: snap.settings.paydayStart1,
    start2: snap.settings.paydayStart2,
  });

  const data = buildDailySpendSummary({
    transactions: snap.transactions,
    accounts: snap.accounts,
    budget: snap.budget,
    period,
    today,
  });

  const selectedBar: DailySpendBar | null =
    selectedDateIso !== null
      ? data.days.find((d) => d.dateIso === selectedDateIso) ?? null
      : null;

  const svgWidth = 312;
  const svgHeight = 186;
  const padLeft = 44;
  const padRight = 8;
  const padTop = 16;
  const padBottom = 26;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const maxScaleCents =
    data.maxBarCents > 0 ? Math.ceil((data.maxBarCents * 1.15) / 100) * 100 : 1000;
  const stepX = plotW / Math.max(1, data.days.length);
  const barW = Math.max(8, Math.floor(stepX - 3));

  const budgetLineY =
    data.dailyBudgetCents !== null
      ? Math.round(padTop + plotH - (data.dailyBudgetCents / maxScaleCents) * plotH)
      : null;

  const barsSvg = data.days
    .map((day, idx) => {
      const x = Math.round(padLeft + idx * stepX + (stepX - barW) / 2);
      const isSelected = selectedDateIso === day.dateIso;
      const barH =
        day.isFuture || day.spentCents <= 0
          ? 0
          : Math.max(4, Math.round((day.spentCents / maxScaleCents) * plotH));
      const y = padTop + plotH - barH;

      const todayHighlight = day.isToday
        ? `<rect x="${x - 2}" y="${padTop}" width="${barW + 4}" height="${plotH}" fill="var(--ra-track)" opacity="0.65" />`
        : '';

      const fillAttr = day.exceedsDailyBudget ? 'url(#ra-alert-hatch)' : 'var(--ra-accent)';

      const barRect =
        barH > 0
          ? `<rect x="${x}" y="${y}" width="${barW}" height="${barH}" fill="${fillAttr}" stroke="var(--ra-ink)" stroke-width="${isSelected ? 2 : 1}" />`
          : '';

      const showLabel =
        idx === 0 || idx === data.days.length - 1 || day.isToday || idx % 3 === 0;
      const labelText = showLabel
        ? `<text x="${Math.round(x + barW / 2)}" y="${svgHeight - 6}" text-anchor="middle" font-size="12" font-weight="${day.isToday ? '700' : '400'}" fill="var(--ra-text)">${day.dayNumber}</text>`
        : '';

      const hitRect = `<rect x="${Math.round(padLeft + idx * stepX)}" y="${padTop}" width="${Math.ceil(stepX)}" height="${plotH + padBottom}" fill="transparent" data-bar-date="${day.dateIso}" style="cursor:pointer" />`;

      return `${todayHighlight}${barRect}${labelText}${hitRect}`;
    })
    .join('');

  const topTickLabel =
    data.hasExpenses || data.dailyBudgetCents ? formatCentsToUsd(maxScaleCents) : '$0';

  const chartSvg = `
    <svg viewBox="0 0 ${svgWidth} ${svgHeight}" width="100%" height="${svgHeight}" shape-rendering="crispEdges" role="img" aria-label="Gráfico de gasto diario de la quincena">
      <defs>
        <pattern id="ra-alert-hatch" width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="var(--ra-alert-red)" />
          <path d="M0,6 L6,0 M-1,1 L1,-1 M5,7 L7,5" stroke="var(--ra-white)" stroke-width="1.5" />
        </pattern>
      </defs>

      <line x1="${padLeft}" y1="${padTop}" x2="${padLeft}" y2="${padTop + plotH}" stroke="var(--ra-ink)" stroke-width="1" />
      <line x1="${padLeft}" y1="${padTop + plotH}" x2="${svgWidth - padRight}" y2="${padTop + plotH}" stroke="var(--ra-ink)" stroke-width="1" />

      <text x="${padLeft - 4}" y="${padTop + 10}" text-anchor="end" font-size="12" fill="var(--ra-text)">${escapeHtml(topTickLabel)}</text>
      <text x="${padLeft - 4}" y="${padTop + plotH}" text-anchor="end" font-size="12" fill="var(--ra-text)">$0</text>

      ${barsSvg}

      ${
        budgetLineY !== null
          ? `<line x1="${padLeft}" y1="${budgetLineY}" x2="${svgWidth - padRight}" y2="${budgetLineY}" stroke="var(--ra-ink)" stroke-width="1.5" stroke-dasharray="4 3" />`
          : ''
      }
    </svg>
  `;

  const periodRange = `${formatYmdDisplay(period.start)} - ${formatYmdDisplay(period.end)}`;

  container.innerHTML = renderTarjeta({
    eyebrow: 'GASTO DIARIO DE LA QUINCENA',
    content: `
      <div class="ra-row-between">
        <span class="ra-muted">${escapeHtml(periodRange)}</span>
        ${
          data.dailyBudgetCents !== null
            ? `<span class="ra-tag">Meta/día: ${formatCentsToUsd(data.dailyBudgetCents)}</span>`
            : ''
        }
      </div>

      ${renderPanelHundido({
        white: true,
        content: chartSvg,
      })}

      ${
        selectedBar
          ? `
        <div class="ra-chart-tooltip${selectedBar.exceedsDailyBudget ? ' is-alert' : ''}" role="status">
          <div>
            <strong>${escapeHtml(selectedBar.dateDisplay)}${selectedBar.isToday ? ' (Hoy)' : ''}</strong>
            <div>${selectedBar.isFuture ? 'Día futuro' : `${selectedBar.count} ${selectedBar.count === 1 ? 'movimiento' : 'movimientos'}`}</div>
          </div>
          <strong>${formatCentsToUsd(selectedBar.spentCents)}</strong>
        </div>
      `
          : ''
      }

      ${
        !data.hasExpenses
          ? renderGloboMichito({
              mood: 'dormido',
              text: 'El gráfico se llenará automáticamente al registrar tus gastos diarios.',
            })
          : ''
      }

      <div class="ra-grid-2">
        ${renderPanelHundido({
          content: `
            <div class="ra-muted">Total gastado</div>
            <div class="ra-kpi-figure">${formatCentsToUsd(data.totalSpentCents)}</div>
          `,
        })}
        ${renderPanelHundido({
          content: `
            <div class="ra-muted">Promedio diario</div>
            <div class="ra-kpi-figure">${formatCentsToUsd(data.dailyAverageCents)}</div>
          `,
        })}
      </div>
    `,
  });

  container.querySelectorAll<SVGElement>('[data-bar-date]').forEach((bar) => {
    bar.addEventListener('click', () => {
      soundService.playClick();
      const dateIso = bar.dataset.barDate ?? null;
      selectedDateIso = selectedDateIso === dateIso ? null : dateIso;
      renderDailySpendPanel(container, app);
    });
  });
}

export const DASHBOARD_PANELS: readonly DashboardPanelDefinition[] = [
  {
    id: 'daily_spend',
    title: 'Gasto diario de la quincena',
    render: renderDailySpendPanel,
  },
];
