import {
  BANK_DISCOVERY_QUERY,
  buildBankGmailQuery,
  extractEmailAddressFromHeader,
  matchesBankSenderOrDomain,
  parseBankNotificationEmail,
} from '../domain/bankParsers';
import {
  aggregateUnregisteredCardCandidates,
  type CardDetectionSummary,
  type DetectedCardObservation,
} from '../domain/cardDetection';
import { DEFAULT_CARD_STYLE, inferCardNetwork } from '../domain/cardPresets';
import {
  autoClassifyNonChargeEmail,
  isHighConfidenceApprovedPurchase,
  matchIgnoreRules,
} from '../domain/emailIgnoreRules';
import {
  buildSelectableTokensForTeachMode,
  extractStructuredEmailContent,
  type EmailSelectableToken,
} from '../domain/genericEmailParser';
import {
  applyGmailAccountsToSettings,
  getConnectedGmailAccounts,
  setGmailAccountLastSyncedAt,
  setGmailAccountStatus,
} from '../domain/gmailAccounts';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import {
  ALL_ACCOUNT_BANKS,
  type Account,
  type AccountBank,
  type AccountHolder,
  type AccountType,
  type BankCatalogEntry,
  type IgnoreRuleType,
  type MailParseDiscardReason,
  type MailSyncBankDiagnostic,
  type MailSyncDiagnosticReport,
  type MerchantRule,
} from '../domain/types';
import type { IFinanceStore } from '../repositories/interfaces';
import {
  getGmailAccessTokenSilent,
  logGmailAuthDiagnostic,
  logMailParseDiagnostic,
  refreshGmailAccessTokenAfter401,
  type GmailAuthErrorCode,
  type GmailAuthOutcome,
} from './gmailAuthService';

export const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export const DEFAULT_SYNC_DAYS = 30;
export const MANUAL_REFRESH_DAYS = 7;
export const CARD_DETECTION_SCAN_DAYS = 180; // 6 meses atrás (SOLO para "Detectar desde correos")
const GMAIL_LIST_PAGE_SIZE = 100;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const INCREMENTAL_OVERLAP_SEC = 300; // 5 min de margen (idempotente por ID de mensaje)

export type GmailSyncErrorCode =
  | GmailAuthErrorCode
  | 'INTERNAL_ERROR'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'HTTP_ERROR';

export interface AccountSyncError {
  accountIndex: number;
  code: GmailSyncErrorCode;
  message: string;
}

export interface DiscoveredSenderSummary {
  address: string;
  count: number;
  latestSubject: string;
}

export interface GmailSyncResult {
  ok: boolean;
  errorCode?: GmailSyncErrorCode;
  errorMessage?: string;
  skippedNoSenders?: boolean;
  skippedNoAccounts?: boolean;
  scannedCount: number;
  addedTransactions: number;
  updatedStatements: number;
  ignoredByStatusCount: number;
  unreadableCount: number;
  accountsTotal: number;
  accountsSynced: number;
  accountsFailed: number;
  accountsNeedingReconnect: string[];
  accountErrors: AccountSyncError[];
  /** Resumen corto de cuentas cuando hay múltiples cuentas (ej. "2 de 3 cuentas actualizadas"). */
  accountsSummary?: string;
  diagnostics?: MailSyncDiagnosticReport;
}

export interface GmailSyncDeps {
  /** Obtiene el token silencioso para una cuenta específica (por correo). */
  getToken?: (email?: string) => Promise<GmailAuthOutcome>;
  /** Limpia el token rechazado con HTTP 401 en caché y pide un token nuevo una vez. */
  refreshToken?: (email: string, staleToken: string) => Promise<GmailAuthOutcome>;
  /** Registra diagnóstico técnico en BudgieGmailAuth (sin tokens ni contenido de correos). */
  logDiagnostic?: (message: string, level?: 'info' | 'warn' | 'error') => void;
  /** Registra diagnóstico local de parseo en BudgieMailParse (sin correos, montos ni tarjetas). */
  logParseDiagnostic?: (message: string, level?: 'info' | 'warn' | 'error') => void;
  fetchFn?: typeof fetch;
  /** Tiempo máximo en ms por petición HTTP a Gmail API (15 s por defecto). */
  timeoutMs?: number;
  /** Rango de días hacia atrás cuando una cuenta aún no tiene sincronización previa. */
  newerThanDays?: number;
  /**
   * true cuando el usuario disparó explícitamente la acción (ej. botón Actualizar o Reintentar).
   * false en revisión silenciosa automática al abrir la app.
   */
  isUserInitiated?: boolean;
  /** Permite inyectar baseUrl en pruebas para probar URLs inválidas antes de enviar. */
  apiBaseUrl?: string;
}

/**
 * Muestra en memoria de un correo reciente de un banco para el modo "Enséñame".
 * Nunca se persiste en IndexedDB ni se envía a servidores.
 */
export interface TeachModeEmailSample {
  id: string;
  receivedAtIso: string;
  subject: string;
  senderAddress?: string;
  plainBody: string;
  htmlBody: string;
  tokens: EmailSelectableToken[];
  isApprovedPurchase?: boolean;
  autoSuggestion?: IgnoreRuleType | null;
}

export interface CardScanProgress {
  completedUnits: number;
  totalUnits: number;
  scannedMessages: number;
}

export interface GmailCardScanResult {
  ok: boolean;
  summary: CardDetectionSummary;
  scannedMessages: number;
  accountsScanned: number;
  usedGmail: boolean;
  errorMessage?: string;
}

interface GmailListResponse {
  messages?: Array<{ id: string; threadId?: string }>;
  nextPageToken?: string;
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailPayloadPart {
  mimeType?: string;
  headers?: GmailHeader[];
  body?: { data?: string; attachmentId?: string };
  parts?: GmailPayloadPart[];
}

interface GmailMessageResponse {
  id: string;
  internalDate?: string;
  payload?: GmailPayloadPart;
}

function decodeBase64UrlUtf8(encoded: string): string {
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const binary = atob(normalized + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

export function extractEmailContentInMemory(payload?: GmailPayloadPart): {
  plainBody: string;
  htmlBody: string;
} {
  if (!payload) return { plainBody: '', htmlBody: '' };
  const plainChunks: string[] = [];
  const htmlChunks: string[] = [];

  const visit = (part: GmailPayloadPart): void => {
    const mime = (part.mimeType ?? '').toLowerCase();
    if (part.body?.attachmentId || mime === 'application/pdf') {
      return;
    }
    if (part.body?.data) {
      if (mime === 'text/plain' || mime === '') {
        plainChunks.push(decodeBase64UrlUtf8(part.body.data));
      } else if (mime === 'text/html') {
        htmlChunks.push(decodeBase64UrlUtf8(part.body.data));
      }
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        visit(child);
      }
    }
  };

  visit(payload);
  return {
    plainBody: plainChunks.join('\n').trim(),
    htmlBody: htmlChunks.join('\n').trim(),
  };
}

export function extractPlainTextInMemory(payload?: GmailPayloadPart): string {
  const { plainBody, htmlBody } = extractEmailContentInMemory(payload);
  if (plainBody) return plainBody;
  if (!htmlBody) return '';
  return extractStructuredEmailContent({ htmlBody }).fullText;
}

function getHeaderValue(payload: GmailPayloadPart | undefined, name: string): string {
  const headers = payload?.headers ?? [];
  const lower = name.toLowerCase();
  const found = headers.find((h) => (h.name ?? '').toLowerCase() === lower);
  return found?.value ?? '';
}

function toElSalvadorIsoFromEpochMs(epochMsStr?: string): string {
  const ms = Number(epochMsStr);
  if (!Number.isFinite(ms) || ms <= 0) {
    return getNowIsoElSalvador();
  }
  const svDate = new Date(ms - 6 * 60 * 60 * 1000);
  const yyyy = svDate.getUTCFullYear();
  const mm = String(svDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(svDate.getUTCDate()).padStart(2, '0');
  const hh = String(svDate.getUTCHours()).padStart(2, '0');
  const min = String(svDate.getUTCMinutes()).padStart(2, '0');
  const ss = String(svDate.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}:${ss}-06:00`;
}

function normalizeAccountBank(bankName: string): { bank: AccountBank; bankNameCustom: string | null } {
  const trimmed = bankName.trim();
  const upper = trimmed.toUpperCase();
  if (upper === 'BAC' || upper.includes('BAC CREDOMATIC')) {
    return { bank: 'BAC', bankNameCustom: null };
  }
  if (upper.includes('CUSCATL')) {
    return { bank: 'Cuscatlán', bankNameCustom: null };
  }
  for (const known of ALL_ACCOUNT_BANKS) {
    if (known !== 'Otro' && known.toUpperCase() === upper) {
      return { bank: known, bankNameCustom: null };
    }
  }
  return { bank: 'Otro', bankNameCustom: trimmed || null };
}

function findMatchingCategoryFromRules(
  merchant: string,
  rules: readonly MerchantRule[],
): string | null {
  const norm = merchant.trim().toLowerCase();
  if (!norm) return null;
  for (const rule of rules) {
    if (norm.includes(rule.merchantNormalized)) {
      return rule.categoryId;
    }
  }
  return null;
}

async function findOrCreateCardAccount(
  store: IFinanceStore,
  accounts: Account[],
  params: {
    bankName: string;
    last4: string | null;
    initialType: AccountType;
    cardHolder?: AccountHolder | null;
    cardBrand?: string | null;
  },
): Promise<Account> {
  const cleanLast4 = params.last4 ? params.last4.replace(/\D/g, '').slice(-4) : null;
  const { bank, bankNameCustom } = normalizeAccountBank(params.bankName);
  const bankCompare = (bankNameCustom ?? bank).toLowerCase();

  const existingIndex = accounts.findIndex((acc) => {
    const accBankLabel = (acc.bankNameCustom?.trim() || acc.bank).toLowerCase();
    return accBankLabel === bankCompare && (acc.last4 ?? null) === cleanLast4;
  });

  if (existingIndex >= 0) {
    const existing = accounts[existingIndex];
    let changed = false;
    const updated: Account = { ...existing };

    if (params.cardHolder === 'adicional' && existing.holder !== 'adicional') {
      updated.holder = 'adicional';
      updated.includeInMyExpenses = true;
      changed = true;
    }
    if (params.cardBrand && !existing.cardBrand) {
      updated.cardBrand = params.cardBrand;
      if (!existing.cardNetwork) {
        const inferred = inferCardNetwork(params.cardBrand);
        if (inferred) {
          updated.cardNetwork = inferred;
        }
      }
      changed = true;
    }
    if (changed) {
      updated.updatedAt = getNowIsoElSalvador();
      await store.saveAccount(updated);
      accounts[existingIndex] = updated;
      return updated;
    }
    return existing;
  }

  const nowIso = getNowIsoElSalvador();
  const displayBank = bankNameCustom ?? bank;
  const holder: AccountHolder = params.cardHolder === 'adicional' ? 'adicional' : 'propia';
  const newAcc: Account = {
    id: `acc_auto_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanLast4 ? `${displayBank} ${cleanLast4}` : displayBank,
    nickname: null,
    bank,
    bankNameCustom,
    cardBrand: params.cardBrand ?? null,
    cardNetwork: inferCardNetwork(params.cardBrand),
    cardStyle: DEFAULT_CARD_STYLE,
    type: params.initialType,
    last4: cleanLast4,
    holder,
    includeInMyExpenses: true,
    lastStatementBalanceCents: null,
    lastStatementMinimumPaymentCents: null,
    lastStatementDate: null,
    lastPaymentDueDate: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  await store.saveAccount(newAcc);
  accounts.push(newAcc);
  return newAcc;
}

// ============================================================================
// Construcción segura de URLs, invocación segura de fetch y clasificación exacta
// ============================================================================

/**
 * Construye una URL de lista de Gmail API usando `new URL()` + `URLSearchParams`
 * para garantizar codificación RFC válida (ej. `from:@dominio.com`, espacios, pageToken).
 */
export function buildGmailMessagesListUrl(params: {
  query: string;
  maxResults?: number;
  pageToken?: string;
  apiBaseUrl?: string;
}): { ok: true; url: string; baseUrl: string } | { ok: false; error: string } {
  const cleanQuery = typeof params.query === 'string' ? params.query.trim() : '';
  if (!cleanQuery) {
    return { ok: false, error: 'Consulta de búsqueda vacía' };
  }
  const base = (params.apiBaseUrl ?? GMAIL_API_BASE).replace(/\/+$/, '');
  try {
    const u = new URL(`${base}/messages`);
    if (u.protocol !== 'https:') {
      return { ok: false, error: `Protocolo inválido: ${u.protocol}` };
    }
    const max = Math.max(1, Math.min(500, Math.trunc(params.maxResults ?? GMAIL_LIST_PAGE_SIZE)));
    u.searchParams.set('q', cleanQuery);
    u.searchParams.set('maxResults', String(max));
    if (params.pageToken && params.pageToken.trim()) {
      u.searchParams.set('pageToken', params.pageToken.trim());
    }
    return { ok: true, url: u.toString(), baseUrl: `${u.origin}${u.pathname}` };
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { ok: false, error: msg };
  }
}

export function buildGmailMessageGetUrl(params: {
  messageId: string;
  format?: 'full' | 'metadata';
  metadataHeaders?: string[];
  apiBaseUrl?: string;
}): { ok: true; url: string; baseUrl: string } | { ok: false; error: string } {
  const cleanId = typeof params.messageId === 'string' ? params.messageId.trim() : '';
  if (!cleanId) {
    return { ok: false, error: 'ID de mensaje vacío' };
  }
  const base = (params.apiBaseUrl ?? GMAIL_API_BASE).replace(/\/+$/, '');
  try {
    const u = new URL(`${base}/messages/${encodeURIComponent(cleanId)}`);
    if (u.protocol !== 'https:') {
      return { ok: false, error: `Protocolo inválido: ${u.protocol}` };
    }
    u.searchParams.set('format', params.format ?? 'full');
    if (Array.isArray(params.metadataHeaders)) {
      for (const h of params.metadataHeaders) {
        u.searchParams.append('metadataHeaders', h);
      }
    }
    return { ok: true, url: u.toString(), baseUrl: `${u.origin}${u.pathname}` };
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return { ok: false, error: msg };
  }
}

function isValidBearerToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.trim().length > 0 &&
    !/[\r\n\t\u0000-\u001f\u007f]/.test(token)
  );
}

/**
 * Envuelve fetch de forma segura para que NUNCA se invoque con un receptor `this`
 * ajeno a `globalThis`/`window` (evita `TypeError: Illegal invocation` en Android WebView).
 */
function createSafeFetchInvoker(customFetch?: typeof fetch): typeof fetch {
  if (customFetch) {
    return (input, init) => customFetch(input, init);
  }
  return (input, init) => globalThis.fetch(input, init);
}

/**
 * Distingue un error de transporte de red real (después de despachar la petición)
 * de un TypeError interno previo al envío (URL inválida, Illegal invocation, Headers inválidos).
 */
function classifyFetchException(err: unknown, timedOut: boolean): {
  kind: 'timeout' | 'network' | 'internal_error';
  code: GmailSyncErrorCode;
  userMessage: string;
  errName: string;
  errMessage: string;
} {
  const errName = err instanceof Error ? err.name : typeof err;
  const errMessage = err instanceof Error ? err.message : String(err ?? 'Unknown error');

  if (timedOut || errName === 'AbortError' || errName === 'TimeoutError') {
    return {
      kind: 'timeout',
      code: 'TIMEOUT',
      userMessage: 'La conexión tardó demasiado. Intenta de nuevo.',
      errName,
      errMessage,
    };
  }

  const msgLower = errMessage.toLowerCase();
  const isInternalBeforeSend =
    msgLower.includes('illegal invocation') ||
    msgLower.includes('invalid url') ||
    msgLower.includes('failed to parse url') ||
    msgLower.includes('invalid header') ||
    msgLower.includes('invalid value') ||
    msgLower.includes('non-iso-8859-1') ||
    msgLower.includes('cannot read properties') ||
    msgLower.includes('is not a function');

  if (isInternalBeforeSend) {
    return {
      kind: 'internal_error',
      code: 'INTERNAL_ERROR',
      userMessage: 'Error interno de lectura. Intenta de nuevo.',
      errName,
      errMessage,
    };
  }

  const isRealNetworkTransportError =
    msgLower.includes('failed to fetch') ||
    msgLower.includes('load failed') ||
    msgLower.includes('networkerror') ||
    msgLower.includes('network request failed') ||
    msgLower.includes('fetch failed') ||
    msgLower.includes('internet') ||
    msgLower.includes('offline') ||
    msgLower.includes('enotfound') ||
    msgLower.includes('econnrefused') ||
    msgLower.includes('econnreset') ||
    msgLower.includes('err_name_not_resolved') ||
    msgLower.includes('err_network');

  if (isRealNetworkTransportError) {
    return {
      kind: 'network',
      code: 'NO_INTERNET',
      userMessage: 'Sin conexión a internet para sincronizar correos.',
      errName,
      errMessage,
    };
  }

  // Cualquier otro TypeError inesperado se clasifica como error interno, NO como "sin internet"
  if (errName === 'TypeError') {
    return {
      kind: 'internal_error',
      code: 'INTERNAL_ERROR',
      userMessage: 'Error interno de lectura. Intenta de nuevo.',
      errName,
      errMessage,
    };
  }

  return {
    kind: 'network',
    code: 'NO_INTERNET',
    userMessage: 'Sin conexión a internet para sincronizar correos.',
    errName,
    errMessage,
  };
}

interface AccountFetchContext {
  accountEmail: string;
  accountIndex: number;
  accessToken: string;
  refreshedOnce: boolean;
  triggerLabel: string;
  invokeFetch: typeof fetch;
  timeoutMs: number;
  apiBaseUrl: string;
  refreshToken: (email: string, staleToken: string) => Promise<GmailAuthOutcome>;
  logDiag: (message: string, level?: 'info' | 'warn' | 'error') => void;
}

type AuthenticatedFetchResult =
  | { ok: true; response: Response }
  | { ok: false; kind: 'internal_error'; code: 'INTERNAL_ERROR'; message: string }
  | { ok: false; kind: 'timeout'; code: 'TIMEOUT'; message: string }
  | { ok: false; kind: 'network'; code: 'NO_INTERNET'; message: string }
  | { ok: false; kind: 'needs_reconnect'; code: 'ACCESS_REVOKED'; step: string; detail: string; message: string }
  | { ok: false; kind: 'http_error'; code: 'RATE_LIMITED' | 'SERVER_ERROR' | 'HTTP_ERROR'; status: number; message: string };

async function executeSingleFetch(
  ctx: AccountFetchContext,
  url: string,
  baseUrl: string,
  stepName: string,
): Promise<
  | { ok: true; response: Response }
  | { ok: false; kind: 'internal_error'; code: 'INTERNAL_ERROR'; message: string }
  | { ok: false; kind: 'timeout'; code: 'TIMEOUT'; message: string }
  | { ok: false; kind: 'network'; code: 'NO_INTERNET'; message: string }
> {
  // Validar token y URL ANTES de llamar a fetch (nunca pasar undefined ni encabezados inválidos)
  if (!isValidBearerToken(ctx.accessToken)) {
    ctx.logDiag(
      `[TS->internal_error] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${baseUrl} name=ValidationError msg=Token vacío o con caracteres inválidos trigger=${ctx.triggerLabel}`,
      'error',
    );
    return {
      ok: false,
      kind: 'internal_error',
      code: 'INTERNAL_ERROR',
      message: 'Error interno de lectura. Intenta de nuevo.',
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:') {
      throw new TypeError(`Invalid URL protocol: ${parsedUrl.protocol}`);
    }
  } catch (err) {
    const errName = err instanceof Error ? err.name : 'TypeError';
    const errMsg = err instanceof Error ? err.message : String(err);
    ctx.logDiag(
      `[TS->internal_error] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${baseUrl} name=${errName} msg=${errMsg} trigger=${ctx.triggerLabel}`,
      'error',
    );
    return {
      ok: false,
      kind: 'internal_error',
      code: 'INTERNAL_ERROR',
      message: 'Error interno de lectura. Intenta de nuevo.',
    };
  }

  const safeBaseUrl = `${parsedUrl.origin}${parsedUrl.pathname}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;

  if (controller && ctx.timeoutMs > 0) {
    timerId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ctx.timeoutMs);
  }

  try {
    const invoke = ctx.invokeFetch;
    const init: RequestInit = {
      method: 'GET',
      headers: { Authorization: `Bearer ${ctx.accessToken.trim()}` },
      ...(controller ? { signal: controller.signal } : {}),
    };
    const response = await invoke(parsedUrl.toString(), init);
    return { ok: true, response };
  } catch (err) {
    const classified = classifyFetchException(err, timedOut);
    ctx.logDiag(
      `[TS->${classified.kind}] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${safeBaseUrl} name=${classified.errName} msg=${classified.errMessage} trigger=${ctx.triggerLabel}`,
      classified.kind === 'internal_error' ? 'error' : 'warn',
    );
    if (classified.kind === 'timeout') {
      return { ok: false, kind: 'timeout', code: 'TIMEOUT', message: classified.userMessage };
    }
    if (classified.kind === 'internal_error') {
      return {
        ok: false,
        kind: 'internal_error',
        code: 'INTERNAL_ERROR',
        message: classified.userMessage,
      };
    }
    return { ok: false, kind: 'network', code: 'NO_INTERNET', message: classified.userMessage };
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

/**
 * Ejecuta una petición a Gmail API con validación previa, timeout, reintento único ante HTTP 401
 * y clasificación precisa de cada error (401/403/429/5xx/timeout/red/error interno).
 */
async function gmailFetchWith401Retry(
  ctx: AccountFetchContext,
  url: string,
  baseUrl: string,
  stepName: string,
): Promise<AuthenticatedFetchResult> {
  let attempt = await executeSingleFetch(ctx, url, baseUrl, stepName);
  if (!attempt.ok) return attempt;

  let resp = attempt.response;

  if (resp.status === 401 && !ctx.refreshedOnce) {
    ctx.refreshedOnce = true;
    ctx.logDiag(
      `[TS->401_retry] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${baseUrl} httpStatus=401 trigger=${ctx.triggerLabel} -> pidiendo token nuevo y reintentando`,
      'warn',
    );
    const refreshed = await ctx.refreshToken(ctx.accountEmail, ctx.accessToken);
    if (!refreshed.ok) {
      if (refreshed.code === 'NO_INTERNET') {
        return {
          ok: false,
          kind: 'network',
          code: 'NO_INTERNET',
          message: 'Sin conexión a internet para sincronizar correos.',
        };
      }
      return {
        ok: false,
        kind: 'needs_reconnect',
        code: 'ACCESS_REVOKED',
        step: `refresh_after_401_${stepName}`,
        detail: `httpStatus=401 refreshCode=${refreshed.code} diag=${refreshed.diagnostic ?? refreshed.message}`,
        message: 'Esta cuenta requiere reconexión en Configuración.',
      };
    }

    ctx.accessToken = refreshed.data.accessToken;
    attempt = await executeSingleFetch(ctx, url, baseUrl, `${stepName}_retry`);
    if (!attempt.ok) return attempt;
    resp = attempt.response;

    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        kind: 'needs_reconnect',
        code: 'ACCESS_REVOKED',
        step: `${stepName}_after_401_retry`,
        detail: `httpStatus=${resp.status}`,
        message:
          resp.status === 403
            ? 'Permiso de Gmail rechazado (403). Reconecta tu cuenta.'
            : 'Esta cuenta requiere reconexión en Configuración.',
      };
    }
  } else if (resp.status === 401 || resp.status === 403) {
    return {
      ok: false,
      kind: 'needs_reconnect',
      code: 'ACCESS_REVOKED',
      step: stepName,
      detail: `httpStatus=${resp.status}`,
      message:
        resp.status === 403
          ? 'Permiso de Gmail rechazado (403). Reconecta tu cuenta.'
          : 'Esta cuenta requiere reconexión en Configuración.',
    };
  }

  if (resp.status === 429) {
    ctx.logDiag(
      `[TS->http_429] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${baseUrl} httpStatus=429 trigger=${ctx.triggerLabel}`,
      'warn',
    );
    return {
      ok: false,
      kind: 'http_error',
      code: 'RATE_LIMITED',
      status: 429,
      message: 'Límite temporal de Gmail alcanzado (429). Intenta en unos minutos.',
    };
  }

  if (resp.status >= 500) {
    ctx.logDiag(
      `[TS->http_5xx] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${baseUrl} httpStatus=${resp.status} trigger=${ctx.triggerLabel}`,
      'warn',
    );
    return {
      ok: false,
      kind: 'http_error',
      code: 'SERVER_ERROR',
      status: resp.status,
      message: `Gmail no está disponible temporalmente (${resp.status}). Intenta más tarde.`,
    };
  }

  if (!resp.ok) {
    ctx.logDiag(
      `[TS->http_error] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${baseUrl} httpStatus=${resp.status} trigger=${ctx.triggerLabel}`,
      'warn',
    );
    return {
      ok: false,
      kind: 'http_error',
      code: 'HTTP_ERROR',
      status: resp.status,
      message: `Error de Gmail (${resp.status}). Intenta de nuevo.`,
    };
  }

  return { ok: true, response: resp };
}

type PaginatedListResult =
  | { ok: true; ids: string[] }
  | Exclude<AuthenticatedFetchResult, { ok: true; response: Response }>;

/**
 * Lista todos los IDs de mensajes para una consulta usando `new URL()` + paginación completa (`nextPageToken`).
 */
async function listAllMessageIdsPaginated(
  ctx: AccountFetchContext,
  query: string,
  stepName = 'gmail_api_list',
): Promise<PaginatedListResult> {
  const seen = new Set<string>();
  const ids: string[] = [];
  let pageToken: string | undefined;

  do {
    const built = buildGmailMessagesListUrl({
      query,
      maxResults: GMAIL_LIST_PAGE_SIZE,
      pageToken,
      apiBaseUrl: ctx.apiBaseUrl,
    });
    if (!built.ok) {
      ctx.logDiag(
        `[TS->internal_error] account=#${ctx.accountIndex} step=${stepName} method=GET baseUrl=${ctx.apiBaseUrl}/messages name=UrlBuildError msg=${built.error} trigger=${ctx.triggerLabel}`,
        'error',
      );
      return {
        ok: false,
        kind: 'internal_error',
        code: 'INTERNAL_ERROR',
        message: 'Error interno de lectura. Intenta de nuevo.',
      };
    }

    const res = await gmailFetchWith401Retry(ctx, built.url, built.baseUrl, stepName);
    if (!res.ok) return res;

    const json = (await res.response.json()) as GmailListResponse;
    for (const ref of json.messages ?? []) {
      if (ref.id && !seen.has(ref.id)) {
        seen.add(ref.id);
        ids.push(ref.id);
      }
    }
    pageToken = json.nextPageToken && json.nextPageToken.trim() ? json.nextPageToken : undefined;
  } while (pageToken);

  return { ok: true, ids };
}

function recordDiagnosticDiscard(
  diag: MailSyncBankDiagnostic,
  reason: MailParseDiscardReason,
  logParse: (message: string, level?: 'info' | 'warn' | 'error') => void,
): void {
  diag.discarded += 1;
  diag.reasons[reason] = (diag.reasons[reason] ?? 0) + 1;
  logParse(
    `[discard] account=#${diag.accountIndex} bankId=${diag.bankId} reason=${reason}`,
    'info',
  );
}

function computeIncrementalAfterEpochSec(lastSyncedAt?: string | null): number | null {
  if (!lastSyncedAt) return null;
  const ms = Date.parse(lastSyncedAt);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return Math.max(1, Math.floor(ms / 1000) - INCREMENTAL_OVERLAP_SEC);
}

/**
 * Sincronización normal / manual de correos bancarios:
 * - Incremental: si la cuenta ya fue sincronizada antes, busca solo correos nuevos (`after:<epoch>`).
 * - Recorre TODAS las cuentas conectadas (hasta 3) de forma independiente: si falla una cuenta o
 *   un banco, continúa con las demás y devuelve el resumen ("2 de 3 cuentas actualizadas").
 * - Clasifica cada error con precisión (nunca reporta un TypeError interno como "sin internet").
 */
export async function syncBankEmailsFromGmail(
  store: IFinanceStore,
  deps: GmailSyncDeps = {},
): Promise<GmailSyncResult> {
  const getToken =
    deps.getToken ?? ((email?: string) => getGmailAccessTokenSilent(email ? { email } : undefined));
  const refreshToken =
    deps.refreshToken ??
    ((email: string, staleToken: string) =>
      refreshGmailAccessTokenAfter401({ email, staleToken }));
  const logDiag =
    deps.logDiagnostic ??
    ((message: string, level: 'info' | 'warn' | 'error' = 'warn') =>
      logGmailAuthDiagnostic(message, level));
  const logParse =
    deps.logParseDiagnostic ??
    ((message: string, level: 'info' | 'warn' | 'error' = 'info') =>
      logMailParseDiagnostic(message, level));
  const invokeFetch = createSafeFetchInvoker(deps.fetchFn);
  const timeoutMs = deps.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const apiBaseUrl = deps.apiBaseUrl ?? GMAIL_API_BASE;
  const newerThanDays = deps.newerThanDays ?? DEFAULT_SYNC_DAYS;
  const isUserInitiated = deps.isUserInitiated ?? false;
  const triggerLabel = isUserInitiated ? 'user_manual' : 'auto_sync';

  const catalog = await store.listBankCatalog();
  const enabledBanks = catalog.filter((bank) => Boolean(buildBankGmailQuery(bank, newerThanDays)));

  if (enabledBanks.length === 0) {
    return {
      ok: true,
      skippedNoSenders: true,
      scannedCount: 0,
      addedTransactions: 0,
      updatedStatements: 0,
      ignoredByStatusCount: 0,
      unreadableCount: (await store.listUnreadableEmails()).length,
      accountsTotal: 0,
      accountsSynced: 0,
      accountsFailed: 0,
      accountsNeedingReconnect: [],
      accountErrors: [],
    };
  }

  const settings = await store.getSettings();
  let connectedAccounts = getConnectedGmailAccounts(settings);
  const accountsTotal = connectedAccounts.length;

  if (accountsTotal === 0) {
    return {
      ok: true,
      skippedNoAccounts: true,
      scannedCount: 0,
      addedTransactions: 0,
      updatedStatements: 0,
      ignoredByStatusCount: 0,
      unreadableCount: (await store.listUnreadableEmails()).length,
      accountsTotal: 0,
      accountsSynced: 0,
      accountsFailed: 0,
      accountsNeedingReconnect: [],
      accountErrors: [],
    };
  }

  const accounts = await store.listAccounts();
  const merchantRules = await store.listMerchantRules();
  const ignoreRules = await store.listIgnoreRules();
  const dirtyIgnoreRuleIds = new Set<string>();

  let scannedCount = 0;
  let addedTransactions = 0;
  let updatedStatements = 0;
  let ignoredByStatusCount = 0;
  let accountsSynced = 0;
  let accountsFailed = 0;
  const accountsNeedingReconnect: string[] = [];
  const accountErrors: AccountSyncError[] = [];
  const diagnosticEntries: MailSyncBankDiagnostic[] = [];
  let settingsChanged = false;

  const markAccountNeedsReconnect = (
    email: string,
    accountIndex: number,
    currentStatus: string,
    step: string,
    detail: string,
  ): void => {
    logDiag(
      `[TS->needs_reconnect] account=#${accountIndex} step=${step} detail=${detail} trigger=${triggerLabel}`,
      'warn',
    );
    if (currentStatus !== 'needs_reconnect') {
      connectedAccounts = setGmailAccountStatus(
        connectedAccounts,
        email,
        'needs_reconnect',
        getNowIsoElSalvador(),
      );
      settingsChanged = true;
    }
    if (!accountsNeedingReconnect.includes(email)) {
      accountsNeedingReconnect.push(email);
    }
  };

  for (let accIdx = 0; accIdx < connectedAccounts.length; accIdx++) {
    const gmailAcc = connectedAccounts[accIdx];
    const accountIndex = accIdx + 1;
    const accountEmail = gmailAcc.email;
    const tokenOutcome = await getToken(accountEmail);

    if (!tokenOutcome.ok) {
      if (tokenOutcome.code === 'RESOLUTION_REQUIRED' || tokenOutcome.code === 'ACCESS_REVOKED') {
        if (isUserInitiated) {
          markAccountNeedsReconnect(
            accountEmail,
            accountIndex,
            gmailAcc.status,
            'authorize_silent',
            `code=${tokenOutcome.code} diag=${tokenOutcome.diagnostic ?? tokenOutcome.message}`,
          );
          accountsFailed += 1;
          accountErrors.push({
            accountIndex,
            code: tokenOutcome.code,
            message: tokenOutcome.message,
          });
        } else {
          logDiag(
            `[TS->skip_silent] account=#${accountIndex} step=authorize_silent code=${tokenOutcome.code} trigger=${triggerLabel} (estado preservado)`,
            'info',
          );
        }
        continue;
      }

      logDiag(
        `[TS->account_error] account=#${accountIndex} step=authorize_silent code=${tokenOutcome.code} trigger=${triggerLabel}`,
        'warn',
      );
      accountsFailed += 1;
      accountErrors.push({
        accountIndex,
        code: tokenOutcome.code,
        message: tokenOutcome.message,
      });
      // NUNCA abortar las demás cuentas: continuar con la siguiente cuenta
      continue;
    }

    const fetchCtx: AccountFetchContext = {
      accountEmail,
      accountIndex,
      accessToken: tokenOutcome.data.accessToken,
      refreshedOnce: false,
      triggerLabel,
      invokeFetch,
      timeoutMs,
      apiBaseUrl,
      refreshToken,
      logDiag,
    };

    const afterEpochSec = computeIncrementalAfterEpochSec(gmailAcc.lastSyncedAt);
    let banksSucceededForAccount = 0;
    let accountFirstError: AccountSyncError | null = null;

    for (const bank of enabledBanks) {
      const query = buildBankGmailQuery(bank, newerThanDays, afterEpochSec);
      if (!query) continue;

      const bankDiag: MailSyncBankDiagnostic = {
        accountIndex,
        bankId: bank.id,
        bankName: bank.name,
        found: 0,
        parsed: 0,
        discarded: 0,
        reasons: {},
        ignored: { promo: 0, login: 0, security: 0, spam: 0, other: 0 },
      };

      const listRes = await listAllMessageIdsPaginated(fetchCtx, query, 'gmail_api_list');
      if (!listRes.ok) {
        if (listRes.kind === 'needs_reconnect') {
          markAccountNeedsReconnect(
            accountEmail,
            accountIndex,
            gmailAcc.status,
            listRes.step,
            listRes.detail,
          );
          accountFirstError = accountFirstError ?? {
            accountIndex,
            code: listRes.code,
            message: listRes.message,
          };
          diagnosticEntries.push(bankDiag);
          // Esta cuenta quedó revocada; pasar a la siguiente cuenta (sin abortar las demás)
          break;
        }
        accountFirstError = accountFirstError ?? {
          accountIndex,
          code: listRes.code,
          message: listRes.message,
        };
        diagnosticEntries.push(bankDiag);
        // Si falló un banco, continuar con los demás bancos de esta cuenta
        continue;
      }

      banksSucceededForAccount += 1;
      const messageIds = listRes.ids;
      bankDiag.found = messageIds.length;

      let accountRevokedMidBank = false;
      for (const msgId of messageIds) {
        const existingTx = await store.findTransactionBySourceRef(msgId, accountEmail);
        if (existingTx) {
          bankDiag.parsed += 1;
          continue;
        }

        scannedCount++;
        const msgUrlBuilt = buildGmailMessageGetUrl({
          messageId: msgId,
          format: 'full',
          apiBaseUrl,
        });
        if (!msgUrlBuilt.ok) {
          logDiag(
            `[TS->internal_error] account=#${accountIndex} step=gmail_api_get method=GET baseUrl=${apiBaseUrl}/messages name=UrlBuildError msg=${msgUrlBuilt.error} trigger=${triggerLabel}`,
            'error',
          );
          continue;
        }

        const msgFetch = await gmailFetchWith401Retry(
          fetchCtx,
          msgUrlBuilt.url,
          msgUrlBuilt.baseUrl,
          'gmail_api_get',
        );
        if (!msgFetch.ok) {
          if (msgFetch.kind === 'needs_reconnect') {
            markAccountNeedsReconnect(
              accountEmail,
              accountIndex,
              gmailAcc.status,
              msgFetch.step,
              msgFetch.detail,
            );
            accountFirstError = accountFirstError ?? {
              accountIndex,
              code: msgFetch.code,
              message: msgFetch.message,
            };
            accountRevokedMidBank = true;
            break;
          }
          accountFirstError = accountFirstError ?? {
            accountIndex,
            code: msgFetch.code,
            message: msgFetch.message,
          };
          continue;
        }

        const msgJson = (await msgFetch.response.json()) as GmailMessageResponse;
        const fromHeader = getHeaderValue(msgJson.payload, 'From');
        const fromAddress = extractEmailAddressFromHeader(fromHeader);

        if (!matchesBankSenderOrDomain(fromAddress, bank)) {
          recordDiagnosticDiscard(bankDiag, 'remitente', logParse);
          continue;
        }

        const receivedAtIso = toElSalvadorIsoFromEpochMs(msgJson.internalDate);
        const subjectHeader = getHeaderValue(msgJson.payload, 'Subject').trim();
        const { plainBody, htmlBody } = extractEmailContentInMemory(msgJson.payload);

        const parsed = parseBankNotificationEmail({
          bankId: bank.id,
          bankName: bank.name,
          fromAddress,
          receivedAtIso,
          plainBody,
          htmlBody,
          learnedTemplate: bank.learnedTemplate ?? null,
        });

        const unreadableId = `unread_${accountEmail}_${msgId}`;

        // Evaluar reglas locales de ignorado (NUNCA ocultar silenciosamente una compra aprobada de alta confianza)
        const approvedPurchase = isHighConfidenceApprovedPurchase(parsed);
        const ignoreOutcome = matchIgnoreRules(
          {
            id: msgId,
            bankId: bank.id,
            subject: subjectHeader,
            senderAddress: fromAddress,
            isApprovedPurchase: approvedPurchase,
          },
          ignoreRules,
        );
        if (ignoreOutcome.matched && ignoreOutcome.rule && !ignoreOutcome.requiresConfirmation) {
          await store.deleteUnreadableEmail(unreadableId);
          const bucket =
            ignoreOutcome.rule.kind === 'spam' ? 'spam' : ignoreOutcome.rule.type;
          if (bankDiag.ignored) {
            bankDiag.ignored[bucket] = (bankDiag.ignored[bucket] ?? 0) + 1;
          }
          ignoreOutcome.rule.matchedCount = (ignoreOutcome.rule.matchedCount ?? 0) + 1;
          dirtyIgnoreRuleIds.add(ignoreOutcome.rule.id);
          logParse(
            `[ignored] account=#${accountIndex} bankId=${bank.id} kind=${ignoreOutcome.rule.kind} type=${ignoreOutcome.rule.type}`,
            'info',
          );
          continue;
        }

        if (!parsed.ok) {
          recordDiagnosticDiscard(bankDiag, parsed.discardReason, logParse);
          await store.saveUnreadableEmail({
            id: unreadableId,
            gmailMessageId: msgId,
            accountEmail,
            bankId: bank.id,
            bankName: bank.name,
            receivedAt: receivedAtIso,
            reason: parsed.reason,
            createdAt: getNowIsoElSalvador(),
          });
          continue;
        }

        if (parsed.kind === 'ignored_status') {
          await store.deleteUnreadableEmail(unreadableId);
          recordDiagnosticDiscard(bankDiag, 'estado_no_aprobado', logParse);
          ignoredByStatusCount++;
          continue;
        }

        if (parsed.kind === 'transaction') {
          let accountId: string | null = null;
          if (!parsed.isCardless) {
            const account = await findOrCreateCardAccount(store, accounts, {
              bankName: parsed.bankName,
              last4: parsed.last4,
              initialType: parsed.inferredAccountType,
              cardHolder: parsed.cardHolder,
              cardBrand: parsed.cardBrand,
            });
            accountId = account.id;
          }

          const categoryId =
            findMatchingCategoryFromRules(parsed.merchant, merchantRules) ?? 'cat-otros';
          const nowIso = getNowIsoElSalvador();

          await store.saveTransaction({
            id: `tx_mail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            type: parsed.type,
            amountCents: parsed.amountCents,
            currency: 'USD',
            occurredAt: parsed.occurredAt,
            categoryId,
            accountId,
            merchant: parsed.merchant,
            note: parsed.isCardless ? `Retiro sin tarjeta · ${parsed.bankName}` : '',
            source: 'correo',
            sourceRef: msgId,
            sourceEmail: accountEmail,
            detectedBank: parsed.isCardless ? null : parsed.bankName,
            detectedLast4: parsed.isCardless ? null : parsed.last4,
            detectedCardBrand: parsed.isCardless ? null : parsed.cardBrand,
            detectedCardHolder: parsed.isCardless ? null : parsed.cardHolder,
            dedupeKey: `gmail:${accountEmail}:${msgId}`,
            status: 'confirmado',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          await store.deleteUnreadableEmail(unreadableId);
          bankDiag.parsed += 1;
          addedTransactions++;
        } else if (parsed.kind === 'statement') {
          const account = await findOrCreateCardAccount(store, accounts, {
            bankName: parsed.bankName,
            last4: parsed.last4,
            initialType: 'credito',
          });

          const isNewerOrFirst =
            !account.lastStatementDate || parsed.statementDate >= account.lastStatementDate;

          const updated: Account = {
            ...account,
            type: 'credito',
            lastStatementBalanceCents: isNewerOrFirst
              ? parsed.balanceCents
              : account.lastStatementBalanceCents,
            lastStatementMinimumPaymentCents: isNewerOrFirst
              ? parsed.minimumPaymentCents
              : account.lastStatementMinimumPaymentCents,
            lastStatementDate: isNewerOrFirst ? parsed.statementDate : account.lastStatementDate,
            lastPaymentDueDate: isNewerOrFirst ? parsed.paymentDueDate : account.lastPaymentDueDate,
            updatedAt: getNowIsoElSalvador(),
          };
          await store.saveAccount(updated);
          const idx = accounts.findIndex((a) => a.id === updated.id);
          if (idx >= 0) accounts[idx] = updated;
          await store.deleteUnreadableEmail(unreadableId);
          bankDiag.parsed += 1;
          updatedStatements++;
        }
      }

      diagnosticEntries.push(bankDiag);
      logParse(
        `[summary] account=#${accountIndex} bankId=${bank.id} found=${bankDiag.found} parsed=${bankDiag.parsed} discarded=${bankDiag.discarded}`,
        'info',
      );

      if (accountRevokedMidBank) {
        break;
      }
    }

    for (const ruleId of dirtyIgnoreRuleIds) {
      const ruleObj = ignoreRules.find((r) => r.id === ruleId);
      if (ruleObj) {
        await store.saveIgnoreRule(ruleObj);
      }
    }
    dirtyIgnoreRuleIds.clear();

    if (banksSucceededForAccount > 0) {
      connectedAccounts = setGmailAccountLastSyncedAt(
        connectedAccounts,
        accountEmail,
        getNowIsoElSalvador(),
      );
      settingsChanged = true;
      accountsSynced += 1;
    } else if (accountFirstError) {
      accountsFailed += 1;
      accountErrors.push(accountFirstError);
    }
  }

  const diagnosticsReport: MailSyncDiagnosticReport = {
    updatedAt: getNowIsoElSalvador(),
    entries: diagnosticEntries,
  };

  if (settingsChanged || diagnosticEntries.length > 0) {
    const nextSettings = applyGmailAccountsToSettings(
      settings,
      connectedAccounts,
      getNowIsoElSalvador(),
    );
    await store.saveSettings({
      ...nextSettings,
      lastMailDiagnostics:
        diagnosticEntries.length > 0 ? diagnosticsReport : settings.lastMailDiagnostics ?? null,
    });
  }

  const remainingUnreadable = await store.listUnreadableEmails();
  const accountsSummary =
    accountsTotal > 1 ? `${accountsSynced} de ${accountsTotal} cuentas actualizadas` : undefined;

  if (accountsSynced === 0 && accountErrors.length > 0) {
    const primaryErr = accountErrors[0];
    return {
      ok: false,
      errorCode: primaryErr.code,
      errorMessage:
        accountsNeedingReconnect.length === accountsTotal && accountsTotal > 0
          ? 'Tus cuentas de Gmail requieren reconexión en Configuración.'
          : primaryErr.message,
      scannedCount,
      addedTransactions,
      updatedStatements,
      ignoredByStatusCount,
      unreadableCount: remainingUnreadable.length,
      accountsTotal,
      accountsSynced,
      accountsFailed,
      accountsNeedingReconnect,
      accountErrors,
      accountsSummary,
      diagnostics: diagnosticsReport,
    };
  }

  return {
    ok: true,
    scannedCount,
    addedTransactions,
    updatedStatements,
    ignoredByStatusCount,
    unreadableCount: remainingUnreadable.length,
    accountsTotal,
    accountsSynced,
    accountsFailed,
    accountsNeedingReconnect,
    accountErrors,
    accountsSummary,
    diagnostics: diagnosticsReport,
  };
}

/**
 * Actualización manual disparada por el botón Actualizar.
 * Incremental desde la última sincronización de cada cuenta (7 días si es la primera vez).
 */
export async function manualRefreshBankEmails(
  store: IFinanceStore,
  deps: Omit<GmailSyncDeps, 'newerThanDays'> = {},
): Promise<GmailSyncResult> {
  return syncBankEmailsFromGmail(store, {
    ...deps,
    newerThanDays: MANUAL_REFRESH_DAYS,
    isUserInitiated: true,
  });
}

/**
 * Escaneo profundo de 180 días (6 meses) con paginación completa SOLO para "Detectar desde correos".
 */
export async function detectAllCardsFromConnectedGmails(
  store: IFinanceStore,
  deps: GmailSyncDeps & {
    scanDays?: number;
    onProgress?: (progress: CardScanProgress) => void;
  } = {},
): Promise<GmailCardScanResult> {
  const getToken =
    deps.getToken ?? ((email?: string) => getGmailAccessTokenSilent(email ? { email } : undefined));
  const refreshToken =
    deps.refreshToken ??
    ((email: string, staleToken: string) =>
      refreshGmailAccessTokenAfter401({ email, staleToken }));
  const logDiag =
    deps.logDiagnostic ??
    ((message: string, level: 'info' | 'warn' | 'error' = 'warn') =>
      logGmailAuthDiagnostic(message, level));
  const invokeFetch = createSafeFetchInvoker(deps.fetchFn);
  const timeoutMs = deps.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const apiBaseUrl = deps.apiBaseUrl ?? GMAIL_API_BASE;
  const scanDays = deps.scanDays ?? CARD_DETECTION_SCAN_DAYS;

  const [accounts, transactions, catalog, settings] = await Promise.all([
    store.listAccounts(),
    store.listTransactions(),
    store.listBankCatalog(),
    store.getSettings(),
  ]);

  const observations: DetectedCardObservation[] = [];

  for (const tx of transactions) {
    const rawLast4 = (tx.detectedLast4 ?? '').replace(/\D/g, '').slice(-4);
    const rawBank = (tx.detectedBank ?? '').trim();
    if (rawLast4.length === 4 && rawBank) {
      observations.push({
        bankName: rawBank,
        last4: rawLast4,
        cardBrand: tx.detectedCardBrand,
        inferredType: 'por_confirmar',
        isAdditional: tx.detectedCardHolder === 'adicional',
      });
    }
  }

  const connectedAccounts = getConnectedGmailAccounts(settings);
  const activeBanks = catalog
    .map((bank) => ({ bank, query: buildBankGmailQuery(bank, scanDays) }))
    .filter((entry): entry is { bank: BankCatalogEntry; query: string } => Boolean(entry.query));

  if (connectedAccounts.length === 0 || activeBanks.length === 0) {
    return {
      ok: true,
      summary: aggregateUnregisteredCardCandidates(observations, accounts),
      scannedMessages: 0,
      accountsScanned: 0,
      usedGmail: false,
    };
  }

  const totalUnits = connectedAccounts.length * activeBanks.length;
  let completedUnits = 0;
  let scannedMessages = 0;
  let accountsScanned = 0;
  let usedGmail = false;
  let lastError: string | undefined;

  deps.onProgress?.({ completedUnits: 0, totalUnits, scannedMessages: 0 });

  for (let accIdx = 0; accIdx < connectedAccounts.length; accIdx++) {
    const gmailAcc = connectedAccounts[accIdx];
    const tokenOutcome = await getToken(gmailAcc.email);
    if (!tokenOutcome.ok) {
      completedUnits += activeBanks.length;
      deps.onProgress?.({ completedUnits, totalUnits, scannedMessages });
      lastError = tokenOutcome.message;
      continue;
    }

    usedGmail = true;
    accountsScanned += 1;

    const fetchCtx: AccountFetchContext = {
      accountEmail: gmailAcc.email,
      accountIndex: accIdx + 1,
      accessToken: tokenOutcome.data.accessToken,
      refreshedOnce: false,
      triggerLabel: 'card_detection_scan',
      invokeFetch,
      timeoutMs,
      apiBaseUrl,
      refreshToken,
      logDiag,
    };

    const seenTxIds = new Set(
      transactions
        .filter((tx) => tx.source === 'correo' && tx.sourceRef)
        .map((tx) => `${tx.sourceEmail ?? ''}|${tx.sourceRef}`),
    );

    for (const { bank, query } of activeBanks) {
      const listRes = await listAllMessageIdsPaginated(fetchCtx, query, 'card_scan_list');
      if (listRes.ok) {
        for (const msgId of listRes.ids) {
          if (seenTxIds.has(`${gmailAcc.email}|${msgId}`)) {
            continue;
          }

          scannedMessages += 1;
          const msgUrlBuilt = buildGmailMessageGetUrl({
            messageId: msgId,
            format: 'full',
            apiBaseUrl,
          });
          if (!msgUrlBuilt.ok) continue;

          const msgFetch = await gmailFetchWith401Retry(
            fetchCtx,
            msgUrlBuilt.url,
            msgUrlBuilt.baseUrl,
            'card_scan_get',
          );
          if (!msgFetch.ok) {
            if (msgFetch.kind === 'needs_reconnect') break;
            continue;
          }

          const msgJson = (await msgFetch.response.json()) as GmailMessageResponse;
          const fromAddress = extractEmailAddressFromHeader(
            getHeaderValue(msgJson.payload, 'From'),
          );
          if (!matchesBankSenderOrDomain(fromAddress, bank)) {
            continue;
          }

          const receivedAtIso = toElSalvadorIsoFromEpochMs(msgJson.internalDate);
          const { plainBody, htmlBody } = extractEmailContentInMemory(msgJson.payload);
          const parsed = parseBankNotificationEmail({
            bankId: bank.id,
            bankName: bank.name,
            fromAddress,
            receivedAtIso,
            plainBody,
            htmlBody,
            learnedTemplate: bank.learnedTemplate ?? null,
          });

          if (parsed.ok && parsed.kind === 'transaction' && !parsed.isCardless && parsed.last4) {
            observations.push({
              bankName: parsed.bankName,
              last4: parsed.last4,
              cardBrand: parsed.cardBrand,
              inferredType: parsed.inferredAccountType,
              isAdditional: parsed.cardHolder === 'adicional',
            });
          } else if (parsed.ok && parsed.kind === 'statement' && parsed.last4) {
            observations.push({
              bankName: parsed.bankName,
              last4: parsed.last4,
              inferredType: 'credito',
              isAdditional: false,
            });
          }
        }
      } else {
        lastError = listRes.message;
      }

      completedUnits += 1;
      deps.onProgress?.({ completedUnits, totalUnits, scannedMessages });
    }
  }

  return {
    ok: true,
    summary: aggregateUnregisteredCardCandidates(observations, accounts),
    scannedMessages,
    accountsScanned,
    usedGmail,
    errorMessage: lastError,
  };
}

/**
 * Carga en memoria (sin guardar en disco) correos recientes de un banco para el modo "Enséñame".
 */
export async function fetchRecentBankEmailsForTeachMode(
  store: IFinanceStore,
  bank: BankCatalogEntry,
  deps: GmailSyncDeps & { maxSamples?: number } = {},
): Promise<
  | { ok: true; samples: TeachModeEmailSample[] }
  | { ok: false; errorMessage: string }
> {
  const getToken =
    deps.getToken ?? ((email?: string) => getGmailAccessTokenSilent(email ? { email } : undefined));
  const refreshToken =
    deps.refreshToken ??
    ((email: string, staleToken: string) =>
      refreshGmailAccessTokenAfter401({ email, staleToken }));
  const logDiag =
    deps.logDiagnostic ??
    ((message: string, level: 'info' | 'warn' | 'error' = 'warn') =>
      logGmailAuthDiagnostic(message, level));
  const invokeFetch = createSafeFetchInvoker(deps.fetchFn);
  const timeoutMs = deps.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const apiBaseUrl = deps.apiBaseUrl ?? GMAIL_API_BASE;
  const maxSamples = deps.maxSamples ?? 10;

  const settings = await store.getSettings();
  const connectedAccounts = getConnectedGmailAccounts(settings);
  if (connectedAccounts.length === 0) {
    return { ok: false, errorMessage: 'Conecta una cuenta de Gmail en Configuración primero.' };
  }

  const query = buildBankGmailQuery({ ...bank, enabled: true }, 90);
  if (!query) {
    return { ok: false, errorMessage: 'Este banco no tiene un correo o dominio configurado.' };
  }

  const samples: TeachModeEmailSample[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < connectedAccounts.length && samples.length < maxSamples; i++) {
    const acc = connectedAccounts[i];
    const tokenOutcome = await getToken(acc.email);
    if (!tokenOutcome.ok) continue;

    const fetchCtx: AccountFetchContext = {
      accountEmail: acc.email,
      accountIndex: i + 1,
      accessToken: tokenOutcome.data.accessToken,
      refreshedOnce: false,
      triggerLabel: 'teach_mode',
      invokeFetch,
      timeoutMs,
      apiBaseUrl,
      refreshToken,
      logDiag,
    };

    const builtList = buildGmailMessagesListUrl({
      query,
      maxResults: maxSamples,
      apiBaseUrl,
    });
    if (!builtList.ok) continue;

    const listRes = await gmailFetchWith401Retry(
      fetchCtx,
      builtList.url,
      builtList.baseUrl,
      'teach_list',
    );
    if (!listRes.ok) continue;

    const listJson = (await listRes.response.json()) as GmailListResponse;
    for (const ref of listJson.messages ?? []) {
      if (!ref.id || seenIds.has(ref.id) || samples.length >= maxSamples) continue;
      seenIds.add(ref.id);

      const builtMsg = buildGmailMessageGetUrl({
        messageId: ref.id,
        format: 'full',
        apiBaseUrl,
      });
      if (!builtMsg.ok) continue;

      const msgRes = await gmailFetchWith401Retry(
        fetchCtx,
        builtMsg.url,
        builtMsg.baseUrl,
        'teach_get',
      );
      if (!msgRes.ok) continue;

      const msgJson = (await msgRes.response.json()) as GmailMessageResponse;
      const fromAddress = extractEmailAddressFromHeader(getHeaderValue(msgJson.payload, 'From'));
      if (!matchesBankSenderOrDomain(fromAddress, bank)) continue;

      const subject = getHeaderValue(msgJson.payload, 'Subject').trim() || 'Aviso bancario';
      const receivedAtIso = toElSalvadorIsoFromEpochMs(msgJson.internalDate);
      const { plainBody, htmlBody } = extractEmailContentInMemory(msgJson.payload);
      const structured = extractStructuredEmailContent({ plainBody, htmlBody });
      const tokens = buildSelectableTokensForTeachMode(structured);
      if (tokens.length === 0) continue;

      const parsedPreview = parseBankNotificationEmail({
        bankId: bank.id,
        bankName: bank.name,
        fromAddress,
        receivedAtIso,
        plainBody,
        htmlBody,
        learnedTemplate: bank.learnedTemplate ?? null,
      });
      const isApprovedPurchase = isHighConfidenceApprovedPurchase(parsedPreview);
      const existingIgnoreRules = await store.listIgnoreRules(bank.id);
      const ignoreMatch = matchIgnoreRules(
        {
          id: ref.id,
          bankId: bank.id,
          subject,
          senderAddress: fromAddress,
          isApprovedPurchase,
        },
        existingIgnoreRules,
      );
      if (ignoreMatch.matched && !ignoreMatch.requiresConfirmation) {
        continue;
      }

      const autoClass = autoClassifyNonChargeEmail({
        subject,
        plainBody,
        htmlBody,
        isApprovedPurchase,
      });

      samples.push({
        id: ref.id,
        receivedAtIso,
        subject,
        senderAddress: fromAddress,
        plainBody,
        htmlBody,
        tokens,
        isApprovedPurchase,
        autoSuggestion: autoClass.suggestedNotCharge ? autoClass.type : null,
      });
    }
  }

  return { ok: true, samples };
}

/**
 * SOLO DEPURACIÓN:
 * Busca en los últimos 30 días encabezados From y Subject de mensajes que coincidan
 * con palabras bancarias. Nunca solicita ni guarda el cuerpo del correo.
 */
export async function discoverBankSendersLast30Days(
  deps: GmailSyncDeps = {},
): Promise<
  | { ok: true; senders: DiscoveredSenderSummary[] }
  | { ok: false; errorMessage: string }
> {
  const getToken =
    deps.getToken ?? ((email?: string) => getGmailAccessTokenSilent(email ? { email } : undefined));
  const invokeFetch = createSafeFetchInvoker(deps.fetchFn);
  const apiBaseUrl = deps.apiBaseUrl ?? GMAIL_API_BASE;

  const tokenOutcome = await getToken();
  if (!tokenOutcome.ok) {
    return { ok: false, errorMessage: tokenOutcome.message };
  }

  const accessToken = tokenOutcome.data.accessToken;
  const builtList = buildGmailMessagesListUrl({
    query: BANK_DISCOVERY_QUERY,
    maxResults: 50,
    apiBaseUrl,
  });
  if (!builtList.ok) {
    return { ok: false, errorMessage: 'Error interno al preparar la búsqueda.' };
  }

  let listResp: Response;
  try {
    listResp = await invokeFetch(builtList.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    return { ok: false, errorMessage: 'Sin conexión a internet para buscar remitentes.' };
  }

  if (!listResp.ok) {
    return { ok: false, errorMessage: 'No se pudo consultar los encabezados de Gmail.' };
  }

  const listJson = (await listResp.json()) as GmailListResponse;
  const messages = listJson.messages ?? [];
  const grouped = new Map<string, DiscoveredSenderSummary>();

  for (const ref of messages) {
    if (!ref.id) continue;
    const builtMeta = buildGmailMessageGetUrl({
      messageId: ref.id,
      format: 'metadata',
      metadataHeaders: ['From', 'Subject'],
      apiBaseUrl,
    });
    if (!builtMeta.ok) continue;

    let metaResp: Response;
    try {
      metaResp = await invokeFetch(builtMeta.url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      continue;
    }
    if (!metaResp.ok) continue;

    const metaJson = (await metaResp.json()) as GmailMessageResponse;
    const fromHeader = getHeaderValue(metaJson.payload, 'From');
    const subjectHeader = getHeaderValue(metaJson.payload, 'Subject').trim();
    const address = extractEmailAddressFromHeader(fromHeader);
    if (!address || !address.includes('@')) continue;

    const existing = grouped.get(address);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(address, {
        address,
        count: 1,
        latestSubject: subjectHeader || '(Sin asunto)',
      });
    }
  }

  const senders = [...grouped.values()].sort((a, b) => b.count - a.count);
  return { ok: true, senders };
}
