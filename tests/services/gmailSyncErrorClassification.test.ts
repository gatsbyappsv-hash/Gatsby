import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildBankGmailQuery } from '../../src/domain/bankParsers';
import {
  applyGmailAccountsToSettings,
  getConnectedGmailAccounts,
} from '../../src/domain/gmailAccounts';
import { DexieFinanceStore } from '../../src/repositories/dexie/DexieFinanceStore';
import {
  buildGmailMessagesListUrl,
  manualRefreshBankEmails,
  syncBankEmailsFromGmail,
} from '../../src/services/gmailSyncService';

const TS = '2026-11-29T10:00:00-06:00';

async function setupStoreWithAccounts(emails: string[]): Promise<DexieFinanceStore> {
  const store = new DexieFinanceStore(`test-err-${Math.random().toString(36).slice(2)}`);
  await store.init();
  const settings = await store.getSettings();
  await store.saveSettings(
    applyGmailAccountsToSettings(
      settings,
      emails.map((email) => ({
        email,
        status: 'connected' as const,
        connectedAt: TS,
        updatedAt: TS,
      })),
      TS,
    ),
  );
  const catalog = await store.listBankCatalog();
  const bac = catalog.find((b) => b.id === 'bac')!;
  await store.saveBankCatalogEntry({ ...bac, enabled: true });
  return store;
}

const okTokenFor = async (email?: string) => ({
  ok: true as const,
  data: {
    accessToken: `tok-${email ?? 'default'}`,
    grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    email,
  },
});

describe('gmailSyncService - clasificación exacta de errores, aislamiento multi-cuenta e incremental', () => {
  let store: DexieFinanceStore;

  beforeEach(async () => {
    store = await setupStoreWithAccounts(['uno@example.com']);
  });

  it('construye una URL HTTPS válida con URLSearchParams para una consulta real de banco sin errores de codificación', () => {
    const query = buildBankGmailQuery(
      {
        id: 'bac',
        name: 'BAC Credomatic',
        senders: ['@baccredomatic.com'],
        enabled: true,
        createdAt: TS,
        updatedAt: TS,
      },
      7,
    );
    expect(query).toBe('from:@baccredomatic.com newer_than:7d');

    const built = buildGmailMessagesListUrl({ query: query!, maxResults: 100 });
    expect(built.ok).toBe(true);
    if (built.ok) {
      const parsed = new URL(built.url);
      expect(parsed.protocol).toBe('https:');
      expect(parsed.origin).toBe('https://gmail.googleapis.com');
      expect(parsed.pathname).toBe('/gmail/v1/users/me/messages');
      expect(parsed.searchParams.get('q')).toBe('from:@baccredomatic.com newer_than:7d');
      expect(parsed.searchParams.get('maxResults')).toBe('100');
      expect(built.baseUrl).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages');
      expect(built.baseUrl).not.toContain('?');
    }
  });

  it('clasifica TypeError antes de enviar (Illegal invocation / URL inválida / token inválido) como error interno y NO "sin internet"', async () => {
    const logs: string[] = [];

    // 1) TypeError: Illegal invocation (exacto al bug de Android WebView)
    const resIllegal = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      logDiagnostic: (m) => logs.push(m),
      fetchFn: vi.fn(async () => {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }) as unknown as typeof fetch,
    });
    expect(resIllegal.ok).toBe(false);
    expect(resIllegal.errorCode).toBe('INTERNAL_ERROR');
    expect(resIllegal.errorMessage?.toLowerCase()).toContain('error interno');
    expect(resIllegal.errorMessage?.toLowerCase()).not.toContain('sin internet');
    expect(logs.some((l) => l.includes('Illegal invocation') && l.includes('method=GET') && l.includes('baseUrl=https://gmail.googleapis.com/gmail/v1/users/me/messages'))).toBe(true);
    // Nunca loguea query ni token
    expect(logs.join('\n')).not.toContain('tok-uno');
    expect(logs.join('\n')).not.toContain('baccredomatic');

    // 2) URL base inválida (http:// o malformada)
    const resInvalidUrl = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      apiBaseUrl: 'http://invalido-no-https',
      fetchFn: vi.fn() as unknown as typeof fetch,
    });
    expect(resInvalidUrl.ok).toBe(false);
    expect(resInvalidUrl.errorCode).toBe('INTERNAL_ERROR');
    expect(resInvalidUrl.errorMessage?.toLowerCase()).toContain('error interno');

    // 3) Token con salto de línea inválido -> error interno antes de llamar a fetch
    const fetchSpy = vi.fn();
    const resBadToken = await manualRefreshBankEmails(store, {
      getToken: async () => ({
        ok: true,
        data: {
          accessToken: 'bad\ntoken',
          grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          email: 'uno@example.com',
        },
      }),
      fetchFn: fetchSpy as unknown as typeof fetch,
    });
    expect(resBadToken.ok).toBe(false);
    expect(resBadToken.errorCode).toBe('INTERNAL_ERROR');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('clasifica fallo real de red, timeout, 401, 403, 429 y 500 cada uno con su código y mensaje propio', async () => {
    // Fallo real de red
    const resNet = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      fetchFn: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch,
    });
    expect(resNet.ok).toBe(false);
    expect(resNet.errorCode).toBe('NO_INTERNET');
    expect(resNet.errorMessage?.toLowerCase()).toContain('sin conexión');

    // Timeout (AbortController)
    const resTimeout = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      timeoutMs: 20,
      fetchFn: vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const abortErr = new Error('The operation was aborted');
              abortErr.name = 'AbortError';
              reject(abortErr);
            });
          }),
      ) as unknown as typeof fetch,
    });
    expect(resTimeout.ok).toBe(false);
    expect(resTimeout.errorCode).toBe('TIMEOUT');
    expect(resTimeout.errorMessage?.toLowerCase()).toContain('tardó demasiado');

    // HTTP 429 (límite temporal; NO marca needs_reconnect)
    const res429 = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      fetchFn: vi.fn(async () => new Response('Rate limit', { status: 429 })) as unknown as typeof fetch,
    });
    expect(res429.ok).toBe(false);
    expect(res429.errorCode).toBe('RATE_LIMITED');
    expect(res429.errorMessage).toContain('429');
    expect(res429.accountsNeedingReconnect).toEqual([]);

    // HTTP 500 (servidor temporalmente no disponible; NO marca needs_reconnect)
    const res500 = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      fetchFn: vi.fn(async () => new Response('Server error', { status: 500 })) as unknown as typeof fetch,
    });
    expect(res500.ok).toBe(false);
    expect(res500.errorCode).toBe('SERVER_ERROR');
    expect(res500.errorMessage).toContain('500');
    expect(res500.accountsNeedingReconnect).toEqual([]);

    // HTTP 403 -> permiso rechazado + needs_reconnect
    const res403 = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      fetchFn: vi.fn(async () => new Response('Forbidden', { status: 403 })) as unknown as typeof fetch,
    });
    expect(res403.ok).toBe(false);
    expect(res403.errorCode).toBe('ACCESS_REVOKED');
    expect(res403.accountsNeedingReconnect).toEqual(['uno@example.com']);

    // HTTP 401 -> refresca una vez; si sigue 401 marca needs_reconnect
    const store401 = await setupStoreWithAccounts(['uno@example.com']);
    const refreshSpy = vi.fn(async () => ({
      ok: true as const,
      data: {
        accessToken: 'fresh-tok',
        grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
        email: 'uno@example.com',
      },
    }));
    const res401 = await manualRefreshBankEmails(store401, {
      getToken: okTokenFor,
      refreshToken: refreshSpy,
      fetchFn: vi.fn(async () => new Response('Unauthorized', { status: 401 })) as unknown as typeof fetch,
    });
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(res401.ok).toBe(false);
    expect(res401.accountsNeedingReconnect).toEqual(['uno@example.com']);
  });

  it('si falla la cuenta #1, continúa con la #2 y la #3 y devuelve "2 de 3 cuentas actualizadas"', async () => {
    const multiStore = await setupStoreWithAccounts([
      'uno@example.com',
      'dos@example.com',
      'tres@example.com',
    ]);

    const seenTokens: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const auth = String((init?.headers as Record<string, string> | undefined)?.Authorization ?? '');
      seenTokens.push(auth);
      if (auth.includes('tok-uno@example.com')) {
        throw new TypeError('Failed to fetch');
      }
      return new Response(JSON.stringify({ messages: [] }), { status: 200 });
    });

    const res = await manualRefreshBankEmails(multiStore, {
      getToken: okTokenFor,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.accountsTotal).toBe(3);
    expect(res.accountsSynced).toBe(2);
    expect(res.accountsFailed).toBe(1);
    expect(res.accountsSummary).toBe('2 de 3 cuentas actualizadas');
    expect(seenTokens.some((t) => t.includes('dos@example.com'))).toBe(true);
    expect(seenTokens.some((t) => t.includes('tres@example.com'))).toBe(true);
  });

  it('Actualizar normal es incremental: la segunda sincronización usa after:<epoch> en lugar de newer_than:7d', async () => {
    const capturedQueries: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      const parsed = new URL(url);
      capturedQueries.push(parsed.searchParams.get('q') ?? '');
      return new Response(JSON.stringify({ messages: [] }), { status: 200 });
    });

    // Primera actualización: sin lastSyncedAt -> usa newer_than:7d
    const r1 = await manualRefreshBankEmails(store, {
      getToken: okTokenFor,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(r1.ok).toBe(true);
    expect(capturedQueries[0]).toContain('newer_than:7d');

    // Verificar que se guardó lastSyncedAt en la cuenta
    const accAfter1 = getConnectedGmailAccounts(await store.getSettings())[0];
    expect(accAfter1.lastSyncedAt).toBeTruthy();

    // Segunda actualización: ya tiene lastSyncedAt -> consulta incremental con after:<epoch>
    const r2 = await syncBankEmailsFromGmail(store, {
      getToken: okTokenFor,
      fetchFn: fetchMock as unknown as typeof fetch,
      isUserInitiated: true,
    });
    expect(r2.ok).toBe(true);
    expect(capturedQueries[1]).toMatch(/from:@baccredomatic\.com after:\d+/);
    expect(capturedQueries[1]).not.toContain('newer_than');
  });
});
