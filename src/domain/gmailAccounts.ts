import { APP_CONFIG } from '../config/appConfig';
import type {
  AppSettings,
  ConnectedGmailAccount,
  ConnectedGmailStatus,
} from './types';

export const MAX_CONNECTED_GMAIL_ACCOUNTS = APP_CONFIG.MAX_EMAIL_ACCOUNTS; // 3

export function normalizeGmailEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Devuelve la lista normalizada de cuentas Gmail conectadas,
 * migrando automáticamente el formato anterior de 1 cuenta (`gmailConnected` + `gmailConnectedEmail`)
 * si `gmailAccounts` todavía no existía.
 */
export function getConnectedGmailAccounts(settings: AppSettings): ConnectedGmailAccount[] {
  if (Array.isArray(settings.gmailAccounts)) {
    const seen = new Set<string>();
    const deduped: ConnectedGmailAccount[] = [];
    for (const acc of settings.gmailAccounts) {
      const normalized = normalizeGmailEmail(acc.email);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      deduped.push({
        email: normalized,
        status: acc.status === 'needs_reconnect' ? 'needs_reconnect' : 'connected',
        connectedAt: acc.connectedAt || settings.updatedAt,
        lastSyncedAt: acc.lastSyncedAt ?? null,
        updatedAt: acc.updatedAt || settings.updatedAt,
      });
      if (deduped.length >= MAX_CONNECTED_GMAIL_ACCOUNTS) break;
    }
    return deduped;
  }

  // Migración sin pérdida desde versión de una sola cuenta
  if (settings.gmailConnected && settings.gmailConnectedEmail) {
    const normalized = normalizeGmailEmail(settings.gmailConnectedEmail);
    if (normalized) {
      return [
        {
          email: normalized,
          status: 'connected',
          connectedAt: settings.updatedAt,
          updatedAt: settings.updatedAt,
        },
      ];
    }
  }

  return [];
}

/**
 * Sincroniza `gmailAccounts` y los campos heredados (`gmailConnected` / `gmailConnectedEmail`).
 */
export function applyGmailAccountsToSettings(
  settings: AppSettings,
  accounts: ConnectedGmailAccount[],
  nowIso: string,
): AppSettings {
  const limited = accounts.slice(0, MAX_CONNECTED_GMAIL_ACCOUNTS);
  return {
    ...settings,
    gmailAccounts: limited,
    gmailConnected: limited.length > 0,
    gmailConnectedEmail: limited[0]?.email ?? null,
    updatedAt: nowIso,
  };
}

/**
 * Agrega o actualiza una cuenta de Gmail en la lista sin afectar a las demás
 * ni duplicar si el correo ya existe.
 */
export function upsertConnectedGmailAccount(
  existing: readonly ConnectedGmailAccount[],
  email: string,
  nowIso: string,
  status: ConnectedGmailStatus = 'connected',
): { ok: true; accounts: ConnectedGmailAccount[]; wasDuplicate: boolean } | { ok: false; reason: 'limit_reached' | 'invalid_email' } {
  const normalized = normalizeGmailEmail(email);
  if (!normalized || !normalized.includes('@')) {
    return { ok: false, reason: 'invalid_email' };
  }

  const index = existing.findIndex((a) => normalizeGmailEmail(a.email) === normalized);
  if (index >= 0) {
    const next = existing.map((a, i) =>
      i === index
        ? {
            ...a,
            email: normalized,
            status,
            updatedAt: nowIso,
          }
        : a,
    );
    return { ok: true, accounts: next, wasDuplicate: true };
  }

  if (existing.length >= MAX_CONNECTED_GMAIL_ACCOUNTS) {
    return { ok: false, reason: 'limit_reached' };
  }

  const next: ConnectedGmailAccount[] = [
    ...existing,
    {
      email: normalized,
      status,
      connectedAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  return { ok: true, accounts: next, wasDuplicate: false };
}

/**
 * Actualiza únicamente el estado de una cuenta específica sin modificar las demás.
 */
export function setGmailAccountStatus(
  existing: readonly ConnectedGmailAccount[],
  email: string,
  status: ConnectedGmailStatus,
  nowIso: string,
): ConnectedGmailAccount[] {
  const normalized = normalizeGmailEmail(email);
  return existing.map((a) =>
    normalizeGmailEmail(a.email) === normalized
      ? { ...a, status, updatedAt: nowIso }
      : a,
  );
}

/**
 * Registra la marca de última sincronización exitosa de una cuenta para sync incremental.
 */
export function setGmailAccountLastSyncedAt(
  existing: readonly ConnectedGmailAccount[],
  email: string,
  syncedAtIso: string,
): ConnectedGmailAccount[] {
  const normalized = normalizeGmailEmail(email);
  return existing.map((a) =>
    normalizeGmailEmail(a.email) === normalized
      ? { ...a, status: 'connected', lastSyncedAt: syncedAtIso, updatedAt: syncedAtIso }
      : a,
  );
}

/**
 * Quita únicamente la cuenta indicada sin tocar a las demás.
 */
export function removeConnectedGmailAccount(
  existing: readonly ConnectedGmailAccount[],
  email: string,
): ConnectedGmailAccount[] {
  const normalized = normalizeGmailEmail(email);
  return existing.filter((a) => normalizeGmailEmail(a.email) !== normalized);
}
