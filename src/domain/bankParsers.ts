import {
  parseGenericBankEmail,
  type GenericBankParseResult,
} from './genericEmailParser';
import type { BankCatalogEntry, BankLearnedTemplate } from './types';

/**
 * Resultado de parseo de un correo bancario (lector genérico sin plantillas hardcodeadas por banco).
 * Nunca conserva el cuerpo, asunto, nombres de personas ni adjuntos PDF del mensaje.
 */
export type BankEmailParseResult = GenericBankParseResult;

export interface BankParserInput {
  bankId: string;
  bankName: string;
  fromAddress: string;
  receivedAtIso: string;
  /** Solo en memoria durante el análisis; nunca se persiste ni se imprime en logs. */
  plainBody: string;
  /** HTML crudo en memoria para conservar tablas (filas y celdas). */
  htmlBody?: string;
  /** Plantilla local aprendida opcionalmente en modo "Enséñame". */
  learnedTemplate?: BankLearnedTemplate | null;
}

/**
 * Normaliza espacios múltiples y saltos de línea a un solo espacio.
 */
export function normalizePlainEmailText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/**
 * Extrae el dominio normalizado ("@dominio.com") desde un correo ("info@baccredomatic.com"),
 * un dominio con arroba ("@baccredomatic.com") o un dominio plano ("baccredomatic.com").
 */
export function extractSenderDomain(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;

  if (cleaned.startsWith('@')) {
    const dom = cleaned.slice(1).trim();
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(dom) ? `@${dom}` : null;
  }

  const atIdx = cleaned.lastIndexOf('@');
  if (atIdx >= 0) {
    const dom = cleaned.slice(atIdx + 1).trim();
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(dom) ? `@${dom}` : null;
  }

  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleaned) ? `@${cleaned}` : null;
}

/**
 * Valida una entrada de remitente o dominio para agregar un banco:
 * acepta correo completo ("info@mibanco.com") o dominio ("@mibanco.com" / "mibanco.com").
 */
export function normalizeBankSenderInput(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || /\s/.test(cleaned)) return null;
  const domain = extractSenderDomain(cleaned);
  if (!domain) return null;
  // Si el usuario ingresó un dominio (@dominio.com o dominio.com), guardarlo como @dominio.com
  if (cleaned.startsWith('@') || !cleaned.includes('@')) {
    return domain;
  }
  // Si ingresó correo completo, validar parte local mínima
  const [local] = cleaned.split('@');
  if (!local || local.length > 64) return null;
  return cleaned;
}

/**
 * Obtiene todos los dominios únicos ("@dominio.com") asociados a un banco del catálogo.
 */
export function getBankQueryDomains(bank: BankCatalogEntry): string[] {
  const domains = new Set<string>();
  for (const sender of bank.senders) {
    const dom = extractSenderDomain(sender);
    if (dom) {
      domains.add(dom);
    }
  }
  return [...domains];
}

/**
 * Verifica si un remitente real ("info@baccredomatic.com") corresponde a una entrada del catálogo
 * por dominio (@baccredomatic.com) o coincidencia exacta.
 */
export function matchesBankSenderOrDomain(
  fromAddress: string,
  bank: BankCatalogEntry,
): boolean {
  const normFrom = fromAddress.trim().toLowerCase();
  if (!normFrom) return false;
  const fromDomain = extractSenderDomain(normFrom);

  for (const configured of bank.senders) {
    const normCfg = configured.trim().toLowerCase();
    if (!normCfg) continue;
    if (normCfg === normFrom) return true;
    const cfgDomain = extractSenderDomain(normCfg);
    if (cfgDomain && fromDomain && cfgDomain === fromDomain) {
      return true;
    }
  }
  return false;
}

/**
 * Construye la consulta de Gmail para UN banco específico por DOMINIO (no dirección exacta).
 * Acepta múltiples direcciones del mismo dominio automáticamente.
 * Si se provee `afterEpochSec`, arma una consulta incremental (`after:<segundos>`).
 */
export function buildBankGmailQuery(
  bank: BankCatalogEntry,
  newerThanDays = 30,
  afterEpochSec?: number | null,
): string | null {
  if (!bank.enabled) return null;
  const domains = getBankQueryDomains(bank);
  if (domains.length === 0) return null;

  const expr = domains.map((d) => `from:${d}`).join(' OR ');
  const timeClause =
    typeof afterEpochSec === 'number' && Number.isFinite(afterEpochSec) && afterEpochSec > 0
      ? `after:${Math.floor(afterEpochSec)}`
      : `newer_than:${Math.max(1, Math.trunc(newerThanDays))}d`;
  return domains.length > 1 ? `(${expr}) ${timeClause}` : `${expr} ${timeClause}`;
}

/**
 * Construye una consulta combinada por dominios para todos los bancos activos (compatibilidad).
 */
export function buildGmailSenderQuery(
  catalog: readonly BankCatalogEntry[],
  newerThanDays = 30,
): string | null {
  const activeDomains = new Set<string>();
  for (const bank of catalog) {
    if (!bank.enabled) continue;
    for (const dom of getBankQueryDomains(bank)) {
      activeDomains.add(dom);
    }
  }

  if (activeDomains.size === 0) {
    return null;
  }

  const expr = [...activeDomains].map((d) => `from:${d}`).join(' OR ');
  return `(${expr}) newer_than:${Math.max(1, Math.trunc(newerThanDays))}d`;
}

/**
 * Analiza cualquier correo bancario usando el lector genérico (sin código específico de BAC
 * ni de ningún banco en particular) más la plantilla aprendida del banco si existe.
 */
export function parseBankNotificationEmail(input: BankParserInput): BankEmailParseResult {
  return parseGenericBankEmail({
    bankName: input.bankName,
    receivedAtIso: input.receivedAtIso,
    plainBody: input.plainBody,
    htmlBody: input.htmlBody,
    learnedTemplate: input.learnedTemplate,
  });
}

/**
 * Palabras clave para el descubridor de remitentes (exclusivo de builds de depuración).
 */
export const BANK_DISCOVERY_QUERY =
  'newer_than:30d (tarjeta OR compra OR cargo OR pago OR "estado de cuenta")';

export function extractEmailAddressFromHeader(fromHeader: string): string {
  const angle = /<([^<>]+)>/.exec(fromHeader);
  const raw = angle ? angle[1] : fromHeader;
  return raw.trim().toLowerCase();
}
