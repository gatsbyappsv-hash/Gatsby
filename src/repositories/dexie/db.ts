import Dexie, { type Table } from 'dexie';
import type {
  Account,
  AllowedBankSender,
  AppSettings,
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

export class FinanceDatabase extends Dexie {
  transactions!: Table<Transaction, string>;
  accounts!: Table<Account, string>;
  categories!: Table<Category, string>;
  merchantRules!: Table<MerchantRule, string>;
  budgets!: Table<BiweeklyBudget, string>;
  savingsGoals!: Table<SavingsGoal, string>;
  savingsContributions!: Table<SavingsContribution, string>;
  settings!: Table<AppSettings, string>;
  emailAccounts!: Table<EmailAccount, string>;
  allowedBankSenders!: Table<AllowedBankSender, string>;
  bankCatalog!: Table<BankCatalogEntry, string>;
  unreadableEmails!: Table<UnreadableEmailRecord, string>;
  pendingFeedback!: Table<PendingFeedbackRecord, string>;
  ignoreRules!: Table<IgnoreRule, string>;

  constructor(dbName = 'budgie_finanzas_db') {
    super(dbName);

    this.version(1).stores({
      transactions:
        'id, occurredAt, categoryId, accountId, type, status, source, dedupeKey, createdAt',
      accounts: 'id, bank, type, holder',
      categories: 'id, sortOrder, isDiscretionary',
      merchantRules: 'id, &merchantNormalized, categoryId',
      budgets: 'id',
      savingsGoals: 'id, createdAt',
      savingsContributions: 'id, goalId, occurredAt',
      settings: 'id',
      emailAccounts: 'id, provider, enabled',
      allowedBankSenders: 'id, bank, enabled',
    });

    this.version(2).stores({
      emailAccounts: 'id, &addressNormalized, createdAt',
    });

    this.version(3).stores({
      transactions:
        'id, occurredAt, categoryId, accountId, type, status, source, sourceRef, dedupeKey, createdAt',
      bankCatalog: 'id, name, enabled',
      unreadableEmails: 'id, &gmailMessageId, bankId, receivedAt',
      pendingFeedback: 'id, createdAt',
    });

    this.version(4).stores({
      transactions:
        'id, occurredAt, categoryId, accountId, type, status, source, sourceRef, sourceEmail, dedupeKey, createdAt',
      unreadableEmails: 'id, &gmailMessageId, accountEmail, bankId, receivedAt',
    });

    this.version(5).stores({
      ignoreRules: 'id, bankId, kind, type, createdAt',
    });
  }
}
