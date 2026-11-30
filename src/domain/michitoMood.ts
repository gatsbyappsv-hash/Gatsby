import { formatCentsToUsd } from './money';
import type { PeriodMode } from './types';
import { tr } from '../i18n/i18n';
import type { MichitoMood } from '../ui/components/Michito';

/**
 * Constantes configurables para el estado emocional de Michito.
 * Modifica estos valores si deseas ajustar la sensibilidad del ritmo de gasto.
 */
export const MICHITO_CONFIG = {
  /** Porcentaje multiplicador del ritmo esperado (100 = exactamente gastado/presupuesto <= días transcurridos/días totales) */
  PACE_LIMIT_PERCENT: 100,
} as const;

export interface MichitoStatus {
  mood: MichitoMood;
  message: string;
  isBudgetExceeded: boolean;
}

/**
 * Determina el estado y mensaje de Michito usando aritmética entera exacta:
 * - dormido: no hay gastos en el periodo.
 * - contento: ritmo igual o menor al esperado (gastado / presupuesto <= días transcurridos / días del periodo).
 * - preocupado: por encima del ritmo esperado o presupuesto excedido.
 */
export function evaluateMichitoStatus(params: {
  spentCents: number;
  budgetCents: number;
  hasBudgetConfigured: boolean;
  elapsedDays: number;
  totalDays: number;
  percent: number;
  periodMode?: PeriodMode;
}): MichitoStatus {
  const {
    spentCents,
    budgetCents,
    hasBudgetConfigured,
    elapsedDays,
    totalDays,
    percent,
    periodMode = 'biweekly',
  } = params;

  if (spentCents <= 0) {
    return {
      mood: 'dormido',
      message: tr('michito.sleepy'),
      isBudgetExceeded: false,
    };
  }

  if (!hasBudgetConfigured || budgetCents <= 0) {
    return {
      mood: 'contento',
      message: tr(
        periodMode === 'monthly' ? 'michito.noBudgetMonthly' : 'michito.noBudgetBiweekly',
        { amount: formatCentsToUsd(spentCents) },
      ),
      isBudgetExceeded: false,
    };
  }

  if (spentCents > budgetCents) {
    return {
      mood: 'preocupado',
      message: tr('michito.exceeded', { percent }),
      isBudgetExceeded: true,
    };
  }

  const safeElapsed = Math.max(1, Math.min(elapsedDays, totalDays));
  const safeTotal = Math.max(1, totalDays);

  // spentCents / budgetCents <= (safeElapsed / safeTotal) * (PACE_LIMIT_PERCENT / 100)
  // Multiplicación cruzada exacta con enteros (sin decimales flotantes):
  const left = spentCents * safeTotal * 100;
  const right = budgetCents * safeElapsed * MICHITO_CONFIG.PACE_LIMIT_PERCENT;

  if (left <= right) {
    return {
      mood: 'contento',
      message: tr('michito.onTrack', { percent }),
      isBudgetExceeded: false,
    };
  }

  return {
    mood: 'preocupado',
    message: tr('michito.fastPace', { percent }),
    isBudgetExceeded: false,
  };
}
