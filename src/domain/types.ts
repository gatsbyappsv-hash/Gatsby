export type CurrencyCode = 'USD';

export type TransactionType =
  | 'compra'
  | 'retiro'
  | 'transferencia_enviada'
  | 'transferencia_recibida'
  | 'deposito'
  | 'pago_servicio'
  | 'ingreso';

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  compra: 'Compra',
  retiro: 'Retiro',
  transferencia_enviada: 'Transferencia enviada',
  transferencia_recibida: 'Transferencia recibida',
  deposito: 'Depósito',
  pago_servicio: 'Pago de servicio',
  ingreso: 'Ingreso',
};

export const ALL_TRANSACTION_TYPES: readonly TransactionType[] = [
  'compra',
  'retiro',
  'transferencia_enviada',
  'transferencia_recibida',
  'deposito',
  'pago_servicio',
  'ingreso',
];

export type TransactionStatus = 'confirmado' | 'por_revisar';
export type TransactionSource = 'manual' | 'correo';

export type AccountBank = 'BAC' | 'Cuscatlán' | 'Efectivo' | 'Otro';
export const ALL_ACCOUNT_BANKS: readonly AccountBank[] = [
  'BAC',
  'Cuscatlán',
  'Efectivo',
  'Otro',
];

export type AccountType =
  | 'credito'
  | 'debito'
  | 'por_confirmar'
  | 'ahorro'
  | 'corriente'
  | 'efectivo';
export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  credito: 'Crédito',
  debito: 'Débito',
  por_confirmar: 'Por confirmar',
  ahorro: 'Ahorro',
  corriente: 'Corriente',
  efectivo: 'Efectivo',
};

export type CardNetwork = 'visa' | 'mastercard' | 'amex';
export const CARD_NETWORK_LABELS: Record<CardNetwork, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
};

export type CardStyleId =
  | 'negro'
  | 'azul'
  | 'rojo'
  | 'verde'
  | 'morado'
  | 'dorado';

export type AccountHolder = 'propia' | 'adicional';
export const ACCOUNT_HOLDER_LABELS: Record<AccountHolder, string> = {
  propia: 'Propia',
  adicional: 'Adicional',
};

export interface Transaction {
  id: string;
  amountCents: number;
  currency: CurrencyCode;
  merchant: string;
  occurredAt: string; // ISO string in America/El_Salvador (-06:00)
  categoryId: string | null;
  accountId: string | null;
  type: TransactionType;
  note: string;
  status: TransactionStatus;
  source: TransactionSource;
  sourceRef: string | null; // Solo hash opaco, nunca contenido de correo
  /** Correo de la cuenta de Gmail desde la cual se detectó este movimiento (solo source='correo'). */
  sourceEmail?: string | null;
  /** Metadatos mínimos detectados del aviso bancario (solo banco, últimos 4, red y rol, nunca cuerpo, asunto ni nombres de personas). */
  detectedBank?: string | null;
  detectedLast4?: string | null;
  detectedCardBrand?: string | null;
  detectedCardHolder?: AccountHolder | null;
  dedupeKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface Account {
  id: string;
  name: string;
  nickname?: string | null;
  bank: AccountBank;
  bankNameCustom?: string | null;
  cardBrand?: string | null;
  /** Red de tarjeta (opcional; por defecto se infiere de cardBrand o 'otra'). */
  cardNetwork?: CardNetwork | null;
  /** Estilo/color pixel art de la tarjeta (opcional; por defecto 'azul'). */
  cardStyle?: CardStyleId | null;
  type: AccountType;
  last4: string | null;
  holder: AccountHolder;
  includeInMyExpenses: boolean;
  /** Saldo de pago de contado del estado de cuenta más reciente (saldo oficial para deuda de tarjetas de crédito). */
  lastStatementBalanceCents?: number | null;
  /** Pago mínimo del estado de cuenta más reciente. */
  lastStatementMinimumPaymentCents?: number | null;
  /** Fecha de corte más reciente (YYYY-MM-DD). */
  lastStatementDate?: string | null;
  /** Última fecha de pago / fecha de vencimiento más reciente (YYYY-MM-DD). */
  lastPaymentDueDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  isDiscretionary: boolean;
  isSystem: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantRule {
  id: string;
  merchantNormalized: string;
  merchantDisplay: string;
  categoryId: string;
  accountId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BiweeklyBudget {
  id: string; // 'default' o clave de periodo 'YYYY-MM-DD_YYYY-MM-DD'
  isConfigured?: boolean; // true una vez que el usuario guarda su primer presupuesto quincenal
  expectedIncomeCents: number;
  totalBudgetCents: number;
  discretionaryBudgetCents: number;
  categoryLimits: Record<string, number>;
  updatedAt: string;
}

export interface SavingsGoal {
  id: string;
  name: string;
  targetCents: number;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsContribution {
  id: string;
  goalId: string;
  amountCents: number;
  occurredAt: string;
  note: string;
  createdAt: string;
}

export type ConnectedGmailStatus = 'connected' | 'needs_reconnect';

export interface ConnectedGmailAccount {
  email: string;
  status: ConnectedGmailStatus;
  connectedAt: string;
  /** Última sincronización exitosa (ISO); permite sincronización incremental en "Actualizar". */
  lastSyncedAt?: string | null;
  updatedAt: string;
}

export type MailParseDiscardReason =
  | 'remitente'
  | 'sin_monto'
  | 'sin_comercio'
  | 'sin_fecha'
  | 'sin_ultimos4'
  | 'estado_no_aprobado'
  | 'baja_confianza';

export type IgnoreRuleKind = 'not_charge' | 'spam';
export type IgnoreRuleType = 'promo' | 'login' | 'security' | 'other';

export interface IgnoreRuleMatcher {
  subjectPattern: string;
  keywords: string[];
  senderDomain: string;
}

/**
 * Regla local por banco para ocultar correos que no son cargos o son spam.
 * Nunca se modifica ni borra nada en Gmail (solo lectura).
 */
export interface IgnoreRule {
  id: string;
  bankId: string;
  kind: IgnoreRuleKind;
  type: IgnoreRuleType;
  matcher: IgnoreRuleMatcher;
  /** IDs opacos de correos marcados explícitamente con esta regla (solo referencia local). */
  explicitMessageIds?: string[];
  createdAt: string;
  matchedCount: number;
}

export interface MailSyncIgnoredCounts {
  promo: number;
  login: number;
  security: number;
  spam: number;
  other: number;
}

export interface MailSyncBankDiagnostic {
  /** Índice 1-based de la cuenta de Gmail (1, 2 o 3). Nunca guarda el correo. */
  accountIndex: number;
  bankId: string;
  bankName: string;
  found: number;
  parsed: number;
  discarded: number;
  reasons: Partial<Record<MailParseDiscardReason, number>>;
  ignored?: MailSyncIgnoredCounts;
}

export interface MailSyncDiagnosticReport {
  updatedAt: string;
  entries: MailSyncBankDiagnostic[];
}

export interface BankTemplateFieldRule {
  mode: 'context' | 'table_column';
  /** Para modo context: texto corto antes y después del valor en la línea/bloque. */
  beforeText?: string;
  afterText?: string;
  /** Para modo table_column: encabezado de columna o índice de columna en la tabla. */
  headerLabel?: string;
  colIndex?: number;
}

export interface BankLearnedTemplate {
  version: 1;
  amount?: BankTemplateFieldRule;
  merchant?: BankTemplateFieldRule;
  date?: BankTemplateFieldRule;
  last4?: BankTemplateFieldRule;
  updatedAt: string;
}

export type LanguagePreference = 'auto' | 'es' | 'en';
export type PeriodMode = 'biweekly' | 'monthly';

export interface AppSettings {
  id: 'app';
  currency: CurrencyCode;
  dateFormat: 'DD/MM/AAAA';
  timezone: 'America/El_Salvador';
  language?: LanguagePreference;
  periodMode?: PeriodMode;
  paydayStart1: number;
  paydayStart2: number;
  monthlyStartDay?: number;
  soundsEnabled: boolean;
  pinEnabled: boolean;
  pinHash: string | null;
  pinSalt: string | null;
  pinFailedAttempts?: number;
  pinLockoutUntilMs?: number | null;
  biometricEnabled: boolean;
  hideInRecents: boolean;
  backupReminderEnabled: boolean;
  lastBackupAt: string | null;
  /** Estado de la guía de bienvenida (v1.3.0). Sin valor en usuarios existentes para migración sin fricción. */
  onboardingCompleted?: boolean;
  onboardingStep?: number;
  onboardingOptionalPromptDismissed?: boolean;
  /** Lista de hasta 3 cuentas de Gmail conectadas, cada una con su estado propio. */
  gmailAccounts?: ConnectedGmailAccount[];
  /** Campos heredados mantenidos por compatibilidad con respaldos anteriores. */
  gmailConnected?: boolean;
  gmailConnectedEmail?: string | null;
  /** Mascota seleccionada (por defecto 'michito', el gato original). */
  petId?: string;
  /** Último diagnóstico agregado de lectura de correos (solo conteos, sin contenido). */
  lastMailDiagnostics?: MailSyncDiagnosticReport | null;
  updatedAt: string;
}

// --- Correos de notificaciones (máximo 3, Fase 1 solo guarda/elimina) y remitentes (Fases 2 y 3) ---

export interface EmailAccount {
  id: string;
  address: string;
  addressNormalized: string;
  createdAt: string;
  // Campos opcionales reservados para Fases 2 y 3
  label?: string;
  provider?: string;
  enabled?: boolean;
  lastSyncCursor?: string | null;
  updatedAt?: string;
}

export interface AllowedBankSender {
  id: string;
  bank: AccountBank;
  senderPattern: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BankCatalogEntry {
  id: string;
  name: string;
  senders: string[];
  enabled: boolean;
  isCustom?: boolean;
  /** Plantilla local aprendida con el modo "Enséñame" (guardada solo en el dispositivo). */
  learnedTemplate?: BankLearnedTemplate | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Registro mínimo de correos que no pudieron leerse.
 * Nunca guarda cuerpo, asunto ni adjuntos.
 */
export interface UnreadableEmailRecord {
  id: string;
  gmailMessageId: string;
  accountEmail?: string | null;
  bankId: string;
  bankName: string;
  receivedAt: string;
  reason: string;
  createdAt: string;
}

export type FeedbackType = 'error' | 'idea' | 'falta_banco' | 'otro';

export interface PendingFeedbackRecord {
  id: string;
  type: FeedbackType;
  message: string;
  rating: number | null;
  redactedSample: string | null;
  appVersion: string;
  androidVersion: string;
  deviceModel: string;
  language: string;
  createdAt: string;
}

export interface BackupData {
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  merchantRules: MerchantRule[];
  budgets: BiweeklyBudget[];
  savingsGoals: SavingsGoal[];
  savingsContributions: SavingsContribution[];
  settings: AppSettings;
  emailAccounts: EmailAccount[];
  allowedBankSenders: AllowedBankSender[];
  bankCatalog?: BankCatalogEntry[];
  unreadableEmails?: UnreadableEmailRecord[];
  ignoreRules?: IgnoreRule[];
}

export interface BackupPayload {
  schemaVersion: number;
  appName: string;
  exportedAt: string;
  data: BackupData;
}
