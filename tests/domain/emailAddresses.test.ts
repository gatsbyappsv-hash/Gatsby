import { describe, expect, it } from 'vitest';
import {
  isValidEmailAddress,
  normalizeEmailAddress,
  validateNewEmailAddress,
} from '../../src/domain/emailAddresses';
import type { EmailAccount } from '../../src/domain/types';

function makeEmail(id: string, address: string): EmailAccount {
  return {
    id,
    address,
    addressNormalized: normalizeEmailAddress(address),
    createdAt: '2026-03-10T10:00:00-06:00',
  };
}

describe('emailAddresses (validación, duplicados y límite de 3 correos)', () => {
  it('valida formato de correo electrónico', () => {
    expect(isValidEmailAddress('usuario@ejemplo.com')).toBe(true);
    expect(isValidEmailAddress('nombre.apellido+tag@sub.dominio.sv')).toBe(true);
    expect(isValidEmailAddress('')).toBe(false);
    expect(isValidEmailAddress('sin-arroba.com')).toBe(false);
    expect(isValidEmailAddress('usuario@sinextension')).toBe(false);
    expect(isValidEmailAddress('con espacios@dominio.com')).toBe(false);
    expect(isValidEmailAddress('doble..punto@dominio.com')).toBe(false);
  });

  it('rechaza duplicados sin distinguir mayúsculas ni espacios extremos', () => {
    const existing = [makeEmail('e1', 'Usuario@Ejemplo.com')];
    const dup = validateNewEmailAddress('  usuario@ejemplo.COM ', existing);
    expect(dup).toEqual({ ok: false, code: 'duplicate' });
  });

  it('permite hasta 3 direcciones y bloquea la cuarta', () => {
    const list: EmailAccount[] = [];
    for (const addr of ['a@uno.sv', 'b@dos.sv', 'c@tres.sv']) {
      const check = validateNewEmailAddress(addr, list);
      expect(check.ok).toBe(true);
      if (check.ok) {
        list.push(makeEmail(`id-${list.length + 1}`, check.address));
      }
    }

    const fourth = validateNewEmailAddress('d@cuatro.sv', list);
    expect(fourth).toEqual({ ok: false, code: 'limit_reached' });
  });
});
