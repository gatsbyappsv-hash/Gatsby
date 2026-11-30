import { describe, expect, it } from 'vitest';
import {
  applyGmailAccountsToSettings,
  getConnectedGmailAccounts,
  removeConnectedGmailAccount,
  setGmailAccountStatus,
  upsertConnectedGmailAccount,
} from '../../src/domain/gmailAccounts';
import { createDefaultSettings } from '../../src/repositories/seedData';

const TS1 = '2026-03-01T10:00:00-06:00';
const TS2 = '2026-03-02T10:00:00-06:00';

describe('gmailAccounts (hasta 3 cuentas)', () => {
  it('migra una cuenta heredada (gmailConnected + gmailConnectedEmail) como la primera de la lista', () => {
    const legacy = {
      ...createDefaultSettings(TS1),
      gmailAccounts: undefined,
      gmailConnected: true,
      gmailConnectedEmail: 'CuentaUno@Gmail.com',
    };

    const accounts = getConnectedGmailAccounts(legacy);
    expect(accounts).toHaveLength(1);
    expect(accounts[0].email).toBe('cuentauno@gmail.com');
    expect(accounts[0].status).toBe('connected');
  });

  it('permite hasta 3 cuentas sin afectar las anteriores, evita duplicados y rechaza la cuarta', () => {
    const r1 = upsertConnectedGmailAccount([], 'uno@gmail.com', TS1);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = upsertConnectedGmailAccount(r1.accounts, 'dos@gmail.com', TS1);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.accounts.map((a) => a.email)).toEqual(['uno@gmail.com', 'dos@gmail.com']);

    // Elegir un correo ya existente no duplica
    const rDup = upsertConnectedGmailAccount(r2.accounts, 'UNO@gmail.com', TS2);
    expect(rDup.ok).toBe(true);
    if (!rDup.ok) return;
    expect(rDup.wasDuplicate).toBe(true);
    expect(rDup.accounts).toHaveLength(2);

    const r3 = upsertConnectedGmailAccount(rDup.accounts, 'tres@gmail.com', TS2);
    expect(r3.ok).toBe(true);
    if (!r3.ok) return;
    expect(r3.accounts).toHaveLength(3);

    // Cuarta cuenta distinta rechazada por límite
    const r4 = upsertConnectedGmailAccount(r3.accounts, 'cuatro@gmail.com', TS2);
    expect(r4.ok).toBe(false);
    if (!r4.ok) {
      expect(r4.reason).toBe('limit_reached');
    }
  });

  it('marca requiere reconexión y desconecta una cuenta sin alterar las demás', () => {
    const base = [
      { email: 'uno@gmail.com', status: 'connected' as const, connectedAt: TS1, updatedAt: TS1 },
      { email: 'dos@gmail.com', status: 'connected' as const, connectedAt: TS1, updatedAt: TS1 },
    ];

    const updated = setGmailAccountStatus(base, 'dos@gmail.com', 'needs_reconnect', TS2);
    expect(updated[0].status).toBe('connected');
    expect(updated[1].status).toBe('needs_reconnect');

    const afterRemove = removeConnectedGmailAccount(updated, 'dos@gmail.com');
    expect(afterRemove).toHaveLength(1);
    expect(afterRemove[0].email).toBe('uno@gmail.com');

    const settings = applyGmailAccountsToSettings(createDefaultSettings(TS1), afterRemove, TS2);
    expect(settings.gmailConnected).toBe(true);
    expect(settings.gmailConnectedEmail).toBe('uno@gmail.com');
    expect(settings.gmailAccounts).toHaveLength(1);
  });
});
