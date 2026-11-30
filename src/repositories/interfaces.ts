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
} from '../domain/types';

export interface TransactionFilter {
  search?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
  categoryId?: string | 'ALL' | 'NONE';
  accountId?: string | 'ALL' | 'NONE';
  type?: Transaction['type'] | 'ALL';
  status?: Transaction['status'] | 'ALL';
}

export interface IFinanceStore {
  init(): Promise<void>;

  // Movimientos
  listTransactions(filter?: TransactionFilter): Promise<Transaction[]>;
  getTransaction(id: string): Promise<Transaction | null>;
  saveTransaction(tx: Transaction): Promise<Transaction>;
  deleteTransaction(id: string): Promise<void>;

  // Cuentas y tarjetas
  listAccounts(): Promise<Account[]>;
  getAccount(id: string): Promise<Account | null>;
  saveAccount(account: Account): Promise<Account>;
  deleteAccount(id: string): Promise<void>;

  // Categorías
  listCategories(): Promise<Category[]>;
  saveCategory(category: Category): Promise<Category>;
  deleteCategory(id: string): Promise<void>;

  // Reglas de comercio
  listMerchantRules(): Promise<MerchantRule[]>;
  saveMerchantRule(rule: MerchantRule): Promise<MerchantRule>;
  deleteMerchantRule(id: string): Promise<void>;

  // Presupuesto quincenal
  getBudget(id?: string): Promise<BiweeklyBudget>;
  saveBudget(budget: BiweeklyBudget): Promise<BiweeklyBudget>;

  // Metas de ahorro
  listSavingsGoals(): Promise<SavingsGoal[]>;
  saveSavingsGoal(goal: SavingsGoal): Promise<SavingsGoal>;
  deleteSavingsGoal(id: string): Promise<void>;
  listSavingsContributions(goalId?: string): Promise<SavingsContribution[]>;
  addSavingsContribution(contribution: SavingsContribution): Promise<SavingsContribution>;
  deleteSavingsContribution(id: string): Promise<void>;

  // Configuración
  getSettings(): Promise<AppSettings>;
  saveSettings(settings: AppSettings): Promise<AppSettings>;

  // Tablas preparadas para Fases 2 y 3 (sin UI de correo en Fase 1)
  listEmailAccounts(): Promise<EmailAccount[]>;
  saveEmailAccount(account: EmailAccount): Promise<EmailAccount>;
  deleteEmailAccount(id: string): Promise<void>;
  listAllowedBankSenders(): Promise<AllowedBankSender[]>;
  saveAllowedBankSender(sender: AllowedBankSender): Promise<AllowedBankSender>;
  deleteAllowedBankSender(id: string): Promise<void>;

  // Catálogo local de bancos y remitentes
  listBankCatalog(): Promise<BankCatalogEntry[]>;
  saveBankCatalogEntry(entry: BankCatalogEntry): Promise<BankCatalogEntry>;
  deleteBankCatalogEntry(id: string): Promise<void>;

  // Correos no legibles (solo metadatos mínimos, nunca cuerpo ni asunto)
  listUnreadableEmails(): Promise<UnreadableEmailRecord[]>;
  saveUnreadableEmail(record: UnreadableEmailRecord): Promise<UnreadableEmailRecord>;
  deleteUnreadableEmail(id: string): Promise<void>;
  clearUnreadableEmails(): Promise<void>;

  // Deduplicación y borrado de gastos detectados por correo (por cuenta o total)
  findTransactionBySourceRef(sourceRef: string, sourceEmail?: string): Promise<Transaction | null>;
  deleteDetectedEmailTransactions(sourceEmail?: string): Promise<number>;

  // Reglas locales de correos ignorados ("No es un cargo" / "Spam")
  listIgnoreRules(bankId?: string): Promise<IgnoreRule[]>;
  saveIgnoreRule(rule: IgnoreRule): Promise<IgnoreRule>;
  deleteIgnoreRule(id: string): Promise<void>;

  // Cola local de comentarios pendientes (cuando no hay internet)
  listPendingFeedback(): Promise<PendingFeedbackRecord[]>;
  savePendingFeedback(record: PendingFeedbackRecord): Promise<PendingFeedbackRecord>;
  deletePendingFeedback(id: string): Promise<void>;

  // Respaldo y borrado total
  exportAllData(): Promise<BackupData>;
  importAllData(data: BackupData): Promise<void>;
  wipeAllData(reseedDefaults?: boolean): Promise<void>;
}
