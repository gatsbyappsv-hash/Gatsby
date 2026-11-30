import { APP_CONFIG } from '../config/appConfig';
import { assertCents, formatCentsToPlainDecimal } from '../domain/money';
import {
  extractTimeHmFromIso,
  formatIsoDateDisplay,
  getNowIsoElSalvador,
} from '../domain/payPeriod';
import {
  TRANSACTION_TYPE_LABELS,
  type Account,
  type AppSettings,
  type BackupData,
  type BackupPayload,
  type Category,
  type Transaction,
} from '../domain/types';
import type { IFinanceStore } from '../repositories/interfaces';

export function serializeBackup(data: BackupData): string {
  const payload: BackupPayload = {
    schemaVersion: APP_CONFIG.SCHEMA_VERSION,
    appName: APP_CONFIG.APP_NAME,
    exportedAt: getNowIsoElSalvador(),
    data,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseAndValidateBackup(jsonText: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('El archivo no contiene un JSON válido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Estructura de respaldo inválida.');
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion > APP_CONFIG.SCHEMA_VERSION) {
    throw new Error('Versión de esquema no compatible.');
  }

  if (!obj.data || typeof obj.data !== 'object') {
    throw new Error('Falta el bloque de datos en el respaldo.');
  }

  const data = obj.data as Record<string, unknown>;
  const requiredArrays = [
    'transactions',
    'accounts',
    'categories',
    'merchantRules',
    'budgets',
    'savingsGoals',
    'savingsContributions',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(data[key])) {
      throw new Error(`El respaldo no contiene la colección "${key}".`);
    }
  }

  if (!data.settings || typeof data.settings !== 'object') {
    throw new Error('El respaldo no contiene configuración válida.');
  }

  // Validar que todos los montos vengan como centavos enteros seguros
  for (const tx of data.transactions as Transaction[]) {
    if (!tx || typeof tx.id !== 'string') {
      throw new Error('Movimiento inválido en el respaldo.');
    }
    assertCents(tx.amountCents, 'monto de movimiento en respaldo');
  }

  for (const goal of data.savingsGoals as Array<{ targetCents: number }>) {
    assertCents(goal.targetCents, 'monto de meta en respaldo');
  }

  for (const contrib of data.savingsContributions as Array<{ amountCents: number }>) {
    assertCents(contrib.amountCents, 'aporte de ahorro en respaldo');
  }

  for (const b of data.budgets as Array<{
    expectedIncomeCents: number;
    totalBudgetCents: number;
    discretionaryBudgetCents: number;
    categoryLimits: Record<string, number>;
  }>) {
    assertCents(b.expectedIncomeCents, 'ingreso esperado en respaldo');
    assertCents(b.totalBudgetCents, 'presupuesto total en respaldo');
    assertCents(b.discretionaryBudgetCents, 'presupuesto discrecional en respaldo');
    for (const val of Object.values(b.categoryLimits ?? {})) {
      assertCents(val, 'límite de categoría en respaldo');
    }
  }

  const normalizedData: BackupData = {
    transactions: data.transactions as BackupData['transactions'],
    accounts: data.accounts as BackupData['accounts'],
    categories: data.categories as BackupData['categories'],
    merchantRules: data.merchantRules as BackupData['merchantRules'],
    budgets: data.budgets as BackupData['budgets'],
    savingsGoals: data.savingsGoals as BackupData['savingsGoals'],
    savingsContributions: data.savingsContributions as BackupData['savingsContributions'],
    settings: data.settings as BackupData['settings'],
    emailAccounts: Array.isArray(data.emailAccounts)
      ? (data.emailAccounts as BackupData['emailAccounts'])
      : [],
    allowedBankSenders: Array.isArray(data.allowedBankSenders)
      ? (data.allowedBankSenders as BackupData['allowedBankSenders'])
      : [],
    bankCatalog: Array.isArray(data.bankCatalog)
      ? (data.bankCatalog as BackupData['bankCatalog'])
      : [],
    unreadableEmails: Array.isArray(data.unreadableEmails)
      ? (data.unreadableEmails as BackupData['unreadableEmails'])
      : [],
    ignoreRules: Array.isArray(data.ignoreRules)
      ? (data.ignoreRules as BackupData['ignoreRules'])
      : [],
  };

  return {
    schemaVersion: obj.schemaVersion,
    appName: typeof obj.appName === 'string' ? obj.appName : APP_CONFIG.APP_NAME,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : getNowIsoElSalvador(),
    data: normalizedData,
  };
}

export async function exportJsonBackupFromStore(store: IFinanceStore): Promise<string> {
  const data = await store.exportAllData();
  const now = getNowIsoElSalvador();
  const updatedSettings: AppSettings = {
    ...data.settings,
    lastBackupAt: now,
    updatedAt: now,
  };
  await store.saveSettings(updatedSettings);
  return serializeBackup({ ...data, settings: updatedSettings });
}

export async function importJsonBackupToStore(
  store: IFinanceStore,
  jsonText: string,
): Promise<BackupPayload> {
  const payload = parseAndValidateBackup(jsonText);
  await store.importAllData(payload.data);
  return payload;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildTransactionsCsv(params: {
  transactions: readonly Transaction[];
  categories: readonly Category[];
  accounts: readonly Account[];
}): string {
  const catMap = new Map(params.categories.map((c) => [c.id, c.name]));
  const accMap = new Map(params.accounts.map((a) => [a.id, a.name]));

  const headers = [
    'Fecha',
    'Hora',
    'Comercio',
    'Tipo',
    'Categoría',
    'Cuenta',
    'Monto (USD)',
    'Estado',
    'Origen',
    'Nota',
  ];

  const rows = params.transactions.map((tx) => [
    formatIsoDateDisplay(tx.occurredAt),
    extractTimeHmFromIso(tx.occurredAt),
    tx.merchant,
    TRANSACTION_TYPE_LABELS[tx.type],
    tx.categoryId ? catMap.get(tx.categoryId) ?? 'Sin categoría' : 'Sin categoría',
    tx.accountId ? accMap.get(tx.accountId) ?? 'Sin cuenta' : 'Sin cuenta',
    formatCentsToPlainDecimal(tx.amountCents),
    tx.status === 'confirmado' ? 'Confirmado' : 'Por revisar',
    tx.source === 'manual' ? 'Manual' : 'Correo',
    tx.note,
  ]);

  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  // BOM UTF-8 para abrir tildes correctamente en Excel
  return '\uFEFF' + lines.join('\r\n');
}

export function isBackupReminderDue(
  settings: AppSettings,
  now: Date = new Date(),
): boolean {
  if (!settings.backupReminderEnabled) {
    return false;
  }
  if (!settings.lastBackupAt) {
    return true;
  }
  const lastMs = Date.parse(settings.lastBackupAt);
  if (Number.isNaN(lastMs)) {
    return true;
  }
  const diffDays = (now.getTime() - lastMs) / 86_400_000;
  return diffDays >= APP_CONFIG.BACKUP_REMINDER_DAYS;
}
