import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysInMonth,
  formatPeriodRange,
  getDaysRemainingInPeriod,
  getNextPayPeriod,
  getPayPeriodForDate,
  getPreviousPayPeriod,
  getRecentPayPeriods,
} from '../../src/domain/payPeriod';

describe('payPeriod (cálculo de quincenas)', () => {
  const defaultConfig = { start1: 1, start2: 16 };

  it('maneja meses de 28 días (febrero no bisiesto)', () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    const p1 = getPayPeriodForDate({ year: 2026, month: 2, day: 10 }, defaultConfig);
    expect(p1.start).toEqual({ year: 2026, month: 2, day: 1 });
    expect(p1.end).toEqual({ year: 2026, month: 2, day: 15 });

    const p2 = getPayPeriodForDate({ year: 2026, month: 2, day: 20 }, defaultConfig);
    expect(p2.start).toEqual({ year: 2026, month: 2, day: 16 });
    expect(p2.end).toEqual({ year: 2026, month: 2, day: 28 });
  });

  it('maneja febrero bisiesto (29 días)', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    const p2 = getPayPeriodForDate({ year: 2028, month: 2, day: 29 }, defaultConfig);
    expect(p2.start).toEqual({ year: 2028, month: 2, day: 16 });
    expect(p2.end).toEqual({ year: 2028, month: 2, day: 29 });
  });

  it('maneja meses de 30 y 31 días', () => {
    const april2 = getPayPeriodForDate({ year: 2026, month: 4, day: 30 }, defaultConfig);
    expect(april2.start).toEqual({ year: 2026, month: 4, day: 16 });
    expect(april2.end).toEqual({ year: 2026, month: 4, day: 30 });

    const march2 = getPayPeriodForDate({ year: 2026, month: 3, day: 31 }, defaultConfig);
    expect(march2.start).toEqual({ year: 2026, month: 3, day: 16 });
    expect(march2.end).toEqual({ year: 2026, month: 3, day: 31 });
  });

  it('maneja cambio de año con configuración 1 y 16', () => {
    const dec2 = getPayPeriodForDate({ year: 2026, month: 12, day: 31 }, defaultConfig);
    expect(dec2.start).toEqual({ year: 2026, month: 12, day: 16 });
    expect(dec2.end).toEqual({ year: 2026, month: 12, day: 31 });

    const jan1 = getNextPayPeriod(dec2, defaultConfig);
    expect(jan1.start).toEqual({ year: 2027, month: 1, day: 1 });
    expect(jan1.end).toEqual({ year: 2027, month: 1, day: 15 });

    const backToDec2 = getPreviousPayPeriod(jan1, defaultConfig);
    expect(backToDec2).toEqual(dec2);
  });

  it('maneja quincenas personalizadas que cruzan cambio de año (ej. 5 y 20)', () => {
    const custom = { start1: 5, start2: 20 };

    const dec25 = getPayPeriodForDate({ year: 2026, month: 12, day: 25 }, custom);
    expect(dec25.start).toEqual({ year: 2026, month: 12, day: 20 });
    expect(dec25.end).toEqual({ year: 2027, month: 1, day: 4 });

    const jan2 = getPayPeriodForDate({ year: 2027, month: 1, day: 2 }, custom);
    expect(jan2).toEqual(dec25);

    const jan5 = getPayPeriodForDate({ year: 2027, month: 1, day: 5 }, custom);
    expect(jan5.start).toEqual({ year: 2027, month: 1, day: 5 });
    expect(jan5.end).toEqual({ year: 2027, month: 1, day: 19 });
  });

  it('ajusta el día 30/31 en febrero sin huecos ni traslapes', () => {
    const config15_30 = { start1: 15, start2: 30 };

    const feb20 = getPayPeriodForDate({ year: 2026, month: 2, day: 20 }, config15_30);
    expect(feb20.start).toEqual({ year: 2026, month: 2, day: 15 });
    expect(feb20.end).toEqual({ year: 2026, month: 2, day: 27 });

    const feb28 = getPayPeriodForDate({ year: 2026, month: 2, day: 28 }, config15_30);
    expect(feb28.start).toEqual({ year: 2026, month: 2, day: 28 });
    expect(feb28.end).toEqual({ year: 2026, month: 3, day: 14 });

    // Continuidad día a día sin huecos durante todo un año completo (incluyendo cambio de año)
    let cursor = { year: 2026, month: 1, day: 1 };
    for (let i = 0; i < 400; i++) {
      const p = getPayPeriodForDate(cursor, config15_30);
      const nextDay = addDays(p.end, 1);
      const nextP = getPayPeriodForDate(nextDay, config15_30);
      expect(nextP.start).toEqual(nextDay);
      cursor = addDays(cursor, 1);
    }
  });

  it('calcula días restantes y formato DD/MM/AAAA correctamente', () => {
    const p = getPayPeriodForDate({ year: 2026, month: 3, day: 16 }, defaultConfig);
    expect(formatPeriodRange(p)).toBe('16/03/2026 – 31/03/2026');
    expect(getDaysRemainingInPeriod({ year: 2026, month: 3, day: 16 }, p)).toBe(16);
    expect(getDaysRemainingInPeriod({ year: 2026, month: 3, day: 31 }, p)).toBe(1);
    expect(getDaysRemainingInPeriod({ year: 2026, month: 4, day: 1 }, p)).toBe(0);
  });

  it('soporta modo mensual (día 1, día personalizado, febrero 28/29 y cambio de año sin huecos)', () => {
    const monthly1 = { mode: 'monthly' as const, start1: 1, start2: 16, monthlyStartDay: 1 };
    const feb2026 = getPayPeriodForDate({ year: 2026, month: 2, day: 14 }, monthly1);
    expect(feb2026.start).toEqual({ year: 2026, month: 2, day: 1 });
    expect(feb2026.end).toEqual({ year: 2026, month: 2, day: 28 });

    const febLeap = getPayPeriodForDate({ year: 2028, month: 2, day: 14 }, monthly1);
    expect(febLeap.start).toEqual({ year: 2028, month: 2, day: 1 });
    expect(febLeap.end).toEqual({ year: 2028, month: 2, day: 29 });

    // Día de inicio 31 en febrero se ajusta al último día del mes sin huecos
    const monthly31 = { mode: 'monthly' as const, start1: 1, start2: 16, monthlyStartDay: 31 };
    const midFeb = getPayPeriodForDate({ year: 2026, month: 2, day: 15 }, monthly31);
    expect(midFeb.start).toEqual({ year: 2026, month: 1, day: 31 });
    expect(midFeb.end).toEqual({ year: 2026, month: 2, day: 27 });

    const nextFromMidFeb = getNextPayPeriod(midFeb, monthly31);
    expect(nextFromMidFeb.start).toEqual({ year: 2026, month: 2, day: 28 });
    expect(nextFromMidFeb.end).toEqual({ year: 2026, month: 3, day: 30 });

    // Cambio de año con inicio día 15
    const monthly15 = { mode: 'monthly' as const, start1: 1, start2: 16, monthlyStartDay: 15 };
    const dec20 = getPayPeriodForDate({ year: 2026, month: 12, day: 20 }, monthly15);
    expect(dec20.start).toEqual({ year: 2026, month: 12, day: 15 });
    expect(dec20.end).toEqual({ year: 2027, month: 1, day: 14 });

    const recent = getRecentPayPeriods(dec20, monthly15, 6);
    expect(recent).toHaveLength(6);
    expect(recent[5]).toEqual(dec20);
  });
});
