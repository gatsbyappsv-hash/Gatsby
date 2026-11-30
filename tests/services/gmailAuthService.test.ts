import { describe, expect, it, vi } from 'vitest';
import {
  connectGmailAccount,
  getGmailAccessTokenSilent,
  GMAIL_READONLY_SCOPE,
  mapNativeAuthError,
  type GmailAuthAdapter,
} from '../../src/services/gmailAuthService';

function makeAdapter(overrides: Partial<GmailAuthAdapter> = {}): GmailAuthAdapter {
  return {
    isAndroid: () => true,
    isOnline: () => true,
    connectGmail: vi.fn().mockResolvedValue({
      accessToken: 'tok-abc',
      grantedScopes: [GMAIL_READONLY_SCOPE],
      email: 'persona@gmail.com',
    }),
    getAccessTokenSilent: vi.fn().mockResolvedValue({
      accessToken: 'tok-silent',
      grantedScopes: [GMAIL_READONLY_SCOPE],
    }),
    disconnectGmail: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('gmailAuthService', () => {
  it('conecta Gmail solo con permiso gmail.readonly cuando el usuario lo solicita', async () => {
    const adapter = makeAdapter();
    const res = await connectGmailAccount(adapter);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.accessToken).toBe('tok-abc');
      expect(res.data.grantedScopes).toEqual([GMAIL_READONLY_SCOPE]);
    }
  });

  it('obtiene el token de acceso silenciosamente cuando el permiso ya fue concedido', async () => {
    const adapter = makeAdapter();
    const res = await getGmailAccessTokenSilent(adapter);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.accessToken).toBe('tok-silent');
    }
  });

  it('maneja revocación de acceso en modo silencioso', async () => {
    const adapter = makeAdapter({
      getAccessTokenSilent: vi.fn().mockRejectedValue({ code: 'ACCESS_REVOKED' }),
    });
    const res = await getGmailAccessTokenSilent(adapter);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('ACCESS_REVOKED');
    }
  });

  it('maneja ausencia de conexión a internet', async () => {
    const adapter = makeAdapter({ isOnline: () => false });
    const res = await connectGmailAccount(adapter);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('NO_INTERNET');
    }
  });

  it('maneja permiso denegado por el usuario', async () => {
    const adapter = makeAdapter({
      connectGmail: vi.fn().mockRejectedValue({ code: 'PERMISSION_DENIED' }),
    });
    const res = await connectGmailAccount(adapter);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('PERMISSION_DENIED');
    }
    expect(mapNativeAuthError({ message: 'USER_CANCELLED' })).toBe('PERMISSION_DENIED');
  });

  it('distingue errores de configuración OAuth (DEVELOPER_ERROR / 12500) de cancelación y conserva el diagnóstico real', async () => {
    const adapter = makeAdapter({
      connectGmail: vi.fn().mockRejectedValue({
        code: 'CONFIG_ERROR',
        message: 'authorize | ApiException code=10 (DEVELOPER_ERROR) | 10: ',
      }),
    });
    const res = await connectGmailAccount(adapter);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('CONFIG_ERROR');
      expect(res.diagnostic).toContain('ApiException code=10 (DEVELOPER_ERROR)');
    }
    expect(mapNativeAuthError({ message: 'ApiException code=12500' })).toBe('CONFIG_ERROR');
  });

  it('informa si se intenta conectar fuera de Android', async () => {
    const adapter = makeAdapter({ isAndroid: () => false });
    const res = await connectGmailAccount(adapter);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('NOT_ANDROID');
    }
  });
});
