import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateCardsOverview } from '../../src/domain/cardDebt';
import {
  applyGmailAccountsToSettings,
  getConnectedGmailAccounts,
} from '../../src/domain/gmailAccounts';
import { DexieFinanceStore } from '../../src/repositories/dexie/DexieFinanceStore';
import {
  discoverBankSendersLast30Days,
  manualRefreshBankEmails,
  syncBankEmailsFromGmail,
} from '../../src/services/gmailSyncService';
import {
  SAMPLE_BAC_CARDLESS_WITHDRAWAL,
  SAMPLE_BAC_PURCHASE_ADICIONAL,
  SAMPLE_BAC_PURCHASE_APPROVED,
  SAMPLE_BAC_PURCHASE_REJECTED,
  SAMPLE_BAC_STATEMENT,
  SAMPLE_CUSCATLAN_PURCHASE_ADICIONAL,
  SAMPLE_CUSCATLAN_PURCHASE_TITULAR,
  SAMPLE_CUSCATLAN_STATEMENT,
} from '../domain/bankParsers.test';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const OK_TOKEN = async () => ({
  ok: true as const,
  data: {
    accessToken: 'tok',
    grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
  },
});

describe('gmailSyncService', () => {
  let store: DexieFinanceStore;

  beforeEach(async () => {
    store = new DexieFinanceStore(`test-gatsby-sync-${Math.random().toString(36).slice(2)}`);
    await store.init();
    const settings = await store.getSettings();
    await store.saveSettings(
      applyGmailAccountsToSettings(
        settings,
        [
          {
            email: 'cuenta1@gmail.com',
            status: 'connected',
            connectedAt: '2026-03-01T10:00:00-06:00',
            updatedAt: '2026-03-01T10:00:00-06:00',
          },
        ],
        '2026-03-01T10:00:00-06:00',
      ),
    );
  });

  it('no consulta Gmail cuando los bancos del catálogo están desactivados', async () => {
    const fetchMock = vi.fn();
    const res = await syncBankEmailsFromGmail(store, {
      getToken: OK_TOKEN,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(res.ok).toBe(true);
    expect(res.skippedNoSenders).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('procesa los 6 tipos de correos reales de Cuscatlán y BAC, aplica reglas de tarjeta/deuda, ignora PDFs y rechazos', async () => {
    // Habilitar Cuscatlán y BAC (agregando un remitente confirmado de prueba para estado de cuenta BAC)
    const catalog = await store.listBankCatalog();
    for (const bank of catalog) {
      if (bank.id === 'cuscatlan') {
        await store.saveBankCatalogEntry({ ...bank, enabled: true });
      }
      if (bank.id === 'bac') {
        await store.saveBankCatalogEntry({
          ...bank,
          senders: [...bank.senders, 'estados@baccredomatic.com'],
          enabled: true,
        });
      }
    }

    const fakeMessages: Record<string, { from: string; body: string; hasPdf?: boolean }> = {
      'm-cusc-tit': {
        from: 'Banco CUSCATLAN <notificaciones@bancocuscatlan.com>',
        body: SAMPLE_CUSCATLAN_PURCHASE_TITULAR,
      },
      'm-cusc-adi': {
        from: 'notificaciones@bancocuscatlan.com',
        body: SAMPLE_CUSCATLAN_PURCHASE_ADICIONAL,
      },
      'm-cusc-stmt': {
        from: 'BancoCuscatlan@bancocuscatlan.com',
        body: SAMPLE_CUSCATLAN_STATEMENT,
        hasPdf: true,
      },
      'm-bac-ok': {
        from: 'BAC Credomatic <info@baccredomatic.com>',
        body: SAMPLE_BAC_PURCHASE_APPROVED,
      },
      'm-bac-adi': {
        from: 'info@baccredomatic.com',
        body: SAMPLE_BAC_PURCHASE_ADICIONAL,
      },
      'm-bac-rej': {
        from: 'info@baccredomatic.com',
        body: SAMPLE_BAC_PURCHASE_REJECTED,
      },
      'm-bac-cash': {
        from: 'alerta@baccredomatic.com',
        body: SAMPLE_BAC_CARDLESS_WITHDRAWAL,
      },
      'm-bac-stmt': {
        from: 'estados@baccredomatic.com',
        body: SAMPLE_BAC_STATEMENT,
        hasPdf: true,
      },
      'm-unreadable': {
        from: 'notificaciones@bancocuscatlan.com',
        body: 'Contenido promocional secreto_no_guardar sin formato de compra',
      },
      'm-other-sender': {
        from: 'otro@remitente-desconocido.com',
        body: SAMPLE_BAC_PURCHASE_APPROVED,
      },
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/messages?q=')) {
        return new Response(
          JSON.stringify({ messages: Object.keys(fakeMessages).map((id) => ({ id })) }),
          { status: 200 },
        );
      }
      const id = Object.keys(fakeMessages).find((k) => url.includes(`/messages/${k}`));
      const entry = id ? fakeMessages[id] : undefined;
      const parts: Array<Record<string, unknown>> = [
        {
          mimeType: 'text/plain',
          body: { data: toBase64Url(entry?.body ?? '') },
        },
      ];
      if (entry?.hasPdf) {
        parts.push({
          mimeType: 'application/pdf',
          body: { attachmentId: 'att-pdf-1', data: toBase64Url('PDF_BINARIO_NUNCA_LEER') },
        });
      }
      return new Response(
        JSON.stringify({
          id,
          internalDate: String(Date.UTC(2026, 2, 16, 18, 0, 0)),
          payload: {
            headers: [{ name: 'From', value: entry?.from ?? '' }],
            mimeType: 'multipart/mixed',
            parts,
          },
        }),
        { status: 200 },
      );
    });

    const first = await syncBankEmailsFromGmail(store, {
      getToken: OK_TOKEN,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(first.ok).toBe(true);
    // 5 transacciones válidas: cusc tit, cusc adi, bac ok, bac adi, bac retiro sin tarjeta
    expect(first.addedTransactions).toBe(5);
    // 2 estados de cuenta: cusc stmt + bac stmt
    expect(first.updatedStatements).toBe(2);
    // 1 compra BAC rechazada -> ignorada por estado (NO es error ni transacción)
    expect(first.ignoredByStatusCount).toBe(1);
    // 1 correo de remitente del catálogo que no coincidió con ningún patrón
    expect(first.unreadableCount).toBe(1);

    const txs = await store.listTransactions();
    expect(txs).toHaveLength(5);
    expect(txs.every((t) => t.status === 'confirmado')).toBe(true);
    expect(JSON.stringify(txs)).not.toContain('secreto_no_guardar');
    expect(JSON.stringify(txs)).not.toContain('PDF_BINARIO_NUNCA_LEER');

    // Verificar retiro sin tarjeta BAC
    const cashWithdrawal = txs.find((t) => t.type === 'retiro')!;
    expect(cashWithdrawal.accountId).toBeNull();
    expect(cashWithdrawal.amountCents).toBe(6_000);
    expect(cashWithdrawal.merchant).toBe('ATM CENTRO COMERCIAL GALERIAS');

    // Verificar tarjetas creadas y su transición de tipo
    const accounts = await store.listAccounts();
    expect(accounts).toHaveLength(4); // Cusc 1234, Cusc 5678, BAC 4321, BAC 8765

    const cusc1234 = accounts.find((a) => a.bank === 'Cuscatlán' && a.last4 === '1234')!;
    expect(cusc1234.type).toBe('credito'); // cambió automáticamente por estado de cuenta
    expect(cusc1234.holder).toBe('propia'); // NO se volvió adicional por banner de publicidad
    expect(cusc1234.lastStatementBalanceCents).toBe(125_075);
    expect(cusc1234.lastStatementDate).toBe('2026-03-10');
    expect(cusc1234.lastPaymentDueDate).toBe('2026-04-02');

    const cusc5678 = accounts.find((a) => a.bank === 'Cuscatlán' && a.last4 === '5678')!;
    expect(cusc5678.type).toBe('por_confirmar'); // sin estado de cuenta todavía
    expect(cusc5678.holder).toBe('adicional');

    const bac4321 = accounts.find((a) => a.bank === 'BAC' && a.last4 === '4321')!;
    expect(bac4321.type).toBe('credito');
    expect(bac4321.cardBrand).toBe('VISA');
    expect(bac4321.lastStatementBalanceCents).toBe(84_025);
    expect(bac4321.lastStatementDate).toBe('2026-03-12');
    expect(bac4321.lastPaymentDueDate).toBe('2026-04-04');

    const bac8765 = accounts.find((a) => a.bank === 'BAC' && a.last4 === '8765')!;
    expect(bac8765.type).toBe('por_confirmar');
    expect(bac8765.holder).toBe('adicional');

    // Verificar cálculo oficial de tarjetas y deuda:
    // Cuscatlán 1234: contado 1250.75 (corte 2026-03-10) + compra titular 24.50 (14/03) + adicional 1234.50 (15/03) = 2509.75
    // BAC 4321: contado 840.25 (corte 2026-03-12) + compra titular 18.75 (14/03) + adicional 1050.00 (15/03) = 1909.00
    // Total deuda crédito = 2509.75 + 1909.00 = 4418.75 (retiro $60 NO entra)
    const overview = evaluateCardsOverview({ accounts, transactions: txs });
    expect(overview.totalDebtAllCreditCardsCents).toBe(441_875);
    // Total gastado en tarjetas = 24.50 + 1234.50 + 18.75 + 1050.00 = 2327.75 (retiro $60 NO entra)
    expect(overview.totalSpentAllCardsCents).toBe(232_775);

    // Correo no legible guardado SIN contenido
    const unreadable = await store.listUnreadableEmails();
    expect(unreadable).toHaveLength(1);
    expect(unreadable[0].gmailMessageId).toBe('m-unreadable');
    expect(JSON.stringify(unreadable)).not.toContain('secreto_no_guardar');

    // Deduplicación por id del mensaje de Gmail en segunda sincronización
    const second = await syncBankEmailsFromGmail(store, {
      getToken: OK_TOKEN,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(second.addedTransactions).toBe(0);
    expect((await store.listTransactions()).length).toBe(5);
  });

  it('manualRefreshBankEmails (botón Actualizar) usa el mismo catálogo limitado a últimos 7 días y es idempotente', async () => {
    const catalog = await store.listBankCatalog();
    const cusc = catalog.find((b) => b.id === 'cuscatlan')!;
    await store.saveBankCatalogEntry({ ...cusc, enabled: true });

    const listUrls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/messages?q=')) {
        listUrls.push(decodeURIComponent(url));
        return new Response(JSON.stringify({ messages: [{ id: 'm-7d-1' }] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: 'm-7d-1',
          internalDate: String(Date.UTC(2026, 2, 14, 18, 45, 0)),
          payload: {
            headers: [{ name: 'From', value: 'notificaciones@bancocuscatlan.com' }],
            mimeType: 'text/plain',
            body: { data: toBase64Url(SAMPLE_CUSCATLAN_PURCHASE_TITULAR) },
          },
        }),
        { status: 200 },
      );
    });

    const r1 = await manualRefreshBankEmails(store, {
      getToken: OK_TOKEN,
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    const r2 = await manualRefreshBankEmails(store, {
      getToken: OK_TOKEN,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(r1.ok).toBe(true);
    expect(r1.addedTransactions).toBe(1);
    expect(r2.ok).toBe(true);
    expect(r2.addedTransactions).toBe(0);
    expect((await store.listTransactions()).length).toBe(1);
    expect(listUrls).toHaveLength(2);
    expect(listUrls[0]).toContain('newer_than:7d');
    expect(listUrls[0]).toContain('from:@bancocuscatlan.com');
  });

  it('recorre hasta 3 cuentas por separado, aísla ACCESS_REVOKED en una cuenta, guarda sourceEmail y borra solo gastos de la cuenta desconectada', async () => {
    const catalog = await store.listBankCatalog();
    for (const bank of catalog) {
      await store.saveBankCatalogEntry({ ...bank, enabled: true });
    }

    const settings = await store.getSettings();
    await store.saveSettings(
      applyGmailAccountsToSettings(
        settings,
        [
          {
            email: 'uno@gmail.com',
            status: 'connected',
            connectedAt: '2026-03-01T10:00:00-06:00',
            updatedAt: '2026-03-01T10:00:00-06:00',
          },
          {
            email: 'dos@gmail.com',
            status: 'connected',
            connectedAt: '2026-03-01T10:00:00-06:00',
            updatedAt: '2026-03-01T10:00:00-06:00',
          },
          {
            email: 'tres@gmail.com',
            status: 'connected',
            connectedAt: '2026-03-01T10:00:00-06:00',
            updatedAt: '2026-03-01T10:00:00-06:00',
          },
        ],
        '2026-03-01T10:00:00-06:00',
      ),
    );

    const requestedEmails: string[] = [];
    const getTokenPerAccount = async (email?: string) => {
      requestedEmails.push(email ?? '');
      if (email === 'dos@gmail.com') {
        return {
          ok: false as const,
          code: 'ACCESS_REVOKED' as const,
          message: 'Revocada',
        };
      }
      return {
        ok: true as const,
        data: {
          accessToken: `tok-${email}`,
          grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          email,
        },
      };
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>)?.Authorization ?? '';
      if (url.includes('/messages?q=')) {
        if (auth === 'Bearer tok-uno@gmail.com') {
          return new Response(JSON.stringify({ messages: [{ id: 'msg-uno' }] }), { status: 200 });
        }
        if (auth === 'Bearer tok-tres@gmail.com') {
          return new Response(JSON.stringify({ messages: [{ id: 'msg-tres' }] }), { status: 200 });
        }
      }
      if (url.includes('/messages/msg-uno')) {
        return new Response(
          JSON.stringify({
            id: 'msg-uno',
            internalDate: String(Date.UTC(2026, 2, 14, 18, 45, 0)),
            payload: {
              headers: [{ name: 'From', value: 'notificaciones@bancocuscatlan.com' }],
              mimeType: 'text/plain',
              body: { data: toBase64Url(SAMPLE_CUSCATLAN_PURCHASE_TITULAR) },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          id: 'msg-tres',
          internalDate: String(Date.UTC(2026, 2, 14, 20, 22, 10)),
          payload: {
            headers: [{ name: 'From', value: 'info@baccredomatic.com' }],
            mimeType: 'text/plain',
            body: { data: toBase64Url(SAMPLE_BAC_PURCHASE_APPROVED) },
          },
        }),
        { status: 200 },
      );
    });

    // 1) En revisión silenciosa automática (isUserInitiated=false), hasResolution=true (RESOLUTION_REQUIRED)
    // NO debe marcar ninguna cuenta como revocada ni borrar su estado
    const silentRes = await syncBankEmailsFromGmail(store, {
      getToken: async (email?: string) => {
        if (email === 'dos@gmail.com') {
          return {
            ok: false as const,
            code: 'RESOLUTION_REQUIRED' as const,
            message: 'authorize(silent) | hasResolution=true',
          };
        }
        return {
          ok: true as const,
          data: {
            accessToken: `tok-${email}`,
            grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
            email,
          },
        };
      },
      fetchFn: vi.fn(async () => new Response(JSON.stringify({ messages: [] }), { status: 200 })) as unknown as typeof fetch,
      isUserInitiated: false,
    });
    expect(silentRes.ok).toBe(true);
    expect(silentRes.accountsNeedingReconnect).toEqual([]);
    const afterSilent = getConnectedGmailAccounts(await store.getSettings());
    expect(afterSilent.find((a) => a.email === 'dos@gmail.com')?.status).toBe('connected');

    // 2) Cuando el usuario intenta usarla explícitamente (isUserInitiated=true) y falla de verdad,
    // marca solo esa cuenta como needs_reconnect y continúa con las demás
    const res = await syncBankEmailsFromGmail(store, {
      getToken: getTokenPerAccount,
      fetchFn: fetchMock as unknown as typeof fetch,
      isUserInitiated: true,
    });

    expect(requestedEmails).toEqual(['uno@gmail.com', 'dos@gmail.com', 'tres@gmail.com']);
    expect(res.ok).toBe(true);
    expect(res.accountsSynced).toBe(2);
    expect(res.accountsNeedingReconnect).toEqual(['dos@gmail.com']);
    expect(res.addedTransactions).toBe(2);

    // Solo dos@gmail.com queda marcada como needs_reconnect; uno y tres siguen connected
    const updatedAccounts = getConnectedGmailAccounts(await store.getSettings());
    expect(updatedAccounts.find((a) => a.email === 'uno@gmail.com')?.status).toBe('connected');
    expect(updatedAccounts.find((a) => a.email === 'dos@gmail.com')?.status).toBe('needs_reconnect');
    expect(updatedAccounts.find((a) => a.email === 'tres@gmail.com')?.status).toBe('connected');

    // Cada gasto guarda su cuenta de origen
    const txs = await store.listTransactions();
    expect(txs).toHaveLength(2);
    expect(txs.some((t) => t.sourceEmail === 'uno@gmail.com')).toBe(true);
    expect(txs.some((t) => t.sourceEmail === 'tres@gmail.com')).toBe(true);

    // Al desconectar uno@gmail.com y borrar sus gastos, los de tres@gmail.com quedan intactos
    const deletedCount = await store.deleteDetectedEmailTransactions('uno@gmail.com');
    expect(deletedCount).toBe(1);
    const remaining = await store.listTransactions();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].sourceEmail).toBe('tres@gmail.com');
  });

  it('ante HTTP 401 de Gmail API limpia caché, pide token nuevo una vez y reintenta; registra log si falla el reintento', async () => {
    const catalog = await store.listBankCatalog();
    const cusc = catalog.find((b) => b.id === 'cuscatlan')!;
    await store.saveBankCatalogEntry({ ...cusc, enabled: true });

    const diagLogs: string[] = [];
    let attempt = 0;

    // Caso A: primer intento da 401, refresh devuelve token nuevo y el reintento funciona (NO marca needs_reconnect)
    const resRecovered = await syncBankEmailsFromGmail(store, {
      getToken: async (email) => ({
        ok: true,
        data: {
          accessToken: 'stale-tok-1',
          grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          email,
        },
      }),
      refreshToken: async (email, stale) => {
        expect(stale).toBe('stale-tok-1');
        return {
          ok: true,
          data: {
            accessToken: 'fresh-tok-2',
            grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
            email,
          },
        };
      },
      logDiagnostic: (msg) => diagLogs.push(msg),
      fetchFn: vi.fn(async (url: string, init?: RequestInit) => {
        const auth = (init?.headers as Record<string, string>)?.Authorization ?? '';
        if (url.includes('/messages?q=')) {
          attempt++;
          if (auth === 'Bearer stale-tok-1') {
            return new Response('Unauthorized', { status: 401 });
          }
          return new Response(JSON.stringify({ messages: [{ id: 'm-401-ok' }] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            id: 'm-401-ok',
            internalDate: String(Date.UTC(2026, 2, 14, 18, 45, 0)),
            payload: {
              headers: [{ name: 'From', value: 'notificaciones@bancocuscatlan.com' }],
              mimeType: 'text/plain',
              body: { data: toBase64Url(SAMPLE_CUSCATLAN_PURCHASE_TITULAR) },
            },
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
      isUserInitiated: true,
    });

    expect(attempt).toBe(2);
    expect(resRecovered.ok).toBe(true);
    expect(resRecovered.addedTransactions).toBe(1);
    expect(resRecovered.accountsNeedingReconnect).toEqual([]);
    expect(diagLogs.some((l) => l.includes('401_retry') && l.includes('trigger=user_manual'))).toBe(
      true,
    );
    expect(
      getConnectedGmailAccounts(await store.getSettings())[0].status,
    ).toBe('connected');

    // Caso B: el reintento tras 401 también responde 401 -> registra motivo exacto en log y marca needs_reconnect
    diagLogs.length = 0;
    const resStill401 = await syncBankEmailsFromGmail(store, {
      getToken: async (email) => ({
        ok: true,
        data: {
          accessToken: 'stale-tok-a',
          grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          email,
        },
      }),
      refreshToken: async (email) => ({
        ok: true,
        data: {
          accessToken: 'still-bad-tok-b',
          grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          email,
        },
      }),
      logDiagnostic: (msg) => diagLogs.push(msg),
      fetchFn: vi.fn(async () => new Response('Unauthorized', { status: 401 })) as unknown as typeof fetch,
      isUserInitiated: false,
    });

    expect(resStill401.ok).toBe(false);
    expect(resStill401.accountsNeedingReconnect).toEqual(['cuenta1@gmail.com']);
    expect(
      diagLogs.some(
        (l) =>
          l.includes('[TS->needs_reconnect]') &&
          l.includes('gmail_api_list_after_401_retry') &&
          l.includes('httpStatus=401') &&
          l.includes('trigger=auto_sync'),
      ),
    ).toBe(true);
    expect(
      getConnectedGmailAccounts(await store.getSettings())[0].status,
    ).toBe('needs_reconnect');
  });

  it('discoverBankSendersLast30Days solicita únicamente format=metadata (nunca el cuerpo)', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (url: string) => {
      requestedUrls.push(url);
      if (url.includes('/messages?q=')) {
        return new Response(JSON.stringify({ messages: [{ id: 'm1' }, { id: 'm2' }] }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          id: 'm1',
          payload: {
            headers: [
              { name: 'From', value: 'Notificaciones <notificaciones@bancocuscatlan.com>' },
              { name: 'Subject', value: 'Notificación de compra' },
            ],
          },
        }),
        { status: 200 },
      );
    });

    const res = await discoverBankSendersLast30Days({
      getToken: OK_TOKEN,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.senders).toHaveLength(1);
      expect(res.senders[0].address).toBe('notificaciones@bancocuscatlan.com');
      expect(res.senders[0].count).toBe(2);
    }
    expect(requestedUrls.some((u) => u.includes('format=full'))).toBe(false);
    expect(requestedUrls.some((u) => u.includes('format=metadata'))).toBe(true);
  });
});
