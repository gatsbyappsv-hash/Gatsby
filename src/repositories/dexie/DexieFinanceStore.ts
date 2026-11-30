import { APP_CONFIG } from '../../config/appConfig';
import bankCatalogSeed from '../../data/bankCatalog.json';
import { validateNewEmailAddress } from '../../domain/emailAddresses';
import {
  applyGmailAccountsToSettings,
  getConnectedGmailAccounts,
  normalizeGmailEmail,
} from '../../domain/gmailAccounts';
import { assertCents } from '../../domain/money';
import { normalizeMerchant } from '../../domain/merchantRules';
import type {
  Account,
  AllowedBankSender,
  AppSettings,
  BackupData,
  BankCatalogEntry,
  BiweeklyBudget,
  Category,
  EmailAccount,
  IgnoreRule,
  MerchantRule,
  PendingFeedbackRecord,
  SavingsContribution,
  SavingsGoal,
  Transaction,
  UnreadableEmailRecord,
} from '../../domain/types';
import type { IFinanceStore, TransactionFilter } from '../interfaces';
import {
  createDefaultBudget,
  createDefaultCategories,
  createDefaultSettings,
} from '../seedData';
import { FinanceDatabase } from './db';

export class DexieFinanceStore implements IFinanceStore {
  private readonly db: FinanceDatabase;

  constructor(dbName?: string) {
    this.db = new FinanceDatabase(dbName);
  }

  async init(): Promise<void> {
    await this.db.open();

    const existingSettings = await this.db.settings.get('app');
    if (!existingSettings) {
      await this.db.settings.put(createDefaultSettings());
    } else if (!Array.isArray(existingSettings.gmailAccounts)) {
      // Migración sin pérdida: si había 1 cuenta guardada en el formato anterior, pasarla a la lista
      const migratedAccounts = getConnectedGmailAccounts(existingSettings);
      const migratedSettings = applyGmailAccountsToSettings(
        existingSettings,
        migratedAccounts,
        existingSettings.updatedAt,
      );
      await this.db.settings.put(migratedSettings);

      // Si existía exactamente 1 cuenta migrada, asignar su correo a gastos previos de correo sin sourceEmail
      if (migratedAccounts.length === 1) {
        const legacyEmail = migratedAccounts[0].email;
        const legacyTxs = await this.db.transactions.where('source').equals('correo').toArray();
        const toUpdate = legacyTxs
          .filter((tx) => !tx.sourceEmail)
          .map((tx) => ({ ...tx, sourceEmail: legacyEmail }));
        if (toUpdate.length > 0) {
          await this.db.transactions.bulkPut(toUpdate);
        }
      }
    }

    const catCount = await this.db.categories.count();
    if (catCount === 0) {
      await this.db.categories.bulkPut(createDefaultCategories());
    }

    const budget = await this.db.budgets.get('default');
    if (!budget) {
      await this.db.budgets.put(createDefaultBudget());
    }

    const catalogCount = await this.db.bankCatalog.count();
    if (catalogCount === 0 && Array.isArray(bankCatalogSeed) && bankCatalogSeed.length > 0) {
      await this.db.bankCatalog.bulkPut(bankCatalogSeed as BankCatalogEntry[]);
    } else if (Array.isArray(bankCatalogSeed) && bankCatalogSeed.length > 0) {
      // Sincroniza nombres oficiales del catálogo integrado sin perder la selección ni remitentes del usuario
      for (const seed of bankCatalogSeed as BankCatalogEntry[]) {
        const existing = await this.db.bankCatalog.get(seed.id);
        if (existing && !existing.isCustom && existing.name !== seed.name) {
          await this.db.bankCatalog.put({ ...existing, name: seed.name });
        }
      }
    }
  }

  async close(): Promise<void> {
    this.db.close();
  }

  // --- Movimientos ---

  async listTransactions(filter?: TransactionFilter): Promise<Transaction[]> {
    const all = await this.db.transactions.orderBy('occurredAt').reverse().toArray();
    if (!filter) {
      return all;
    }

    const searchNorm = filter.search ? normalizeMerchant(filter.search) : '';

    return all.filter((tx) => {
      if (filter.status && filter.status !== 'ALL' && tx.status !== filter.status) {
        return false;
      }
      if (filter.type && filter.type !== 'ALL' && tx.type !== filter.type) {
        return false;
      }
      if (filter.categoryId && filter.categoryId !== 'ALL') {
        if (filter.categoryId === 'NONE') {
          if (tx.categoryId !== null) return false;
        } else if (tx.categoryId !== filter.categoryId) {
          return false;
        }
      }
      if (filter.accountId && filter.accountId !== 'ALL') {
        if (filter.accountId === 'NONE') {
          if (tx.accountId !== null) return false;
        } else if (tx.accountId !== filter.accountId) {
          return false;
        }
      }
      const txDate = tx.occurredAt.slice(0, 10);
      if (filter.dateFrom && txDate < filter.dateFrom) {
        return false;
      }
      if (filter.dateTo && txDate > filter.dateTo) {
        return false;
      }
      if (searchNorm) {
        const hay = normalizeMerchant(`${tx.merchant} ${tx.note}`);
        if (!hay.includes(searchNorm)) {
          return false;
        }
      }
      return true;
    });
  }

  async getTransaction(id: string): Promise<Transaction | null> {
    return (await this.db.transactions.get(id)) ?? null;
  }

  async saveTransaction(tx: Transaction): Promise<Transaction> {
    assertCents(tx.amountCents, 'monto del movimiento');
    const isCardlessEmailWithdrawal =
      tx.source === 'correo' && tx.type === 'retiro' && tx.accountId === null;
    const normalizedStatus: Transaction['status'] =
      !tx.categoryId || (!tx.accountId && !isCardlessEmailWithdrawal) ? 'por_revisar' : tx.status;
    const record: Transaction = {
      ...tx,
      status: normalizedStatus,
    };
    await this.db.transactions.put(record);
    return record;
  }

  async deleteTransaction(id: string): Promise<void> {
    await this.db.transactions.delete(id);
  }

  // --- Cuentas ---

  async listAccounts(): Promise<Account[]> {
    return this.db.accounts.toArray();
  }

  async getAccount(id: string): Promise<Account | null> {
    return (await this.db.accounts.get(id)) ?? null;
  }

  async saveAccount(account: Account): Promise<Account> {
    const cleanLast4 = account.last4 ? account.last4.replace(/\D/g, '').slice(-4) || null : null;
    const normalized: Account = {
      ...account,
      last4: cleanLast4,
      includeInMyExpenses: account.holder === 'propia' ? true : account.includeInMyExpenses,
    };
    await this.db.accounts.put(normalized);
    return normalized;
  }

  async deleteAccount(id: string): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.accounts, this.db.transactions, this.db.merchantRules],
      async () => {
        await this.db.accounts.delete(id);
        await this.db.transactions
          .where('accountId')
          .equals(id)
          .modify({ accountId: null, status: 'por_revisar' });
        await this.db.merchantRules
          .filter((r) => r.accountId === id)
          .modify({ accountId: null });
      },
    );
  }

  // --- Categorías ---

  async listCategories(): Promise<Category[]> {
    return this.db.categories.orderBy('sortOrder').toArray();
  }

  async saveCategory(category: Category): Promise<Category> {
    await this.db.categories.put(category);
    return category;
  }

  async deleteCategory(id: string): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.categories, this.db.transactions, this.db.merchantRules, this.db.budgets],
      async () => {
        await this.db.categories.delete(id);
        await this.db.transactions
          .where('categoryId')
          .equals(id)
          .modify({ categoryId: null, status: 'por_revisar' });
        await this.db.merchantRules.where('categoryId').equals(id).delete();
        const budget = await this.db.budgets.get('default');
        if (budget && id in budget.categoryLimits) {
          const nextLimits = { ...budget.categoryLimits };
          delete nextLimits[id];
          await this.db.budgets.put({ ...budget, categoryLimits: nextLimits });
        }
      },
    );
  }

  // --- Reglas de comercio ---

  async listMerchantRules(): Promise<MerchantRule[]> {
    return this.db.merchantRules.toArray();
  }

  async saveMerchantRule(rule: MerchantRule): Promise<MerchantRule> {
    const normalized = normalizeMerchant(rule.merchantDisplay || rule.merchantNormalized);
    if (!normalized) {
      throw new Error('El comercio de la regla no puede estar vacío.');
    }
    const existing = await this.db.merchantRules
      .where('merchantNormalized')
      .equals(normalized)
      .first();

    const record: MerchantRule = {
      ...rule,
      id: existing ? existing.id : rule.id,
      merchantNormalized: normalized,
    };
    await this.db.merchantRules.put(record);
    return record;
  }

  async deleteMerchantRule(id: string): Promise<void> {
    await this.db.merchantRules.delete(id);
  }

  // --- Presupuesto ---

  async getBudget(id = 'default'): Promise<BiweeklyBudget> {
    const found = await this.db.budgets.get(id);
    if (found) return found;
    const def = createDefaultBudget();
    await this.db.budgets.put(def);
    return def;
  }

  async saveBudget(budget: BiweeklyBudget): Promise<BiweeklyBudget> {
    assertCents(budget.expectedIncomeCents, 'ingreso esperado');
    assertCents(budget.totalBudgetCents, 'presupuesto total');
    assertCents(budget.discretionaryBudgetCents, 'presupuesto discrecional');
    for (const [catId, val] of Object.entries(budget.categoryLimits)) {
      assertCents(val, `límite de categoría ${catId}`);
    }
    await this.db.budgets.put(budget);
    return budget;
  }

  // --- Metas de ahorro ---

  async listSavingsGoals(): Promise<SavingsGoal[]> {
    return this.db.savingsGoals.orderBy('createdAt').toArray();
  }

  async saveSavingsGoal(goal: SavingsGoal): Promise<SavingsGoal> {
    assertCents(goal.targetCents, 'monto objetivo de meta');
    await this.db.savingsGoals.put(goal);
    return goal;
  }

  async deleteSavingsGoal(id: string): Promise<void> {
    await this.db.transaction(
      'rw',
      [this.db.savingsGoals, this.db.savingsContributions],
      async () => {
        await this.db.savingsGoals.delete(id);
        await this.db.savingsContributions.where('goalId').equals(id).delete();
      },
    );
  }

  async listSavingsContributions(goalId?: string): Promise<SavingsContribution[]> {
    if (goalId) {
      return this.db.savingsContributions
        .where('goalId')
        .equals(goalId)
        .reverse()
        .sortBy('occurredAt');
    }
    return this.db.savingsContributions.orderBy('occurredAt').reverse().toArray();
  }

  async addSavingsContribution(
    contribution: SavingsContribution,
  ): Promise<SavingsContribution> {
    assertCents(contribution.amountCents, 'aporte de ahorro');
    await this.db.savingsContributions.put(contribution);
    return contribution;
  }

  async deleteSavingsContribution(id: string): Promise<void> {
    await this.db.savingsContributions.delete(id);
  }

  // --- Configuración ---

  async getSettings(): Promise<AppSettings> {
    const found = await this.db.settings.get('app');
    if (found) {
      if (!Array.isArray(found.gmailAccounts)) {
        const migrated = applyGmailAccountsToSettings(
          found,
          getConnectedGmailAccounts(found),
          found.updatedAt,
        );
        await this.db.settings.put(migrated);
        return migrated;
      }
      return found;
    }
    const def = createDefaultSettings();
    await this.db.settings.put(def);
    return def;
  }

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    await this.db.settings.put({ ...settings, id: 'app' });
    return { ...settings, id: 'app' };
  }

  // --- Correos de notificaciones bancarias (máx. 3) y remitentes permitidos ---

  async listEmailAccounts(): Promise<EmailAccount[]> {
    return this.db.emailAccounts.orderBy('createdAt').toArray();
  }

  async saveEmailAccount(account: EmailAccount): Promise<EmailAccount> {
    const all = await this.db.emailAccounts.toArray();
    const others = all.filter((item) => item.id !== account.id);
    const check = validateNewEmailAddress(account.address, others);
    if (!check.ok) {
      if (check.code === 'limit_reached') {
        throw new Error(
          `Solo se permiten hasta ${APP_CONFIG.MAX_EMAIL_ACCOUNTS} correos de notificaciones.`,
        );
      }
      if (check.code === 'duplicate') {
        throw new Error('Esa dirección de correo ya está agregada.');
      }
      throw new Error('Ingresa una dirección de correo con formato válido.');
    }

    const record: EmailAccount = {
      ...account,
      address: check.address,
      addressNormalized: check.normalized,
    };
    await this.db.emailAccounts.put(record);
    return record;
  }

  async deleteEmailAccount(id: string): Promise<void> {
    await this.db.emailAccounts.delete(id);
  }

  async listAllowedBankSenders(): Promise<AllowedBankSender[]> {
    return this.db.allowedBankSenders.toArray();
  }

  async saveAllowedBankSender(sender: AllowedBankSender): Promise<AllowedBankSender> {
    await this.db.allowedBankSenders.put(sender);
    return sender;
  }

  async deleteAllowedBankSender(id: string): Promise<void> {
    await this.db.allowedBankSenders.delete(id);
  }

  // --- Catálogo local de bancos ---

  async listBankCatalog(): Promise<BankCatalogEntry[]> {
    return this.db.bankCatalog.orderBy('name').toArray();
  }

  async saveBankCatalogEntry(entry: BankCatalogEntry): Promise<BankCatalogEntry> {
    const cleanSenders = [
      ...new Set(entry.senders.map((s) => s.trim().toLowerCase()).filter(Boolean)),
    ];
    const record: BankCatalogEntry = {
      ...entry,
      name: entry.name.trim(),
      senders: cleanSenders,
    };
    await this.db.bankCatalog.put(record);
    return record;
  }

  async deleteBankCatalogEntry(id: string): Promise<void> {
    await this.db.bankCatalog.delete(id);
  }

  // --- Correos no legibles (sin cuerpo ni asunto) ---

  async listUnreadableEmails(): Promise<UnreadableEmailRecord[]> {
    return this.db.unreadableEmails.orderBy('receivedAt').reverse().toArray();
  }

  async saveUnreadableEmail(record: UnreadableEmailRecord): Promise<UnreadableEmailRecord> {
    const existing = await this.db.unreadableEmails
      .where('gmailMessageId')
      .equals(record.gmailMessageId)
      .first();
    const toSave: UnreadableEmailRecord = existing ? { ...record, id: existing.id } : record;
    await this.db.unreadableEmails.put(toSave);
    return toSave;
  }

  async deleteUnreadableEmail(id: string): Promise<void> {
    await this.db.unreadableEmails.delete(id);
  }

  async clearUnreadableEmails(): Promise<void> {
    await this.db.unreadableEmails.clear();
  }

  // --- Deduplicación y limpieza de gastos detectados por correo ---

  async findTransactionBySourceRef(
    sourceRef: string,
    sourceEmail?: string,
  ): Promise<Transaction | null> {
    const matches = await this.db.transactions.where('sourceRef').equals(sourceRef).toArray();
    if (matches.length === 0) return null;
    if (!sourceEmail) return matches[0];
    const norm = normalizeGmailEmail(sourceEmail);
    const exact = matches.find(
      (tx) => !tx.sourceEmail || normalizeGmailEmail(tx.sourceEmail) === norm,
    );
    return exact ?? null;
  }

  async deleteDetectedEmailTransactions(sourceEmail?: string): Promise<number> {
    let deleted = 0;
    await this.db.transaction('rw', [this.db.transactions, this.db.unreadableEmails], async () => {
      if (!sourceEmail) {
        deleted = await this.db.transactions.where('source').equals('correo').delete();
        await this.db.unreadableEmails.clear();
        return;
      }

      const norm = normalizeGmailEmail(sourceEmail);
      const emailTxs = await this.db.transactions.where('source').equals('correo').toArray();
      const idsToDelete = emailTxs
        .filter((tx) => tx.sourceEmail && normalizeGmailEmail(tx.sourceEmail) === norm)
        .map((tx) => tx.id);
      if (idsToDelete.length > 0) {
        await this.db.transactions.bulkDelete(idsToDelete);
        deleted = idsToDelete.length;
      }

      const unreadAll = await this.db.unreadableEmails.toArray();
      const unreadToDelete = unreadAll
        .filter((u) => u.accountEmail && normalizeGmailEmail(u.accountEmail) === norm)
        .map((u) => u.id);
      if (unreadToDelete.length > 0) {
        await this.db.unreadableEmails.bulkDelete(unreadToDelete);
      }
    });
    return deleted;
  }

  // --- Reglas locales de correos ignorados ("No es un cargo" / "Spam") ---

  async listIgnoreRules(bankId?: string): Promise<IgnoreRule[]> {
    if (bankId) {
      return this.db.ignoreRules.where('bankId').equals(bankId).reverse().sortBy('createdAt');
    }
    return this.db.ignoreRules.orderBy('createdAt').reverse().toArray();
  }

  async saveIgnoreRule(rule: IgnoreRule): Promise<IgnoreRule> {
    await this.db.ignoreRules.put(rule);
    return rule;
  }

  async deleteIgnoreRule(id: string): Promise<void> {
    await this.db.ignoreRules.delete(id);
  }

  // --- Cola local de comentarios pendientes (sin internet) ---

  async listPendingFeedback(): Promise<PendingFeedbackRecord[]> {
    return this.db.pendingFeedback.orderBy('createdAt').toArray();
  }

  async savePendingFeedback(record: PendingFeedbackRecord): Promise<PendingFeedbackRecord> {
    await this.db.pendingFeedback.put(record);
    return record;
  }

  async deletePendingFeedback(id: string): Promise<void> {
    await this.db.pendingFeedback.delete(id);
  }

  // --- Respaldo y borrado total ---

  async exportAllData(): Promise<BackupData> {
    const [
      transactions,
      accounts,
      categories,
      merchantRules,
      budgets,
      savingsGoals,
      savingsContributions,
      settings,
      emailAccounts,
      allowedBankSenders,
      bankCatalog,
      unreadableEmails,
      ignoreRules,
    ] = await Promise.all([
      this.db.transactions.toArray(),
      this.db.accounts.toArray(),
      this.db.categories.toArray(),
      this.db.merchantRules.toArray(),
      this.db.budgets.toArray(),
      this.db.savingsGoals.toArray(),
      this.db.savingsContributions.toArray(),
      this.getSettings(),
      this.db.emailAccounts.toArray(),
      this.db.allowedBankSenders.toArray(),
      this.db.bankCatalog.toArray(),
      this.db.unreadableEmails.toArray(),
      this.db.ignoreRules.toArray(),
    ]);

    return {
      transactions,
      accounts,
      categories,
      merchantRules,
      budgets,
      savingsGoals,
      savingsContributions,
      settings,
      emailAccounts,
      allowedBankSenders,
      bankCatalog,
      unreadableEmails,
      ignoreRules,
    };
  }

  async importAllData(data: BackupData): Promise<void> {
    if (data.emailAccounts.length > APP_CONFIG.MAX_EMAIL_ACCOUNTS) {
      throw new Error(
        `El respaldo supera el límite de ${APP_CONFIG.MAX_EMAIL_ACCOUNTS} cuentas de correo.`,
      );
    }

    await this.db.transaction(
      'rw',
      [
        this.db.transactions,
        this.db.accounts,
        this.db.categories,
        this.db.merchantRules,
        this.db.budgets,
        this.db.savingsGoals,
        this.db.savingsContributions,
        this.db.settings,
        this.db.emailAccounts,
        this.db.allowedBankSenders,
        this.db.bankCatalog,
        this.db.unreadableEmails,
        this.db.ignoreRules,
      ],
      async () => {
        await Promise.all([
          this.db.transactions.clear(),
          this.db.accounts.clear(),
          this.db.categories.clear(),
          this.db.merchantRules.clear(),
          this.db.budgets.clear(),
          this.db.savingsGoals.clear(),
          this.db.savingsContributions.clear(),
          this.db.settings.clear(),
          this.db.emailAccounts.clear(),
          this.db.allowedBankSenders.clear(),
          this.db.bankCatalog.clear(),
          this.db.unreadableEmails.clear(),
          this.db.ignoreRules.clear(),
        ]);

        if (data.categories.length) await this.db.categories.bulkPut(data.categories);
        if (data.accounts.length) await this.db.accounts.bulkPut(data.accounts);
        if (data.merchantRules.length) await this.db.merchantRules.bulkPut(data.merchantRules);
        if (data.budgets.length) await this.db.budgets.bulkPut(data.budgets);
        if (data.savingsGoals.length) await this.db.savingsGoals.bulkPut(data.savingsGoals);
        if (data.savingsContributions.length) {
          await this.db.savingsContributions.bulkPut(data.savingsContributions);
        }
        if (data.transactions.length) await this.db.transactions.bulkPut(data.transactions);
        if (data.emailAccounts.length) await this.db.emailAccounts.bulkPut(data.emailAccounts);
        if (data.allowedBankSenders.length) {
          await this.db.allowedBankSenders.bulkPut(data.allowedBankSenders);
        }
        if (data.bankCatalog?.length) {
          await this.db.bankCatalog.bulkPut(data.bankCatalog);
        }
        if (data.unreadableEmails?.length) {
          await this.db.unreadableEmails.bulkPut(data.unreadableEmails);
        }
        if (data.ignoreRules?.length) {
          await this.db.ignoreRules.bulkPut(data.ignoreRules);
        }
        await this.db.settings.put({ ...data.settings, id: 'app' });
      },
    );
  }

  async wipeAllData(reseedDefaults = true): Promise<void> {
    await this.db.transaction(
      'rw',
      [
        this.db.transactions,
        this.db.accounts,
        this.db.categories,
        this.db.merchantRules,
        this.db.budgets,
        this.db.savingsGoals,
        this.db.savingsContributions,
        this.db.settings,
        this.db.emailAccounts,
        this.db.allowedBankSenders,
        this.db.bankCatalog,
        this.db.unreadableEmails,
        this.db.pendingFeedback,
        this.db.ignoreRules,
      ],
      async () => {
        await Promise.all([
          this.db.transactions.clear(),
          this.db.accounts.clear(),
          this.db.categories.clear(),
          this.db.merchantRules.clear(),
          this.db.budgets.clear(),
          this.db.savingsGoals.clear(),
          this.db.savingsContributions.clear(),
          this.db.settings.clear(),
          this.db.emailAccounts.clear(),
          this.db.allowedBankSenders.clear(),
          this.db.bankCatalog.clear(),
          this.db.unreadableEmails.clear(),
          this.db.pendingFeedback.clear(),
          this.db.ignoreRules.clear(),
        ]);
      },
    );

    if (reseedDefaults) {
      await this.init();
    }
  }
}
