import { parseUsdToCents } from './money';
import type {
  AccountHolder,
  AccountType,
  BankLearnedTemplate,
  BankTemplateFieldRule,
  MailParseDiscardReason,
  TransactionType,
} from './types';

export interface StructuredEmailContent {
  /** Tablas extraídas como arreglo de tablas -> filas -> celdas. */
  tables: string[][][];
  /** Líneas con saltos preservados (HTML o texto plano). */
  lines: string[];
  /** Texto unido con saltos de línea para búsquedas generales. */
  fullText: string;
}

export interface EmailSelectableToken {
  id: string;
  text: string;
  mode: 'table_column' | 'context';
  headerLabel?: string;
  colIndex?: number;
  beforeText?: string;
  afterText?: string;
}

export interface GenericParseInput {
  bankName: string;
  receivedAtIso: string;
  plainBody: string;
  htmlBody?: string;
  learnedTemplate?: BankLearnedTemplate | null;
}

export type GenericBankParseResult =
  | {
      ok: true;
      kind: 'transaction';
      amountCents: number;
      currency: string;
      occurredAt: string; // ISO America/El_Salvador (-06:00)
      merchant: string;
      bankName: string;
      last4: string | null;
      cardHolder: AccountHolder | null;
      cardBrand: string | null;
      inferredAccountType: AccountType;
      purchaseType: string | null;
      isCardless: boolean;
      type: TransactionType;
      confidence: 'high';
    }
  | {
      ok: true;
      kind: 'statement';
      balanceCents: number;
      minimumPaymentCents: number;
      statementDate: string; // YYYY-MM-DD
      paymentDueDate: string; // YYYY-MM-DD
      bankName: string;
      last4: string;
      confidence: 'high';
    }
  | {
      ok: true;
      kind: 'ignored_status';
      bankName: string;
      estado: string;
      discardReason: 'estado_no_aprobado';
    }
  | {
      ok: false;
      reason: string;
      discardReason: MailParseDiscardReason;
      lowConfidence: boolean;
    };

type CanonicalField =
  | 'merchant'
  | 'amount'
  | 'date'
  | 'type'
  | 'status'
  | 'last4'
  | 'statementDate'
  | 'paymentDueDate'
  | 'minimumPayment'
  | 'statementBalance';

const SPANISH_MONTHS: Record<string, string> = {
  ene: '01',
  enero: '01',
  jan: '01',
  january: '01',
  feb: '02',
  febrero: '02',
  february: '02',
  mar: '03',
  marzo: '03',
  march: '03',
  abr: '04',
  abril: '04',
  apr: '04',
  april: '04',
  may: '05',
  mayo: '05',
  jun: '06',
  junio: '06',
  june: '06',
  jul: '07',
  julio: '07',
  july: '07',
  ago: '08',
  agosto: '08',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  septiembre: '09',
  september: '09',
  oct: '10',
  octubre: '10',
  october: '10',
  nov: '11',
  noviembre: '11',
  november: '11',
  dic: '12',
  diciembre: '12',
  dec: '12',
  december: '12',
};

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  uuml: 'ü',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  Ntilde: 'Ñ',
  ordm: 'º',
  deg: '°',
};

export function decodeHtmlEntities(raw: string): string {
  return raw.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return NAMED_HTML_ENTITIES[entity] ?? full;
  });
}

function cleanCellText(rawHtmlOrText: string): string {
  const withoutTags = rawHtmlOrText
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

function normalizeLabelKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[:\-–—*]+$/g, '')
    .replace(/^etiqueta\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchCanonicalLabel(raw: string): CanonicalField | null {
  const norm = normalizeLabelKey(raw);
  if (!norm || norm.length > 52) return null;

  if (
    norm === 'comercio' ||
    norm === 'establecimiento' ||
    norm === 'lugar' ||
    norm === 'descripcion' ||
    norm === 'detalle' ||
    norm === 'beneficiario' ||
    norm === 'negocio' ||
    norm === 'local' ||
    norm === 'lugar donde se retiro el dinero' ||
    norm === 'merchant' ||
    norm === 'merchant name' ||
    norm === 'store' ||
    norm === 'vendor' ||
    norm === 'location' ||
    norm === 'description' ||
    norm === 'payee' ||
    norm === 'where'
  ) {
    return 'merchant';
  }

  if (
    norm === 'monto' ||
    norm === 'valor' ||
    norm === 'importe' ||
    norm === 'total' ||
    norm === 'monto de la transaccion' ||
    norm === 'monto de transaccion' ||
    norm === 'monto comprado' ||
    norm === 'monto de compra' ||
    norm === 'monto del movimiento' ||
    norm === 'amount' ||
    norm === 'total amount' ||
    norm === 'purchase amount' ||
    norm === 'transaction amount' ||
    norm === 'charge amount'
  ) {
    return 'amount';
  }

  if (
    norm === 'fecha' ||
    norm === 'fecha y hora' ||
    norm === 'fecha/hora' ||
    norm === 'fecha de transaccion' ||
    norm === 'fecha de la transaccion' ||
    norm === 'fecha de compra' ||
    norm === 'fecha del movimiento' ||
    norm === 'fecha y hora en la que se retiro el dinero' ||
    norm === 'date' ||
    norm === 'date and time' ||
    norm === 'date & time' ||
    norm === 'date/time' ||
    norm === 'transaction date' ||
    norm === 'purchase date' ||
    norm === 'date of transaction'
  ) {
    return 'date';
  }

  if (
    norm === 'tipo' ||
    norm === 'tipo de la compra' ||
    norm === 'tipo de compra' ||
    norm === 'tipo de transaccion' ||
    norm === 'tipo de movimiento' ||
    norm === 'operacion' ||
    norm === 'type' ||
    norm === 'transaction type' ||
    norm === 'purchase type' ||
    norm === 'operation'
  ) {
    return 'type';
  }

  if (
    norm === 'estado' ||
    norm === 'estatus' ||
    norm === 'status' ||
    norm === 'resultado' ||
    norm === 'estado de la transaccion' ||
    norm === 'transaction status' ||
    norm === 'result'
  ) {
    return 'status';
  }

  if (
    norm === 'tarjeta' ||
    norm === 'numero de tarjeta' ||
    norm === 'no de tarjeta' ||
    norm === 'ultimos 4 digitos' ||
    norm === 'terminacion' ||
    norm === 'tipo de cuenta' ||
    norm === 'card' ||
    norm === 'card number' ||
    norm === 'card ending in' ||
    norm === 'ending in' ||
    norm === 'last 4 digits' ||
    norm === 'account'
  ) {
    return 'last4';
  }

  if (norm === 'fecha de corte' || norm === 'statement date' || norm === 'closing date') {
    return 'statementDate';
  }

  if (
    norm === 'fecha de vencimiento' ||
    norm === 'ultima fecha de pago' ||
    norm === 'fecha limite de pago' ||
    norm === 'payment due date' ||
    norm === 'due date'
  ) {
    return 'paymentDueDate';
  }

  if (
    norm === 'pago minimo' ||
    norm === 'pago minimo dolares' ||
    norm === 'minimum payment' ||
    norm === 'minimum payment due'
  ) {
    return 'minimumPayment';
  }

  if (
    norm === 'pago de contado' ||
    norm === 'pago de contado dolares' ||
    norm === 'saldo de contado' ||
    norm === 'statement balance' ||
    norm === 'new balance'
  ) {
    return 'statementBalance';
  }

  return null;
}

/**
 * Extrae estructura de HTML (tablas como matrices de filas y celdas + líneas)
 * o respaldo a texto plano preservando saltos de línea y filas separadas por "|" o tabulador.
 */
export function extractStructuredEmailContent(params: {
  plainBody?: string;
  htmlBody?: string;
}): StructuredEmailContent {
  const html = (params.htmlBody ?? '').trim();
  const plain = (params.plainBody ?? '').trim();

  const tables: string[][][] = [];
  const lines: string[] = [];

  if (html) {
    const cleanHtml = html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '');

    // Extraer filas <tr> que contengan celdas <td>/<th> directas (sin sub-tablas dentro de la celda)
    const trMatches = cleanHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
    const currentRows: string[][] = [];
    for (const tr of trMatches) {
      const cellMatches = tr.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) ?? [];
      if (cellMatches.length === 0) continue;
      const hasNestedTable = cellMatches.some((cell) => /<table\b/i.test(cell));
      if (hasNestedTable) continue;
      const cells = cellMatches.map((c) => cleanCellText(c)).filter((c) => c.length > 0);
      if (cells.length > 0) {
        currentRows.push(cells);
      }
    }
    if (currentRows.length > 0) {
      tables.push(currentRows);
    }

    const htmlAsLines = cleanHtml
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|tr|li|h[1-6]|section|article|header|footer)>/gi, '\n')
      .replace(/<\/(?:td|th)>/gi, ' | ')
      .replace(/<[^>]+>/g, ' ');

    const decoded = decodeHtmlEntities(htmlAsLines);
    for (const rawLine of decoded.split(/\r?\n/)) {
      const cleaned = rawLine
        .replace(/\s*\|\s*/g, ' | ')
        .replace(/^(?:\|\s*)+|(?:\s*\|)+$/g, '')
        .replace(/[ \t]+/g, ' ')
        .trim();
      if (cleaned) {
        lines.push(cleaned);
      }
    }
  }

  if (plain) {
    const plainRows: string[][] = [];
    for (const rawLine of plain.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      if (trimmed.includes('|')) {
        const cells = trimmed
          .split('|')
          .map((c) => c.replace(/^fila de (?:etiquetas|valores)\s*:\s*/i, '').trim())
          .filter(Boolean);
        if (cells.length >= 2) {
          plainRows.push(cells);
        }
      } else if (trimmed.includes('\t')) {
        const cells = trimmed
          .split(/\t+/)
          .map((c) => c.trim())
          .filter(Boolean);
        if (cells.length >= 2) {
          plainRows.push(cells);
        }
      } else if (/\s{2,}/.test(trimmed)) {
        const cells = trimmed
          .split(/\s{2,}/)
          .map((c) => c.trim())
          .filter(Boolean);
        if (cells.length >= 2) {
          plainRows.push(cells);
        }
      }

      if (!html) {
        lines.push(trimmed.replace(/[ \t]+/g, ' '));
      }
    }
    if (plainRows.length > 0) {
      tables.push(plainRows);
    }
  }

  const fullText = lines.join('\n').trim() || plain;
  return { tables, lines, fullText };
}

function isLikelyHeaderRow(row: readonly string[]): boolean {
  if (row.length < 2) return false;
  const matchedCount = row.filter((cell) => matchCanonicalLabel(cell) !== null).length;
  return matchedCount >= 1 && matchedCount >= Math.ceil(row.length / 2);
}

/**
 * Empareja etiquetas y valores en 3 diseños:
 * 1) "Etiqueta: valor" en la misma línea (o fila de tabla de 2 columnas [Etiqueta, Valor])
 * 2) Etiqueta en una línea y valor en la siguiente
 * 3) Fila de etiquetas seguida de fila de valores en tabla (emparejando por posición de columna)
 */
export function extractCanonicalFieldValues(
  structured: StructuredEmailContent,
): Partial<Record<CanonicalField, string>> {
  const fields: Partial<Record<CanonicalField, string>> = {};
  const setIfEmpty = (key: CanonicalField, value: string): void => {
    const cleaned = value.trim();
    if (!cleaned) return;
    if (!fields[key]) {
      fields[key] = cleaned;
    }
  };

  // 1 y 3) Tablas: filas de encabezado -> fila de valores, o pares [Etiqueta, Valor]
  for (const table of structured.tables) {
    for (let r = 0; r < table.length; r++) {
      const row = table[r];

      // Diseño 3: fila de etiquetas seguida de fila de valores por índice de columna
      if (isLikelyHeaderRow(row) && r + 1 < table.length) {
        const nextRow = table[r + 1];
        if (!isLikelyHeaderRow(nextRow)) {
          for (let c = 0; c < row.length; c++) {
            const key = matchCanonicalLabel(row[c]);
            const val = nextRow[c];
            if (key && val && !matchCanonicalLabel(val)) {
              setIfEmpty(key, val);
            }
          }
          continue;
        }
      }

      // Diseño 1 en tabla: [Etiqueta, Valor] en la misma fila
      if (row.length === 2) {
        const key = matchCanonicalLabel(row[0]);
        if (key && !matchCanonicalLabel(row[1])) {
          setIfEmpty(key, row[1]);
        }
      }

      // Diseño 2 dentro de tabla de 1 columna: [Etiqueta] seguido de [Valor]
      if (row.length === 1 && r + 1 < table.length && table[r + 1].length === 1) {
        const key = matchCanonicalLabel(row[0]);
        const val = table[r + 1][0];
        if (key && val && !matchCanonicalLabel(val)) {
          setIfEmpty(key, val);
        }
      }
    }
  }

  // 1 y 2) Líneas de texto
  const { lines } = structured;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Manejo de formato "Etiqueta: Fecha y hora   Valor: 2026/11/20-05:35:23"
    const explicitLabelVal = /^Etiqueta\s*:\s*(.+?)\s+Valor\s*:\s*(.+)$/i.exec(line);
    if (explicitLabelVal) {
      const key = matchCanonicalLabel(explicitLabelVal[1]);
      if (key) {
        setIfEmpty(key, explicitLabelVal[2]);
        continue;
      }
    }

    // Diseño 1: "Etiqueta: valor" en la misma línea
    const colonMatch = /^([^:]{2,52}):\s*(.+)$/.exec(line);
    if (colonMatch) {
      const key = matchCanonicalLabel(colonMatch[1]);
      if (key) {
        const val = colonMatch[2].trim();
        if (val && !matchCanonicalLabel(val)) {
          setIfEmpty(key, val);
          continue;
        }
      }
    }

    // Diseño 1 sin dos puntos (ej. "Fecha y hora 2026/11/20-05:35:23" o "Pago de contado dólares $ 840.25")
    // Solo si la línea completa NO es ya una etiqueta canónica (como "Fecha de corte" o "Fecha de vencimiento")
    if (!matchCanonicalLabel(line)) {
      const inlineDateLabel =
        /^(?:Fecha\s+y\s+hora|Fecha\s+de\s+transacci[oó]n|Fecha\s+de\s+compra|Fecha)\s+(.+)$/i.exec(
          line,
        );
      if (inlineDateLabel && !matchCanonicalLabel(inlineDateLabel[1])) {
        setIfEmpty('date', inlineDateLabel[1]);
        continue;
      }

      const inlineMinPay = /^Pago\s+m[ií]nimo(?:\s+d[oó]lares)?\s+(\$?\s*[\d,.]+.*)$/i.exec(line);
      if (inlineMinPay) {
        setIfEmpty('minimumPayment', inlineMinPay[1]);
        continue;
      }

      const inlineStmtBal = /^(?:Pago|Saldo)\s+de\s+contado(?:\s+d[oó]lares)?\s+(\$?\s*[\d,.]+.*)$/i.exec(
        line,
      );
      if (inlineStmtBal) {
        setIfEmpty('statementBalance', inlineStmtBal[1]);
        continue;
      }
    }

    // Diseño 2b: bloque de N etiquetas consecutivas seguidas de N valores (ej. tabla HTML convertida a texto plano línea por línea)
    const blockLabels: CanonicalField[] = [];
    let j = i;
    while (j < lines.length) {
      const k = matchCanonicalLabel(lines[j]);
      if (!k) break;
      blockLabels.push(k);
      j += 1;
    }
    if (blockLabels.length >= 2) {
      const valueCount = blockLabels.length;
      let allValuesValid = j + valueCount <= lines.length;
      if (allValuesValid) {
        for (let offset = 0; offset < valueCount; offset++) {
          if (matchCanonicalLabel(lines[j + offset])) {
            allValuesValid = false;
            break;
          }
        }
      }
      if (allValuesValid) {
        for (let offset = 0; offset < valueCount; offset++) {
          setIfEmpty(blockLabels[offset], lines[j + offset]);
        }
        i = j + valueCount - 1;
        continue;
      }
    }

    // Diseño 2: etiqueta en una línea y valor en la siguiente
    const lineKey = matchCanonicalLabel(line);
    if (lineKey && i + 1 < lines.length) {
      const nextLine = lines[i + 1];
      if (!matchCanonicalLabel(nextLine) && !nextLine.includes(' | ')) {
        setIfEmpty(lineKey, nextLine);
      }
    }
  }

  return fields;
}

/**
 * Extrae monto en centavos desde un texto con o sin "$"/"USD", soportando comas de miles y decimales.
 * Nunca confunde horas (05:35:23), fechas (2026/11/20) ni dígitos sueltos de tarjeta (1111).
 */
export function extractAmountCentsFromValue(raw: string): { cents: number; currency: string } | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  // Descartar si parece únicamente fecha u hora
  if (/^\d{2,4}[\/-]\d{2}[\/-]\d{2,4}/.test(cleaned) || /^\d{2}:\d{2}(?::\d{2})?$/.test(cleaned)) {
    return null;
  }

  const currencyMatch = /\b(USD|SVC|CRC|GTQ|HNL|NIO|EUR)\b/i.exec(cleaned);
  const currency = currencyMatch ? currencyMatch[1].toUpperCase() : 'USD';

  // Priorizar número con decimales (ej. 11.00, 1,250.50) o precedido por $/USD
  const decimalMatch =
    /(?:(?:\$|US\$|USD)\s*)?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})\b/.exec(cleaned) ??
    /(?:\$|US\$|USD)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\b/.exec(cleaned);

  if (decimalMatch) {
    const intPart = decimalMatch[1];
    const decPart = (decimalMatch[2] ?? '00').padEnd(2, '0');
    const cents = parseUsdToCents(`${intPart}.${decPart}`);
    if (cents !== null && cents > 0) {
      return { cents, currency };
    }
  }

  // Entero simple cuando proviene explícitamente de un campo "Monto" (evitar 4 dígitos que coinciden con año/last4 salvo que sea un valor corto aislado)
  if (/^\d{1,6}$/.test(cleaned)) {
    const cents = parseUsdToCents(cleaned);
    if (cents !== null && cents > 0) {
      return { cents, currency };
    }
  }

  return null;
}

function extractFallbackAmountFromBody(fullText: string): { cents: number; currency: string } | null {
  // En texto libre sin etiqueta, exigir indicador de moneda ($, USD, US$) o contexto "por X.XX"
  const patterns = [
    /(?:por\s+)?(?:US\$|\$|USD)\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+(?:\.\d{2})?)\b/i,
    /\b(\d{1,3}(?:,\d{3})*\.\d{2})\s*(?:USD|d[oó]lares)\b/i,
  ];
  for (const re of patterns) {
    const m = re.exec(fullText);
    if (m) {
      const parsed = extractAmountCentsFromValue(m[0]);
      if (parsed) return parsed;
    }
  }
  return null;
}

/**
 * Extrae últimos 4 dígitos de tarjeta desde formatos bancarios comunes.
 */
export function extractLast4FromText(text: string): string | null {
  const patterns = [
    /(?:terminada|finalizada|termina)\s+en\s+[*xX•\-\s]*(\d{4})\b/i,
    /(?:card\s+)?ending\s+in\s+[*xX•\-\s#]*(\d{4})\b/i,
    /terminaci[oó]n\s*:?\s*[*xX•\-\s]*(\d{4})\b/i,
    /(?:[úu]ltimos\s+4\s+d[ií]gitos|last\s+4\s+digits)\s*:?\s*[*xX•\-\s]*(\d{4})\b/i,
    /(?:\*{3,}|[xX]{3,}|•{3,}|XX-XXXX-)\s*-?\s*(\d{4})\b/,
    /(?:tarjeta|card)\s+(?:n[º°o]\.?|num(?:ber|ero)?\.?|#)?\s*[\d*xX•\-]+?(\d{4})\b/i,
  ];

  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m[1]) {
      return m[1];
    }
  }
  return null;
}

export function extractCardBrandFromText(text: string): string | null {
  if (/\bMASTERCARD\b|\bMASTER\s+CARD\b/i.test(text)) return 'MASTERCARD';
  if (/\bAMERICAN\s+EXPRESS\b|\bAMEX\b/i.test(text)) return 'AMEX';
  if (/\bVISA\b/i.test(text)) return 'VISA';
  return null;
}

/**
 * Detecta si la tarjeta es adicional. NUNCA extrae ni guarda "a nombre de ...".
 */
export function detectCardHolderFromText(text: string): AccountHolder {
  if (
    /\btarjeta\s+adicional\b|\btarjetahabiente\s+adicional\b|\badicional\s+(?:visa|mastercard|amex|terminada)|\badditional\s+card\b|\bauthorized\s+user\b/i.test(
      text,
    )
  ) {
    return 'adicional';
  }
  return 'propia';
}

export function inferAccountTypeFromText(text: string): AccountType {
  if (/\btarjeta\s+de\s+cr[eé]dito\b|\bcr[eé]dito\b|\bcredit\s+card\b|\bcredit\b/i.test(text)) {
    return 'credito';
  }
  if (/\btarjeta\s+de\s+d[eé]bito\b|\bd[eé]bito\b|\bdebit\s+card\b|\bdebit\b/i.test(text)) {
    return 'debito';
  }
  return 'por_confirmar';
}

function buildIsoSv(
  yyyy: string,
  mm: string,
  dd: string,
  hh = '12',
  min = '00',
  ss = '00',
): string | null {
  const y = Number(yyyy);
  const m = Number(mm);
  const d = Number(dd);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const pad2 = (v: string) => v.padStart(2, '0');
  return `${yyyy}-${pad2(mm)}-${pad2(dd)}T${pad2(hh)}:${pad2(min)}:${pad2(ss)}-06:00`;
}

/**
 * Parsea fechas en formatos bancarios comunes a ISO en hora de El Salvador (UTC-6).
 * Soporta: 2026/11/20-05:35:23, 2026-11-20 05:35, 20/11/2026 05:35:23, 20-11-2026, "28 nov 2026".
 */
export function parseFlexibleDateToElSalvadorIso(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;

  // 1) YYYY/MM/DD-HH:mm:ss o YYYY-MM-DD HH:mm(:ss)?
  const ymd =
    /\b(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:[\sT\-]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\b/.exec(text);
  if (ymd) {
    return buildIsoSv(ymd[1], ymd[2], ymd[3], ymd[4] ?? '12', ymd[5] ?? '00', ymd[6] ?? '00');
  }

  // 2) DD/MM/YYYY o DD-MM-YYYY con hora opcional
  const dmy =
    /\b(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[\s,\-]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\b/.exec(text);
  if (dmy) {
    return buildIsoSv(dmy[3], dmy[2], dmy[1], dmy[4] ?? '12', dmy[5] ?? '00', dmy[6] ?? '00');
  }

  // 3) "28 nov 2026" o "28 de noviembre de 2026" con hora opcional
  const textual =
    /\b(\d{1,2})\s+(?:de\s+)?([a-záéíóú]+)\.?\s+(?:de\s+)?(\d{4})(?:[\s,\-]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\b/i.exec(
      text,
    );
  if (textual) {
    const monthKey = textual[2]
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const mm = SPANISH_MONTHS[monthKey];
    if (mm) {
      return buildIsoSv(
        textual[3],
        mm,
        textual[1],
        textual[4] ?? '12',
        textual[5] ?? '00',
        textual[6] ?? '00',
      );
    }
  }

  // 4) "Nov 28, 2026" o "November 28, 2026" con hora opcional (inglés)
  const textualEn =
    /\b([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?:[\s,\-]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\b/i.exec(
      text,
    );
  if (textualEn) {
    const monthKey = textualEn[1].toLowerCase();
    const mm = SPANISH_MONTHS[monthKey];
    if (mm) {
      return buildIsoSv(
        textualEn[3],
        mm,
        textualEn[2],
        textualEn[4] ?? '12',
        textualEn[5] ?? '00',
        textualEn[6] ?? '00',
      );
    }
  }

  return null;
}

function classifyStatus(
  statusField: string | undefined,
  fullText: string,
): { approved: boolean; rawStatus: string } {
  const nonApprovedRe =
    /\b(rechazad[oa]|declinad[oa]|denegad[oa]|reverso|revertid[oa]|devoluci[oó]n|anulad[oa]|cancelad[oa]|fallid[oa]|no\s+aprobad[oa]|pendiente|declined|denied|rejected|reversed|reversal|refunded|voided|cancel(?:ed|led)|failed|not\s+approved|pending)\b/i;

  if (statusField) {
    const trimmed = statusField.trim();
    if (nonApprovedRe.test(trimmed)) {
      return { approved: false, rawStatus: trimmed };
    }
    if (
      /\b(aprobad[oa]|autorizad[oa]|exitos[oa]|completad[oa]|confirmad[oa]|aplicad[oa]|approved|authorized|successful|completed|confirmed|posted)\b/i.test(
        trimmed,
      )
    ) {
      return { approved: true, rawStatus: trimmed };
    }
    // Estado desconocido explícito -> tratar como no aprobado por seguridad
    return { approved: false, rawStatus: trimmed };
  }

  // Sin campo de estado: verificar si el cuerpo indica explícitamente rechazo/reverso/devolución
  const bodyReject =
    /(?:transacci[oó]n|compra|operaci[oó]n|cargo|pago|estado|transaction|purchase|charge|payment|status)\s+(?:fue\s+|was\s+)?(rechazad[oa]|declinad[oa]|denegad[oa]|revertid[oa]|anulad[oa]|fallid[oa]|declined|denied|rejected|reversed|failed|voided)|\b(reverso\s+de|devoluci[oó]n\s+de|refund\s+for)\b/i.exec(
      fullText,
    );
  if (bodyReject) {
    return { approved: false, rawStatus: (bodyReject[1] ?? bodyReject[2] ?? 'Rechazada').trim() };
  }

  return { approved: true, rawStatus: 'Aprobada' };
}

function inferTransactionType(
  typeField: string | undefined,
  fullText: string,
): { type: TransactionType; isCardless: boolean } {
  const combined = `${typeField ?? ''} ${fullText}`;
  if (/retiro\s+sin\s+tarjeta|cardless\s+withdrawal/i.test(combined)) {
    return { type: 'retiro', isCardless: true };
  }
  if (/\b(?:atm\s+)?withdrawal\b/i.test(combined)) {
    return { type: 'retiro', isCardless: false };
  }
  if (/\bwire\s+transfer\b|\btransfer\s+sent\b|\boutgoing\s+transfer\b/i.test(combined)) {
    return { type: 'transferencia_enviada', isCardless: false };
  }
  if (/\bdeposit\b/i.test(combined)) {
    return { type: 'deposito', isCardless: false };
  }
  if (/\bbill\s+payment\b|\bservice\s+payment\b/i.test(combined)) {
    return { type: 'pago_servicio', isCardless: false };
  }
  if (/\bretiro\b|\bcajero\b|\batm\b/i.test(combined)) {
    return { type: 'retiro', isCardless: false };
  }
  if (/\btransferencia\s+recibida\b|\bcr[eé]dito\s+recibido\b|\babono\s+recibido\b/i.test(combined)) {
    return { type: 'transferencia_recibida', isCardless: false };
  }
  if (/\btransferencia\b/i.test(combined)) {
    return { type: 'transferencia_enviada', isCardless: false };
  }
  if (/\bpago\s+de\s+servicio\b|\bpago\s+realizado\b|\bpago\s+exitoso\b/i.test(combined)) {
    return { type: 'pago_servicio', isCardless: false };
  }
  return { type: 'compra', isCardless: false };
}

function extractNarrativeMerchant(fullText: string): string | null {
  // Patrón narrativo común: "... por USD 15.00 en COMERCIO X el día 2026-03-14 ..."
  const m =
    /\bpor\s+(?:USD|US\$|\$)\s*[\d,.]+\s+en\s+(.+?)\s+(?:el\s+d[ií]a|el\s+\d{1,2}[\/-]|\d{4}[\/-]\d{2}[\/-]\d{2}|con\s+fecha)/i.exec(
      fullText,
    );
  if (m && m[1]) {
    // Nunca conservar "a nombre de ..." si apareciera por error
    const cleaned = m[1].replace(/\ba\s+nombre\s+de\b[\s\S]*$/i, '').trim();
    if (cleaned.length >= 2) return cleaned;
  }
  return null;
}

function sanitizeMerchant(raw: string): string {
  return raw
    .replace(/\ba\s+nombre\s+de\b[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ============================================================================
// Motor de plantillas aprendidas (Modo "Enséñame" — 100 % local)
// ============================================================================

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function applyTemplateRule(
  structured: StructuredEmailContent,
  rule: BankTemplateFieldRule | undefined,
): string | null {
  if (!rule) return null;

  if (rule.mode === 'table_column') {
    for (const table of structured.tables) {
      if (rule.headerLabel) {
        const targetNorm = normalizeLabelKey(rule.headerLabel);
        for (let r = 0; r < table.length - 1; r++) {
          const idx = table[r].findIndex((cell) => normalizeLabelKey(cell) === targetNorm);
          if (idx >= 0 && table[r + 1][idx]) {
            return table[r + 1][idx].trim();
          }
        }
      }
      if (typeof rule.colIndex === 'number' && rule.colIndex >= 0) {
        for (let r = 1; r < table.length; r++) {
          if (table[r][rule.colIndex]) {
            return table[r][rule.colIndex].trim();
          }
        }
      }
    }
    return null;
  }

  // Modo context (beforeText / afterText)
  const before = (rule.beforeText ?? '').trim();
  const after = (rule.afterText ?? '').trim();
  if (!before && !after) return null;

  for (const line of structured.lines) {
    if (before && after) {
      const re = new RegExp(`${escapeRegex(before)}\\s*(.+?)\\s*${escapeRegex(after)}`, 'i');
      const m = re.exec(line);
      if (m?.[1]?.trim()) return m[1].trim();
    } else if (before) {
      const re = new RegExp(`${escapeRegex(before)}\\s*(.+)$`, 'i');
      const m = re.exec(line);
      if (m?.[1]?.trim()) return m[1].trim();
    } else if (after) {
      const re = new RegExp(`^(.+?)\\s*${escapeRegex(after)}`, 'i');
      const m = re.exec(line);
      if (m?.[1]?.trim()) return m[1].trim();
    }
  }

  // Si beforeText es una línea entera (etiqueta arriba, valor abajo)
  if (before && !after) {
    const beforeNorm = normalizeLabelKey(before);
    for (let i = 0; i < structured.lines.length - 1; i++) {
      if (normalizeLabelKey(structured.lines[i]) === beforeNorm) {
        return structured.lines[i + 1].trim();
      }
    }
  }

  return null;
}

/**
 * Extrae fragmentos tocables de un correo (celdas de tabla y segmentos de líneas)
 * únicamente en memoria para el modo "Enséñame".
 */
export function buildSelectableTokensForTeachMode(
  structured: StructuredEmailContent,
): EmailSelectableToken[] {
  const tokens: EmailSelectableToken[] = [];
  const seenText = new Set<string>();
  let seq = 0;

  // 1) Celdas de tablas (prioridad: conservan relación con su columna/encabezado)
  for (const table of structured.tables) {
    for (let r = 0; r < table.length; r++) {
      const row = table[r];
      const prevRow = r > 0 ? table[r - 1] : null;
      for (let c = 0; c < row.length; c++) {
        const text = row[c].trim();
        if (!text || text.length > 90) continue;
        // Omitir etiquetas obvias que no son valores
        if (matchCanonicalLabel(text)) continue;
        const headerLabel = prevRow?.[c] && prevRow[c].length <= 45 ? prevRow[c] : undefined;
        const dedupeKey = `t:${headerLabel ?? ''}:${text}`;
        if (seenText.has(dedupeKey)) continue;
        seenText.add(dedupeKey);
        tokens.push({
          id: `tok_${++seq}`,
          text,
          mode: 'table_column',
          headerLabel,
          colIndex: c,
        });
      }
    }
  }

  // 2) Líneas con separador ("Etiqueta: valor", "Etiqueta -> valor", "Etiqueta = valor") o líneas individuales
  for (let i = 0; i < structured.lines.length; i++) {
    const line = structured.lines[i];
    if (line.length > 140) continue;

    const sepMatch = /^([^:=\->]{2,42}(?::|->|=))\s*(.+)$/.exec(line);
    if (sepMatch) {
      const val = sepMatch[2].trim();
      if (val && !seenText.has(`l:${val}`)) {
        seenText.add(`l:${val}`);
        tokens.push({
          id: `tok_${++seq}`,
          text: val,
          mode: 'context',
          beforeText: sepMatch[1].trim(),
        });
      }
      continue;
    }

    if (matchCanonicalLabel(line)) continue;
    const prevLine = i > 0 && structured.lines[i - 1].length <= 42 ? structured.lines[i - 1] : undefined;
    if (!seenText.has(`l:${line}`)) {
      seenText.add(`l:${line}`);
      tokens.push({
        id: `tok_${++seq}`,
        text: line,
        mode: 'context',
        beforeText: prevLine,
      });
    }
  }

  return tokens.slice(0, 60);
}

/**
 * Deriva una plantilla estructural local a partir de los tokens tocados por el usuario.
 * Guarda únicamente etiquetas/posiciones de columna, nunca datos sensibles.
 */
export function deriveBankTemplateFromSelections(params: {
  amount?: EmailSelectableToken | null;
  merchant?: EmailSelectableToken | null;
  date?: EmailSelectableToken | null;
  last4?: EmailSelectableToken | null;
  updatedAt: string;
}): BankLearnedTemplate {
  const toRule = (tok?: EmailSelectableToken | null): BankTemplateFieldRule | undefined => {
    if (!tok) return undefined;
    if (tok.mode === 'table_column') {
      return {
        mode: 'table_column',
        headerLabel: tok.headerLabel,
        colIndex: tok.colIndex,
      };
    }
    return {
      mode: 'context',
      beforeText: tok.beforeText,
      afterText: tok.afterText,
    };
  };

  return {
    version: 1,
    amount: toRule(params.amount),
    merchant: toRule(params.merchant),
    date: toRule(params.date),
    last4: toRule(params.last4),
    updatedAt: params.updatedAt,
  };
}

// ============================================================================
// Lector genérico principal (sin código específico por banco)
// ============================================================================

export function parseGenericBankEmail(input: GenericParseInput): GenericBankParseResult {
  const structured = extractStructuredEmailContent({
    plainBody: input.plainBody,
    htmlBody: input.htmlBody,
  });

  if (!structured.fullText) {
    return {
      ok: false,
      reason: 'Correo sin texto legible',
      discardReason: 'baja_confianza',
      lowConfidence: true,
    };
  }

  const fields = extractCanonicalFieldValues(structured);
  const template = input.learnedTemplate ?? null;

  // 1) Intentar estado de cuenta genérico primero (Fecha de corte + Pago de contado + últimos 4)
  if (fields.statementDate && fields.statementBalance) {
    const stmtDateIso = parseFlexibleDateToElSalvadorIso(fields.statementDate)?.slice(0, 10) ?? null;
    const dueDateIso = fields.paymentDueDate
      ? (parseFlexibleDateToElSalvadorIso(fields.paymentDueDate)?.slice(0, 10) ?? null)
      : null;
    const balanceParsed = extractAmountCentsFromValue(fields.statementBalance);
    const minParsed = fields.minimumPayment
      ? extractAmountCentsFromValue(fields.minimumPayment)
      : { cents: 0, currency: 'USD' };
    const stmtLast4 =
      extractLast4FromText(fields.last4 ?? '') ?? extractLast4FromText(structured.fullText);

    if (stmtDateIso && balanceParsed && stmtLast4) {
      return {
        ok: true,
        kind: 'statement',
        balanceCents: balanceParsed.cents,
        minimumPaymentCents: minParsed?.cents ?? 0,
        statementDate: stmtDateIso,
        paymentDueDate: dueDateIso ?? stmtDateIso,
        bankName: input.bankName,
        last4: stmtLast4,
        confidence: 'high',
      };
    }
  }

  // 2) Verificar estado de la transacción (Rechazada / Declinada / Reverso / Devolución -> NO registrar gasto)
  const statusCheck = classifyStatus(fields.status, structured.fullText);
  if (!statusCheck.approved) {
    return {
      ok: true,
      kind: 'ignored_status',
      bankName: input.bankName,
      estado: statusCheck.rawStatus,
      discardReason: 'estado_no_aprobado',
    };
  }

  // 3) Extraer campos clave combinando lector genérico + plantilla aprendida del banco
  const tplAmountRaw = applyTemplateRule(structured, template?.amount);
  const tplMerchantRaw = applyTemplateRule(structured, template?.merchant);
  const tplDateRaw = applyTemplateRule(structured, template?.date);
  const tplLast4Raw = applyTemplateRule(structured, template?.last4);

  const amountSource = tplAmountRaw ?? fields.amount;
  const amountParsed =
    (amountSource ? extractAmountCentsFromValue(amountSource) : null) ??
    extractFallbackAmountFromBody(structured.fullText);

  if (!amountParsed) {
    return {
      ok: false,
      reason: 'No se encontró un monto válido en el correo',
      discardReason: 'sin_monto',
      lowConfidence: true,
    };
  }

  const rawMerchant =
    tplMerchantRaw ?? fields.merchant ?? extractNarrativeMerchant(structured.fullText) ?? '';
  const merchant = sanitizeMerchant(rawMerchant);

  const rawLast4Source = tplLast4Raw ?? fields.last4 ?? '';
  const last4 =
    extractLast4FromText(rawLast4Source) ??
    (/^\d{4}$/.test(rawLast4Source.trim()) ? rawLast4Source.trim() : null) ??
    extractLast4FromText(structured.fullText);

  const rawDateSource = tplDateRaw ?? fields.date;
  const parsedDateIso =
    (rawDateSource ? parseFlexibleDateToElSalvadorIso(rawDateSource) : null) ??
    parseFlexibleDateToElSalvadorIso(structured.fullText);

  if (!parsedDateIso) {
    return {
      ok: false,
      reason: 'No se encontró una fecha válida en el correo',
      discardReason: 'sin_fecha',
      lowConfidence: true,
    };
  }

  const { type, isCardless } = inferTransactionType(fields.type, structured.fullText);

  // Confianza aceptable: monto + (comercio o últimos 4) + fecha
  if (!merchant && !last4) {
    return {
      ok: false,
      reason: 'No se encontró comercio ni últimos 4 dígitos en el correo',
      discardReason: 'sin_comercio',
      lowConfidence: true,
    };
  }

  const cardBrand = isCardless ? null : extractCardBrandFromText(structured.fullText);
  const cardHolder = isCardless ? null : detectCardHolderFromText(structured.fullText);
  const inferredAccountType = isCardless
    ? 'efectivo'
    : inferAccountTypeFromText(structured.fullText);

  return {
    ok: true,
    kind: 'transaction',
    amountCents: amountParsed.cents,
    currency: amountParsed.currency,
    occurredAt: parsedDateIso,
    merchant: merchant || (isCardless ? `Retiro · ${input.bankName}` : input.bankName),
    bankName: input.bankName,
    last4: isCardless ? null : last4,
    cardHolder,
    cardBrand,
    inferredAccountType,
    purchaseType: fields.type?.trim() ?? null,
    isCardless,
    type,
    confidence: 'high',
  };
}
