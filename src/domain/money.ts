/**
 * Aritmética pura en centavos enteros (USD).
 * Nunca utiliza operaciones de punto flotante sobre montos monetarios.
 */

export function assertCents(value: number, label = 'monto'): void {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`El ${label} debe ser un entero seguro en centavos.`);
  }
}

export function addCents(...values: number[]): number {
  let total = 0;
  for (const v of values) {
    assertCents(v);
    total += v;
    assertCents(total, 'resultado');
  }
  return total;
}

export function subtractCents(minuend: number, subtrahend: number): number {
  assertCents(minuend);
  assertCents(subtrahend);
  const result = minuend - subtrahend;
  assertCents(result, 'resultado');
  return result;
}

export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const v of values) {
    assertCents(v);
    total += v;
  }
  assertCents(total, 'suma');
  return total;
}

/**
 * Convierte una cadena ingresada por el usuario (ej. "12.50", "$1,234.5", ".99")
 * a centavos enteros sin usar floats. Devuelve null si el formato es inválido.
 */
export function parseUsdToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/\$/g, '').replace(/,/g, '').replace(/\s+/g, '');
  if (cleaned === '' || cleaned === '.' || cleaned === '-' || cleaned === '-.') {
    return null;
  }

  let negative = false;
  let unsigned = cleaned;
  if (unsigned.startsWith('-')) {
    negative = true;
    unsigned = unsigned.slice(1);
  } else if (unsigned.startsWith('+')) {
    unsigned = unsigned.slice(1);
  }

  if (!/^\d*(\.\d{0,2})?$/.test(unsigned)) {
    return null;
  }

  const [wholePartRaw = '0', fracPartRaw = ''] = unsigned.split('.');
  const wholePart = wholePartRaw === '' ? '0' : wholePartRaw;
  const paddedFrac = fracPartRaw.padEnd(2, '0');

  if (wholePart.length > 11) {
    return null;
  }

  const dollars = Number.parseInt(wholePart, 10);
  const cents = Number.parseInt(paddedFrac, 10);
  if (!Number.isSafeInteger(dollars) || !Number.isSafeInteger(cents)) {
    return null;
  }

  const total = dollars * 100 + cents;
  if (!Number.isSafeInteger(total)) {
    return null;
  }

  if (total === 0) {
    return 0;
  }

  return negative ? -total : total;
}

/**
 * Formatea centavos enteros a USD (ej. 123456 -> "$1,234.56", -50 -> "-$0.50").
 */
export function formatCentsToUsd(
  cents: number,
  options?: { showPlus?: boolean; symbol?: boolean },
): string {
  assertCents(cents);
  const showSymbol = options?.symbol ?? true;
  const showPlus = options?.showPlus ?? false;

  const isNegative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;

  const dollarsStr = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const centsStr = remainder.toString().padStart(2, '0');

  const sign = isNegative ? '-' : showPlus && cents > 0 ? '+' : '';
  const prefix = showSymbol ? '$' : '';
  return `${sign}${prefix}${dollarsStr}.${centsStr}`;
}

/**
 * Formatea centavos como cadena editable sin símbolo ni comas (ej. 1250 -> "12.50").
 */
export function formatCentsToPlainDecimal(cents: number): string {
  assertCents(cents);
  const isNegative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  return `${isNegative ? '-' : ''}${dollars}.${remainder.toString().padStart(2, '0')}`;
}

/**
 * Calcula porcentaje entero redondeado usando enteros (ej. 80 de 100 -> 80).
 */
export function calculatePercent(partCents: number, totalCents: number): number {
  assertCents(partCents);
  assertCents(totalCents);
  if (totalCents <= 0) {
    return 0;
  }
  if (partCents <= 0) {
    return 0;
  }
  return Math.round((partCents * 100) / totalCents);
}
