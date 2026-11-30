import type { GenericBankParseResult } from './genericEmailParser';
import type { IgnoreRule, IgnoreRuleKind, IgnoreRuleType } from './types';

const PROMO_KEYWORDS = [
  'off',
  'descuento',
  'descuentos',
  'multipuntos',
  'puntos',
  'cyber',
  'promo',
  'promocion',
  'promociones',
  'oferta',
  'ofertas',
  'cashback',
  'black friday',
  'cuotas sin intereses',
  'tasa cero',
  'beneficio',
  'beneficios',
  'sorteo',
  'gana',
  'discount',
  'deal',
  'deals',
  'rewards',
  'sale',
  'coupon',
  'cash back',
  'points',
];

const LOGIN_KEYWORDS = [
  'inicio de sesion',
  'iniciaste sesion',
  'nuevo inicio',
  'ingreso a tu banca',
  'acceso a tu cuenta',
  'sign in',
  'signed in',
  'new sign in',
  'new login',
  'login alert',
  'log in',
  'dispositivo nuevo',
  'new device',
];

const SECURITY_KEYWORDS = [
  'codigo de verificacion',
  'codigo temporal',
  'codigo de seguridad',
  'verificacion',
  'contrasena',
  'clave dinamica',
  'token',
  'alerta de seguridad',
  'verification code',
  'one time code',
  'otp',
  'password',
  'security alert',
  'two factor',
  '2fa',
];

const STOPWORDS = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'en', 'con', 'por', 'para', 'tu', 'tus', 'su', 'sus',
  'un', 'una', 'unos', 'unas', 'y', 'o', 'a', 'al', 'es', 'se', 'que', 'ha', 'han', 'fue', 'hoy',
  'the', 'and', 'for', 'with', 'your', 'you', 'has', 'have', 'from', 'new', 'on', 'at', 'in', 'to', 'of', 'a', 'an',
]);

/**
 * Normaliza un asunto de correo para crear o comparar patrones locales:
 * minúsculas, sin tildes, sin emojis, sin porcentajes, sin montos/números/fechas y sin espacios extra.
 */
export function normalizeEmailSubjectForRule(subject: string): string {
  return subject
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // Remover porcentajes y montos (ej. "45%", "$25.00")
    .replace(/\b\d+(?:[.,]\d+)?\s*%/g, ' ')
    .replace(/(?:\$|usd|us\$)\s*\d+(?:[.,]\d+)*/g, ' ')
    // Remover fechas y números sueltos
    .replace(/\b\d{1,4}[\/-]\d{1,2}[\/-]\d{1,4}\b/g, ' ')
    .replace(/\b\d+\b/g, ' ')
    // Remover emojis y puntuación conservando solo letras y espacios
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSenderDomain(senderAddress: string): string {
  const clean = senderAddress.trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx >= 0) {
    return clean.slice(atIdx + 1).replace(/[>\s]+$/g, '');
  }
  return clean.replace(/^@+/, '');
}

export function extractSignificantKeywords(normalizedSubject: string): string[] {
  const words = normalizedSubject
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const unique = [...new Set(words)];
  return unique.slice(0, 8);
}

function hasAnyPhrase(normalizedText: string, phrases: readonly string[]): boolean {
  for (const phrase of phrases) {
    const re = new RegExp(`(?:^|\\s)${phrase.replace(/\s+/g, '\\s+')}(?:\\s|$)`, 'i');
    if (re.test(normalizedText)) {
      return true;
    }
  }
  return false;
}

/**
 * Determina si un correo fue reconocido con alta confianza como una compra aprobada
 * (monto > 0 + últimos 4 + fecha + estado aprobado).
 * Las reglas de ignorado NUNCA deben ocultar silenciosamente una compra así.
 */
export function isHighConfidenceApprovedPurchase(
  parseResult: GenericBankParseResult | null | undefined,
): boolean {
  if (!parseResult || !parseResult.ok || parseResult.kind !== 'transaction') {
    return false;
  }
  return (
    parseResult.confidence === 'high' &&
    parseResult.amountCents > 0 &&
    Boolean(parseResult.last4) &&
    Boolean(parseResult.occurredAt)
  );
}

/**
 * Pre-clasificación automática en memoria (ES + EN) para correos que NO son cargos.
 * Si el correo es una compra aprobada de alta confianza, nunca lo marca como no-cargo.
 */
export function autoClassifyNonChargeEmail(input: {
  subject: string;
  plainBody?: string;
  htmlBody?: string;
  isApprovedPurchase?: boolean;
}): { suggestedNotCharge: boolean; type: IgnoreRuleType | null } {
  if (input.isApprovedPurchase) {
    return { suggestedNotCharge: false, type: null };
  }

  const normSubject = normalizeEmailSubjectForRule(input.subject);
  const rawSubjectLower = input.subject.toLowerCase();
  const sampleBody = (input.plainBody || '').slice(0, 400);
  const normBody = normalizeEmailSubjectForRule(sampleBody);
  const combined = `${normSubject} ${normBody}`.trim();

  // Promociones: "% OFF", "MultiPuntos", "Cyber", "descuento", etc.
  if (/\d+\s*%\s*off\b/i.test(rawSubjectLower) || hasAnyPhrase(normSubject, PROMO_KEYWORDS)) {
    return { suggestedNotCharge: true, type: 'promo' };
  }

  // Inicios de sesión
  if (hasAnyPhrase(normSubject, LOGIN_KEYWORDS) || hasAnyPhrase(combined, LOGIN_KEYWORDS)) {
    return { suggestedNotCharge: true, type: 'login' };
  }

  // Seguridad / códigos de verificación
  if (hasAnyPhrase(normSubject, SECURITY_KEYWORDS) || hasAnyPhrase(combined, SECURITY_KEYWORDS)) {
    return { suggestedNotCharge: true, type: 'security' };
  }

  // Promoción en el cuerpo sin monto aprobado
  if (hasAnyPhrase(normBody, PROMO_KEYWORDS)) {
    return { suggestedNotCharge: true, type: 'promo' };
  }

  return { suggestedNotCharge: false, type: null };
}

export interface IgnoreRuleMatchOutcome {
  matched: boolean;
  rule: IgnoreRule | null;
  /** true cuando la regla coincide pero el correo parece una compra real aprobada -> pedir confirmación */
  requiresConfirmation: boolean;
}

function doesEmailMatchSingleRule(
  email: { id?: string; subject: string; senderAddress: string },
  rule: IgnoreRule,
): boolean {
  if (email.id && rule.explicitMessageIds?.includes(email.id)) {
    return true;
  }

  const emailDomain = extractSenderDomain(email.senderAddress);
  const ruleDomain = rule.matcher.senderDomain.trim().toLowerCase();
  if (ruleDomain && emailDomain && emailDomain !== ruleDomain && !emailDomain.endsWith(`.${ruleDomain}`)) {
    return false;
  }

  const normSubject = normalizeEmailSubjectForRule(email.subject);
  const pattern = rule.matcher.subjectPattern.trim();

  if (pattern && normSubject) {
    if (normSubject === pattern) return true;
    if (pattern.length >= 6 && normSubject.includes(pattern)) return true;
    if (normSubject.length >= 6 && pattern.includes(normSubject)) return true;
  }

  // Coincidencia por tipo promo/login/security + palabras clave de la regla
  const keywords = rule.matcher.keywords.filter(Boolean);
  if (keywords.length > 0 && normSubject) {
    const emailWords = new Set(normSubject.split(/\s+/));
    // Palabras promocionales fuertes como "off", "multipuntos", "cyber", "descuento"
    const strongPromoTokens = ['off', 'multipuntos', 'cyber', 'descuento', 'promo', 'promocion', 'oferta', 'cashback', 'discount', 'rewards'];
    if (
      rule.type === 'promo' &&
      keywords.some((kw) => strongPromoTokens.includes(kw) && emailWords.has(kw))
    ) {
      return true;
    }

    const strongLoginTokens = ['sesion', 'verificacion', 'contrasena', 'login', 'password', 'dispositivo', 'otp', 'codigo'];
    if (
      (rule.type === 'login' || rule.type === 'security') &&
      keywords.some((kw) => strongLoginTokens.includes(kw) && emailWords.has(kw))
    ) {
      return true;
    }

    const overlap = keywords.filter((kw) => emailWords.has(kw));
    const minRequired = keywords.length === 1 ? 1 : Math.min(2, keywords.length);
    if (overlap.length >= minRequired) {
      return true;
    }
  }

  return false;
}

/**
 * Evalúa si un correo coincide con alguna regla local de ignorado del banco.
 * Guardia de seguridad: si `isApprovedPurchase` es true, marca `requiresConfirmation: true`
 * para que NUNCA se oculte silenciosamente una compra real.
 */
export function matchIgnoreRules(
  email: {
    id?: string;
    bankId: string;
    subject: string;
    senderAddress: string;
    isApprovedPurchase: boolean;
  },
  rules: readonly IgnoreRule[],
): IgnoreRuleMatchOutcome {
  const bankRules = rules.filter((r) => r.bankId === email.bankId);
  for (const rule of bankRules) {
    if (doesEmailMatchSingleRule(email, rule)) {
      return {
        matched: true,
        rule,
        requiresConfirmation: email.isApprovedPurchase,
      };
    }
  }
  return { matched: false, rule: null, requiresConfirmation: false };
}

/**
 * Crea una regla local de ignorado a partir de 1 o más correos seleccionados.
 */
export function buildIgnoreRuleFromEmails(params: {
  id: string;
  bankId: string;
  kind: IgnoreRuleKind;
  type: IgnoreRuleType;
  emails: ReadonlyArray<{ id: string; subject: string; senderAddress: string }>;
  applyToSimilar: boolean;
  createdAt: string;
}): IgnoreRule {
  const primary = params.emails[0];
  const senderDomain = primary ? extractSenderDomain(primary.senderAddress) : '';
  const normSubjects = params.emails.map((e) => normalizeEmailSubjectForRule(e.subject)).filter(Boolean);

  let subjectPattern = '';
  let keywords: string[] = [];

  if (params.applyToSimilar && normSubjects.length > 0) {
    // Si hay varios asuntos, encontrar tokens comunes; si no, unir las palabras clave clave
    const tokenSets = normSubjects.map((s) => extractSignificantKeywords(s));
    const firstTokens = tokenSets[0] ?? [];
    const commonTokens =
      tokenSets.length > 1
        ? firstTokens.filter((tok) => tokenSets.slice(1).every((set) => set.includes(tok)))
        : firstTokens;

    keywords =
      commonTokens.length > 0
        ? commonTokens
        : [...new Set(tokenSets.flat())].slice(0, 6);

    subjectPattern =
      normSubjects.length === 1
        ? normSubjects[0]
        : commonTokens.join(' ');
  }

  return {
    id: params.id,
    bankId: params.bankId,
    kind: params.kind,
    type: params.type,
    matcher: {
      subjectPattern,
      keywords,
      senderDomain,
    },
    explicitMessageIds: params.emails.map((e) => e.id),
    createdAt: params.createdAt,
    matchedCount: params.emails.length,
  };
}

/**
 * Encuentra correos parecidos dentro de la lista de muestras (para el botón "Parecidos"
 * y la casilla "Aplicar a correos parecidos (N)").
 */
export function findSimilarSampleIds<
  T extends { id: string; subject: string; senderAddress?: string; isApprovedPurchase?: boolean },
>(seedSamples: readonly T[], allSamples: readonly T[]): string[] {
  if (seedSamples.length === 0) return [];

  const seedIds = new Set(seedSamples.map((s) => s.id));
  const seedMeta = seedSamples.map((s) => {
    const norm = normalizeEmailSubjectForRule(s.subject);
    const words = extractSignificantKeywords(norm);
    const auto = autoClassifyNonChargeEmail({
      subject: s.subject,
      isApprovedPurchase: s.isApprovedPurchase,
    });
    return { norm, words, autoType: auto.type };
  });

  const matchedIds = new Set<string>(seedIds);

  for (const candidate of allSamples) {
    if (matchedIds.has(candidate.id)) continue;
    // Nunca sugerir automáticamente una compra real aprobada como parecida a spam/promo
    if (candidate.isApprovedPurchase) continue;

    const candNorm = normalizeEmailSubjectForRule(candidate.subject);
    const candWords = new Set(extractSignificantKeywords(candNorm));
    const candAuto = autoClassifyNonChargeEmail({
      subject: candidate.subject,
      isApprovedPurchase: candidate.isApprovedPurchase,
    });

    for (const seed of seedMeta) {
      if (seed.norm && candNorm && (seed.norm === candNorm || candNorm.includes(seed.norm) || seed.norm.includes(candNorm))) {
        matchedIds.add(candidate.id);
        break;
      }
      if (seed.autoType && candAuto.type && seed.autoType === candAuto.type) {
        matchedIds.add(candidate.id);
        break;
      }
      const overlap = seed.words.filter((w) => candWords.has(w));
      if (overlap.length >= 2 || (overlap.length === 1 && ['off', 'multipuntos', 'cyber', 'descuento', 'sesion', 'verificacion'].includes(overlap[0]))) {
        matchedIds.add(candidate.id);
        break;
      }
    }
  }

  return [...matchedIds];
}
