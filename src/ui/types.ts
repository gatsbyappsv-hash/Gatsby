import type {
  Account,
  AppSettings,
  BankCatalogEntry,
  BiweeklyBudget,
  Category,
  EmailAccount,
  IgnoreRule,
  MerchantRule,
  SavingsContribution,
  SavingsGoal,
  Transaction,
  UnreadableEmailRecord,
} from '../domain/types';
import type { IFinanceStore } from '../repositories/interfaces';

export type WindowId =
  | 'resumen'
  | 'movimientos'
  | 'nuevo_movimiento'
  | 'cuentas'
  | 'presupuesto'
  | 'metas'
  | 'reportes'
  | 'dashboard'
  | 'revisar'
  | 'bancos'
  | 'comentarios'
  | 'descubrir_remitentes'
  | 'config'
  | 'menu';

export const SCREEN_TITLES: Record<WindowId, string> = {
  resumen: 'Resumen',
  movimientos: 'Movimientos',
  nuevo_movimiento: 'Registrar gasto',
  cuentas: 'Tarjetas y cuentas',
  presupuesto: 'Presupuesto',
  metas: 'Metas',
  reportes: 'Reportes',
  dashboard: 'Dashboard',
  revisar: 'Por revisar',
  bancos: 'Tus bancos',
  comentarios: 'Comentarios',
  descubrir_remitentes: '',
  config: 'Configuración',
  menu: 'Más',
};

export interface AppSnapshot {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  merchantRules: MerchantRule[];
  budget: BiweeklyBudget;
  savingsGoals: SavingsGoal[];
  savingsContributions: SavingsContribution[];
  emailAccounts: EmailAccount[];
  bankCatalog: BankCatalogEntry[];
  unreadableEmails: UnreadableEmailRecord[];
  ignoreRules: IgnoreRule[];
  pendingFeedbackCount: number;
  settings: AppSettings;
}

export interface AppController {
  readonly store: IFinanceStore;
  getSnapshot(): AppSnapshot;
  reloadAndRender(): Promise<void>;
  openWindow(id: WindowId): void;
  closeWindow(id: WindowId): void;
  openTransactionForm(txId?: string | null): void;
  getEditingTransactionId(): string | null;
  clearEditingTransaction(): void;
  openOnboardingGuide(options?: { initialStep?: number; isReplay?: boolean }): void;
}
