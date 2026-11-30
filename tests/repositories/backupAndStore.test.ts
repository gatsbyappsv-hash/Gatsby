import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDisplayDaysRemaining } from '../../src/domain/budget';
import { normalizeEmailAddress } from '../../src/domain/emailAddresses';
import { getPayPeriodForDate } from '../../src/domain/payPeriod';
import { DexieFinanceStore } from '../../src/repositories/dexie/DexieFinanceStore';
import {
  buildTransactionsCsv,
  exportJsonBackupFromStore,
  importJsonBackupToStore,
  isBackupReminderDue,
} from '../../src/services/backupService';
import type {
  Account,
  BiweeklyBudget,
  EmailAccount,
  MerchantRule,
  SavingsContribution,
  SavingsGoal,
  Transaction,
} from '../../src/domain/types';

describe('DexieFinanceStore y respaldo completo', () => {
  let store: DexieFinanceStore;
  let dbName: string;

  beforeEach(async () => {
    dbName = `test_finanzas_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    store = new DexieFinanceStore(dbName);
    await store.init();
  });

  afterEach(async () => {
    await store.close();
  });

  it('arranca completamente vacío para usuario nuevo (solo 12 categorías, $0.00, 0 días restantes, 0 cuentas, 0 correos)', async () => {
    const categories = await store.listCategories();
    const accounts = await store.listAccounts();
    const transactions = await store.listTransactions();
    const goals = await store.listSavingsGoals();
    const emails = await store.listEmailAccounts();
    const budget = await store.getBudget();
    const settings = await store.getSettings();

    expect(categories.length).toBe(12);
    expect(categories.map((c) => c.name)).toContain('Comida');
    expect(categories.map((c) => c.name)).toContain('Supermercado');
    expect(accounts.length).toBe(0);
    expect(transactions.length).toBe(0);
    expect(goals.length).toBe(0);
    expect(emails.length).toBe(0);
    expect(budget.isConfigured).toBe(false);
    expect(budget.totalBudgetCents).toBe(0);

    const period = getPayPeriodForDate({ year: 2026, month: 3, day: 10 }, { start1: 1, start2: 16 });
    expect(getDisplayDaysRemaining({ year: 2026, month: 3, day: 10 }, period, budget)).toBe(0);

    expect(settings.currency).toBe('USD');
    expect(settings.dateFormat).toBe('DD/MM/AAAA');
    expect(settings.timezone).toBe('America/El_Salvador');
    expect(settings.paydayStart1).toBe(1);
    expect(settings.paydayStart2).toBe(16);
    expect(settings.soundsEnabled).toBe(false);
  });

  it('marca automáticamente como por_revisar si falta categoría o cuenta', async () => {
    const now = '2026-03-10T10:00:00-06:00';
    const saved = await store.saveTransaction({
      id: 'tx-incomplete',
      amountCents: 1250,
      currency: 'USD',
      merchant: 'Tienda',
      occurredAt: now,
      categoryId: null,
      accountId: null,
      type: 'compra',
      note: '',
      status: 'confirmado',
      source: 'manual',
      sourceRef: null,
      dedupeKey: 'k1',
      createdAt: now,
      updatedAt: now,
    });
    expect(saved.status).toBe('por_revisar');
  });

  it('valida formato, rechaza duplicados y limita a 3 correos de notificaciones', async () => {
    const now = '2026-03-10T10:00:00-06:00';

    await expect(
      store.saveEmailAccount({
        id: 'em-bad',
        address: 'correo-invalido',
        addressNormalized: 'correo-invalido',
        createdAt: now,
      }),
    ).rejects.toThrow(/formato/i);

    await store.saveEmailAccount({
      id: 'em-1',
      address: 'Uno@Test.sv',
      addressNormalized: normalizeEmailAddress('Uno@Test.sv'),
      createdAt: now,
    });

    await expect(
      store.saveEmailAccount({
        id: 'em-dup',
        address: 'uno@test.sv',
        addressNormalized: 'uno@test.sv',
        createdAt: now,
      }),
    ).rejects.toThrow(/agregada/i);

    await store.saveEmailAccount({
      id: 'em-2',
      address: 'dos@test.sv',
      addressNormalized: 'dos@test.sv',
      createdAt: now,
    });
    await store.saveEmailAccount({
      id: 'em-3',
      address: 'tres@test.sv',
      addressNormalized: 'tres@test.sv',
      createdAt: now,
    });

    await expect(
      store.saveEmailAccount({
        id: 'em-4',
        address: 'cuatro@test.sv',
        addressNormalized: 'cuatro@test.sv',
        createdAt: now,
      }),
    ).rejects.toThrow(/3/);
  });

  it('exporta respaldo JSON, borra todo e importa de vuelta sin pérdida al centavo (incluyendo correos)', async () => {
    const now = '2026-03-12T15:30:00-06:00';

    const card: Account = {
      id: 'acc-bac-cred',
      name: 'BAC Clásica',
      bank: 'BAC',
      type: 'credito',
      last4: '4321',
      holder: 'propia',
      includeInMyExpenses: true,
      createdAt: now,
      updatedAt: now,
    };
    await store.saveAccount(card);

    const tx: Transaction = {
      id: 'tx-1',
      amountCents: 2499,
      currency: 'USD',
      merchant: 'Súper Selectos',
      occurredAt: now,
      categoryId: 'cat-supermercado',
      accountId: card.id,
      type: 'compra',
      note: 'Compra quincenal',
      status: 'confirmado',
      source: 'manual',
      sourceRef: null,
      dedupeKey: 'dk-1',
      createdAt: now,
      updatedAt: now,
    };
    await store.saveTransaction(tx);

    const rule: MerchantRule = {
      id: 'rule-1',
      merchantNormalized: 'super selectos',
      merchantDisplay: 'Súper Selectos',
      categoryId: 'cat-supermercado',
      accountId: card.id,
      createdAt: now,
      updatedAt: now,
    };
    await store.saveMerchantRule(rule);

    const budget: BiweeklyBudget = {
      id: 'default',
      isConfigured: true,
      expectedIncomeCents: 90000,
      totalBudgetCents: 55000,
      discretionaryBudgetCents: 12000,
      categoryLimits: { 'cat-supermercado': 18000, 'cat-comida': 8000 },
      updatedAt: now,
    };
    await store.saveBudget(budget);

    const goal: SavingsGoal = {
      id: 'goal-1',
      name: 'Fondo de emergencia',
      targetCents: 150000,
      createdAt: now,
      updatedAt: now,
    };
    await store.saveSavingsGoal(goal);

    const contrib: SavingsContribution = {
      id: 'contrib-1',
      goalId: goal.id,
      amountCents: 25000,
      occurredAt: now,
      note: 'Quincena 1',
      createdAt: now,
    };
    await store.addSavingsContribution(contrib);

    const email: EmailAccount = {
      id: 'em-test-1',
      address: 'alertas@ejemplo.sv',
      addressNormalized: 'alertas@ejemplo.sv',
      createdAt: now,
    };
    await store.saveEmailAccount(email);

    // 1. Exportar respaldo JSON
    const backupJson = await exportJsonBackupFromStore(store);

    // Verificar exportación CSV
    const csv = buildTransactionsCsv({
      transactions: await store.listTransactions(),
      categories: await store.listCategories(),
      accounts: await store.listAccounts(),
    });
    expect(csv).toContain('12/03/2026');
    expect(csv).toContain('Súper Selectos');
    expect(csv).toContain('24.99');

    // 2. Borrar todos los datos
    await store.wipeAllData(true);
    expect((await store.listTransactions()).length).toBe(0);
    expect((await store.listAccounts()).length).toBe(0);
    expect((await store.listMerchantRules()).length).toBe(0);
    expect((await store.listSavingsGoals()).length).toBe(0);
    expect((await store.listEmailAccounts()).length).toBe(0);

    // 3. Importar respaldo de vuelta
    await importJsonBackupToStore(store, backupJson);

    // 4. Verificar restauración exacta sin pérdida
    expect(await store.listTransactions()).toEqual([tx]);
    expect(await store.listMerchantRules()).toEqual([rule]);
    expect(await store.getBudget()).toEqual(budget);
    expect(await store.listSavingsGoals()).toEqual([goal]);
    expect(await store.listSavingsContributions(goal.id)).toEqual([contrib]);
    expect(await store.listEmailAccounts()).toEqual([email]);
    expect((await store.listAccounts()).some((a) => a.id === 'acc-bac-cred')).toBe(true);

    const settingsAfter = await store.getSettings();
    expect(isBackupReminderDue(settingsAfter, new Date())).toBe(false);
  });
});
