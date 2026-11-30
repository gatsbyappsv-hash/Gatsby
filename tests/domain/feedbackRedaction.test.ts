import { describe, expect, it } from 'vitest';
import {
  redactSensitiveNotice,
  validateFeedbackMessage,
} from '../../src/domain/feedbackRedaction';

describe('feedbackRedaction', () => {
  it('oculta correos electrónicos y secuencias de 6 o más dígitos', () => {
    const raw =
      'Aviso enviado a cliente@dominio.test por tarjeta 4111-2222-3333-4444 cuenta 987654321 terminación 4444 por $12.50';
    const redacted = redactSensitiveNotice(raw);

    expect(redacted).not.toContain('cliente@dominio.test');
    expect(redacted).not.toContain('4111-2222-3333-4444');
    expect(redacted).not.toContain('987654321');
    expect(redacted).toContain('[CORREO OCULTO]');
    expect(redacted).toContain('[NÚMERO OCULTO]');
    // Los 4 dígitos cortos y montos pequeños se conservan para diagnóstico
    expect(redacted).toContain('4444');
    expect(redacted).toContain('$12.50');
  });

  it('exige mínimo 10 caracteres en el mensaje de comentario', () => {
    expect(validateFeedbackMessage('corto').ok).toBe(false);
    expect(validateFeedbackMessage('   123456789   ').ok).toBe(false);
    expect(validateFeedbackMessage('Este es un comentario válido').ok).toBe(true);
  });
});
