import { APP_CONFIG } from '../config/appConfig';
import type { EmailAccount } from './types';

export type EmailValidationError =
  | 'empty'
  | 'invalid_format'
  | 'limit_reached'
  | 'duplicate';

export type EmailValidationResult =
  | { ok: true; address: string; normalized: string }
  | { ok: false; code: EmailValidationError };

export function normalizeEmailAddress(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmailAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 254) {
    return false;
  }
  if (trimmed.includes('..')) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function validateNewEmailAddress(
  raw: string,
  existing: readonly EmailAccount[],
): EmailValidationResult {
  if (existing.length >= APP_CONFIG.MAX_EMAIL_ACCOUNTS) {
    return { ok: false, code: 'limit_reached' };
  }

  const address = raw.trim();
  if (!address) {
    return { ok: false, code: 'empty' };
  }

  if (!isValidEmailAddress(address)) {
    return { ok: false, code: 'invalid_format' };
  }

  const normalized = normalizeEmailAddress(address);
  if (existing.some((item) => item.addressNormalized === normalized)) {
    return { ok: false, code: 'duplicate' };
  }

  return { ok: true, address, normalized };
}
