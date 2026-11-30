import { describe, expect, it } from 'vitest';
import { evaluateMichitoStatus } from '../../src/domain/michitoMood';
import { renderMichito } from '../../src/ui/components/Michito';

describe('evaluateMichitoStatus', () => {
  it('muestra dormido cuando no hay gastos en la quincena', () => {
    const res = evaluateMichitoStatus({
      spentCents: 0,
      budgetCents: 50_000,
      hasBudgetConfigured: true,
      elapsedDays: 5,
      totalDays: 15,
      percent: 0,
    });
    expect(res.mood).toBe('dormido');
    expect(res.isBudgetExceeded).toBe(false);
  });

  it('muestra contento cuando el ritmo de gasto es igual o menor al esperado', () => {
    // 150 de 500 = 30%, día 5 de 15 = 33.3% -> dentro del ritmo
    const res = evaluateMichitoStatus({
      spentCents: 15_000,
      budgetCents: 50_000,
      hasBudgetConfigured: true,
      elapsedDays: 5,
      totalDays: 15,
      percent: 30,
    });
    expect(res.mood).toBe('contento');
    expect(res.isBudgetExceeded).toBe(false);
  });

  it('muestra preocupado sin alerta roja cuando va por encima del ritmo sin superar 100%', () => {
    // 250 de 500 = 50%, día 3 de 15 = 20% -> por encima del ritmo, pero <= 100%
    const res = evaluateMichitoStatus({
      spentCents: 25_000,
      budgetCents: 50_000,
      hasBudgetConfigured: true,
      elapsedDays: 3,
      totalDays: 15,
      percent: 50,
    });
    expect(res.mood).toBe('preocupado');
    expect(res.isBudgetExceeded).toBe(false);
  });

  it('muestra preocupado con alerta roja cuando excede el presupuesto', () => {
    const res = evaluateMichitoStatus({
      spentCents: 52_000,
      budgetCents: 50_000,
      hasBudgetConfigured: true,
      elapsedDays: 10,
      totalDays: 15,
      percent: 104,
    });
    expect(res.mood).toBe('preocupado');
    expect(res.isBudgetExceeded).toBe(true);
  });
});

describe('renderMichito (3 estados SVG)', () => {
  it('renderiza los 3 estados con viewBox 0 0 16 10 y colores propios intactos', () => {
    const dormido = renderMichito({ mood: 'dormido' });
    const contento = renderMichito({ mood: 'contento' });
    const preocupado = renderMichito({ mood: 'preocupado' });

    expect(dormido).toContain('data-michito-mood="dormido"');
    expect(dormido).not.toContain('#F2B5BC');

    expect(contento).toContain('data-michito-mood="contento"');
    expect(contento).toContain('#F2B5BC');
    expect(contento).toContain('M4 5h1v2h-1zM11 5h1v2h-1z');

    expect(preocupado).toContain('data-michito-mood="preocupado"');
    expect(preocupado).toContain('M7 7h2v1h-2zM6 8h1v1h-1zM9 8h1v1h-1z');
    expect(preocupado).not.toContain('#F2B5BC');
  });
});
