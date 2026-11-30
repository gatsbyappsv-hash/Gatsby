import { describe, expect, it } from 'vitest';
import {
  addCents,
  assertCents,
  calculatePercent,
  formatCentsToPlainDecimal,
  formatCentsToUsd,
  parseUsdToCents,
  subtractCents,
  sumCents,
} from '../../src/domain/money';

describe('money (aritmética en centavos enteros)', () => {
  it('parsea cadenas USD sin errores de punto flotante', () => {
    expect(parseUsdToCents('0.10')).toBe(10);
    expect(parseUsdToCents('0.20')).toBe(20);
    expect(parseUsdToCents('19.99')).toBe(1999);
    expect(parseUsdToCents('12.5')).toBe(1250);
    expect(parseUsdToCents('12')).toBe(1200);
    expect(parseUsdToCents('$1,234.56')).toBe(123456);
    expect(parseUsdToCents('.05')).toBe(5);
    expect(parseUsdToCents('0')).toBe(0);
    expect(parseUsdToCents('-15.75')).toBe(-1575);
    expect(parseUsdToCents('1.15')).toBe(115);
    expect(parseUsdToCents('29.99')).toBe(2999);
  });

  it('rechaza entradas inválidas o con más de 2 decimales', () => {
    expect(parseUsdToCents('')).toBeNull();
    expect(parseUsdToCents('.')).toBeNull();
    expect(parseUsdToCents('abc')).toBeNull();
    expect(parseUsdToCents('12.345')).toBeNull();
    expect(parseUsdToCents('12.3.4')).toBeNull();
  });

  it('suma y resta exactamente al centavo (sin 0.1 + 0.2 = 0.30000000000000004)', () => {
    const a = parseUsdToCents('0.10')!;
    const b = parseUsdToCents('0.20')!;
    expect(addCents(a, b)).toBe(30);
    expect(subtractCents(10000, 3333)).toBe(6667);
    expect(sumCents([199, 299, 502])).toBe(1000);
  });

  it('lanza error si recibe un decimal flotante', () => {
    expect(() => assertCents(12.5)).toThrow();
    expect(() => addCents(100, 0.1)).toThrow();
  });

  it('formatea centavos correctamente a USD', () => {
    expect(formatCentsToUsd(0)).toBe('$0.00');
    expect(formatCentsToUsd(5)).toBe('$0.05');
    expect(formatCentsToUsd(123456)).toBe('$1,234.56');
    expect(formatCentsToUsd(-450)).toBe('-$4.50');
    expect(formatCentsToUsd(450, { showPlus: true })).toBe('+$4.50');
    expect(formatCentsToPlainDecimal(1250)).toBe('12.50');
  });

  it('calcula porcentajes enteros de forma segura', () => {
    expect(calculatePercent(8000, 10000)).toBe(80);
    expect(calculatePercent(10000, 10000)).toBe(100);
    expect(calculatePercent(12500, 10000)).toBe(125);
    expect(calculatePercent(500, 0)).toBe(0);
    expect(calculatePercent(0, 10000)).toBe(0);
  });
});
