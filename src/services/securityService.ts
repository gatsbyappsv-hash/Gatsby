/**
 * Hash seguro de PIN con Web Crypto API (SHA-256 + salt aleatorio).
 * El PIN nunca se guarda en texto plano ni se escribe en logs.
 */

import {
  getPinLockoutRemainingMs,
  registerPinFailure,
  resetPinAttempts,
  type PinAttemptState,
} from '../domain/sessionLock';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export async function verifyPin(
  pin: string,
  salt: string | null,
  expectedHash: string | null,
): Promise<boolean> {
  if (!salt || !expectedHash) {
    return false;
  }
  const actual = await hashPin(pin, salt);
  if (actual.length !== expectedHash.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export type PinChangeOutcome =
  | {
      ok: true;
      pinSalt: string;
      pinHash: string;
      attemptState: PinAttemptState;
    }
  | {
      ok: false;
      code:
        | 'LOCKED_OUT'
        | 'WRONG_CURRENT_PIN'
        | 'INVALID_FORMAT'
        | 'MISMATCH'
        | 'SAME_AS_CURRENT';
      remainingLockoutMs?: number;
      attemptState: PinAttemptState;
    };

/**
 * Valida y genera un cambio seguro de PIN:
 * - Si ya existe PIN, exige verificar el PIN actual (nunca biometría) y aplica límite de 5 intentos.
 * - Exige formato de 4 a 6 dígitos, confirmación idéntica y que el PIN nuevo sea distinto al actual.
 */
export async function validateAndBuildPinChange(params: {
  hasExistingPin: boolean;
  currentSalt: string | null;
  currentHash: string | null;
  currentPinInput: string;
  newPinInput: string;
  confirmPinInput: string;
  attemptState: PinAttemptState;
  nowMs?: number;
}): Promise<PinChangeOutcome> {
  const nowMs = params.nowMs ?? Date.now();

  if (params.hasExistingPin) {
    const remMs = getPinLockoutRemainingMs(params.attemptState, nowMs);
    if (remMs > 0) {
      return {
        ok: false,
        code: 'LOCKED_OUT',
        remainingLockoutMs: remMs,
        attemptState: params.attemptState,
      };
    }

    const currentOk = await verifyPin(
      params.currentPinInput,
      params.currentSalt,
      params.currentHash,
    );
    if (!currentOk) {
      const nextAttempts = registerPinFailure(params.attemptState, nowMs);
      return {
        ok: false,
        code: 'WRONG_CURRENT_PIN',
        remainingLockoutMs: getPinLockoutRemainingMs(nextAttempts, nowMs),
        attemptState: nextAttempts,
      };
    }
  }

  if (!isValidPinFormat(params.newPinInput)) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      attemptState: params.hasExistingPin ? resetPinAttempts() : params.attemptState,
    };
  }

  if (params.newPinInput !== params.confirmPinInput) {
    return {
      ok: false,
      code: 'MISMATCH',
      attemptState: params.hasExistingPin ? resetPinAttempts() : params.attemptState,
    };
  }

  if (params.hasExistingPin && params.newPinInput === params.currentPinInput) {
    return {
      ok: false,
      code: 'SAME_AS_CURRENT',
      attemptState: resetPinAttempts(),
    };
  }

  const pinSalt = generateSalt();
  const pinHash = await hashPin(params.newPinInput, pinSalt);
  return {
    ok: true,
    pinSalt,
    pinHash,
    attemptState: resetPinAttempts(),
  };
}
