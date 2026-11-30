/**
 * Oculta datos sensibles antes de enviar un aviso de muestra en Comentarios:
 * - Cualquier dirección de correo electrónico
 * - Cualquier secuencia de 6 o más dígitos (incluyendo números con espacios o guiones)
 */

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const LONG_DIGITS_PATTERN = /\b\d[\d\s-]{4,}\d\b|\d{6,}/g;

export function redactSensitiveNotice(raw: string): string {
  const withoutEmails = raw.replace(EMAIL_PATTERN, '[CORREO OCULTO]');
  return withoutEmails.replace(LONG_DIGITS_PATTERN, (match) => {
    const digitCount = match.replace(/\D/g, '').length;
    return digitCount >= 6 ? '[NÚMERO OCULTO]' : match;
  });
}

export function validateFeedbackMessage(raw: string): { ok: boolean; error?: string } {
  const trimmed = raw.trim();
  if (trimmed.length < 10) {
    return { ok: false, error: 'Escribe al menos 10 caracteres en tu comentario.' };
  }
  return { ok: true };
}
