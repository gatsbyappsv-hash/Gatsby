import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildBankGmailQuery,
  normalizeBankSenderInput,
  parseBankNotificationEmail,
} from '../../src/domain/bankParsers';
import {
  buildSelectableTokensForTeachMode,
  deriveBankTemplateFromSelections,
  extractStructuredEmailContent,
  parseGenericBankEmail,
} from '../../src/domain/genericEmailParser';
import { applyGmailAccountsToSettings } from '../../src/domain/gmailAccounts';
import { DexieFinanceStore } from '../../src/repositories/dexie/DexieFinanceStore';
import {
  detectAllCardsFromConnectedGmails,
  syncBankEmailsFromGmail,
} from '../../src/services/gmailSyncService';
import { PIXEL_DIGIT_GLYPHS, renderPixelDigitsSvg } from '../../src/ui/components/PixelDigits';
import { renderTarjetaPixel } from '../../src/ui/components/TarjetaPixel';

const TS = '2026-11-20T10:00:00-06:00';

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const BAC_HTML_CORREO_A = `
<html>
  <body>
    <p>Se acaba de realizar una compra con tu tarjeta MASTERCARD terminada en 1111</p>
    <p>Detalles del movimiento:</p>
    <table>
      <tr><th>Comercio</th><th>Monto</th></tr>
      <tr><td>COMERCIO EJEMPLO UNO</td><td>11.00</td></tr>
    </table>
    <table>
      <tr><td>Fecha y hora</td><td>2026/11/20-05:35:23</td></tr>
    </table>
    <table>
      <tr><th>Tipo de la compra</th><th>Estado</th></tr>
      <tr><td>Tarjeta Presente</td><td>Aprobada</td></tr>
    </table>
    <p>Si no reconoces esta operación, comunícate con servicio al cliente.</p>
  </body>
</html>
`;

const BAC_HTML_CORREO_B_ADICIONAL = `
<html>
  <body>
    <p>Se acaba de realizar una compra con tu tarjeta adicional MASTERCARD terminada en 2222 a nombre de NOMBRE APELLIDO</p>
    <p>Detalles del movimiento:</p>
    <table>
      <tr><th>Comercio</th><th>Monto</th></tr>
      <tr><td>COMERCIO EJEMPLO UNO</td><td>11.00</td></tr>
    </table>
    <table>
      <tr><td>Fecha y hora</td><td>2026/11/20-05:35:23</td></tr>
    </table>
    <table>
      <tr><th>Tipo de la compra</th><th>Estado</th></tr>
      <tr><td>Tarjeta Presente</td><td>Aprobada</td></tr>
    </table>
    <p>Aviso automático de seguridad.</p>
  </body>
</html>
`;

describe('Lector genérico de correos (sin código específico de banco)', () => {
  it('(1) lee los correos A y B de tabla HTML con monto sin "$" y pie de página, ignorando "a nombre de ..."', () => {
    const resA = parseBankNotificationEmail({
      bankId: 'cualquier_id_generico',
      bankName: 'BAC Credomatic',
      fromAddress: 'info@baccredomatic.com',
      receivedAtIso: TS,
      plainBody: '',
      htmlBody: BAC_HTML_CORREO_A,
    });

    expect(resA.ok).toBe(true);
    if (resA.ok && resA.kind === 'transaction') {
      expect(resA.amountCents).toBe(1_100);
      expect(resA.merchant).toBe('COMERCIO EJEMPLO UNO');
      expect(resA.last4).toBe('1111');
      expect(resA.cardBrand).toBe('MASTERCARD');
      expect(resA.cardHolder).toBe('propia');
      expect(resA.occurredAt).toBe('2026-11-20T05:35:23-06:00');
      expect(resA.purchaseType).toBe('Tarjeta Presente');
      expect(resA.type).toBe('compra');
    }

    const resB = parseBankNotificationEmail({
      bankId: 'cualquier_id_generico',
      bankName: 'BAC Credomatic',
      fromAddress: 'info@baccredomatic.com',
      receivedAtIso: TS,
      plainBody: '',
      htmlBody: BAC_HTML_CORREO_B_ADICIONAL,
    });

    expect(resB.ok).toBe(true);
    if (resB.ok && resB.kind === 'transaction') {
      expect(resB.amountCents).toBe(1_100);
      expect(resB.merchant).toBe('COMERCIO EJEMPLO UNO');
      expect(resB.last4).toBe('2222');
      expect(resB.cardBrand).toBe('MASTERCARD');
      expect(resB.cardHolder).toBe('adicional');
      // Privacidad: nunca guarda "NOMBRE APELLIDO"
      expect(JSON.stringify(resB)).not.toContain('NOMBRE APELLIDO');
    }
  });

  it('(2) lee un banco ficticio distinto con "Monto: $5.00" y "Comercio: TIENDA X" en la misma línea', () => {
    const res = parseGenericBankEmail({
      bankName: 'Banco Demo',
      receivedAtIso: TS,
      plainBody: [
        'Aviso de compra con tu tarjeta VISA finalizada en 3333',
        'Comercio: TIENDA X',
        'Monto: $5.00',
        'Fecha: 28 nov 2026 14:15',
        'Estado: Autorizada',
      ].join('\n'),
    });

    expect(res.ok).toBe(true);
    if (res.ok && res.kind === 'transaction') {
      expect(res.amountCents).toBe(500);
      expect(res.merchant).toBe('TIENDA X');
      expect(res.last4).toBe('3333');
      expect(res.cardBrand).toBe('VISA');
      expect(res.occurredAt).toBe('2026-11-28T14:15:00-06:00');
    }
  });

  it('(3) un correo con estado "Rechazada" no crea gasto', () => {
    const rejectedHtml = BAC_HTML_CORREO_A.replace('Aprobada', 'Rechazada');
    const res = parseGenericBankEmail({
      bankName: 'BAC Credomatic',
      receivedAtIso: TS,
      plainBody: '',
      htmlBody: rejectedHtml,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.kind).toBe('ignored_status');
      if (res.kind === 'ignored_status') {
        expect(res.discardReason).toBe('estado_no_aprobado');
      }
    }
  });

  it('deriva una plantilla local en modo "Enséñame" y la aplica a otros correos del banco', () => {
    const sample1 = [
      'Aviso Banco Regional',
      'Localidad -> CAFE DEMO UNO',
      'Cobro -> 7.25',
      'Momento -> 20/11/2026 09:30',
      'Plástico -> 4444',
    ].join('\n');

    const sample2 = [
      'Aviso Banco Regional',
      'Localidad -> PANADERIA DEMO DOS',
      'Cobro -> 14.50',
      'Momento -> 21/11/2026 16:45',
      'Plástico -> 4444',
    ].join('\n');

    const structured1 = extractStructuredEmailContent({ plainBody: sample1 });
    const tokens = buildSelectableTokensForTeachMode(structured1);
    const amountTok = tokens.find((t) => t.text === '7.25');
    const merchantTok = tokens.find((t) => t.text === 'CAFE DEMO UNO');
    const dateTok = tokens.find((t) => t.text === '20/11/2026 09:30');
    const last4Tok = tokens.find((t) => t.text === '4444');

    expect(amountTok).toBeDefined();
    expect(merchantTok).toBeDefined();

    const template = deriveBankTemplateFromSelections({
      amount: amountTok,
      merchant: merchantTok,
      date: dateTok,
      last4: last4Tok,
      updatedAt: TS,
    });

    const parsed2 = parseGenericBankEmail({
      bankName: 'Banco Regional',
      receivedAtIso: TS,
      plainBody: sample2,
      learnedTemplate: template,
    });

    expect(parsed2.ok).toBe(true);
    if (parsed2.ok && parsed2.kind === 'transaction') {
      expect(parsed2.amountCents).toBe(1_450);
      expect(parsed2.merchant).toBe('PANADERIA DEMO DOS');
      expect(parsed2.last4).toBe('4444');
      expect(parsed2.occurredAt).toBe('2026-11-21T16:45:00-06:00');
    }
  });

  it('normaliza correo o dominio para agregar bancos y arma consulta por dominio', () => {
    expect(normalizeBankSenderInput('@baccredomatic.com')).toBe('@baccredomatic.com');
    expect(normalizeBankSenderInput('baccredomatic.com')).toBe('@baccredomatic.com');
    expect(normalizeBankSenderInput('info@mibanco.com')).toBe('info@mibanco.com');
    expect(normalizeBankSenderInput('invalido')).toBeNull();

    const q = buildBankGmailQuery(
      {
        id: 'b1',
        name: 'Mi Banco',
        senders: ['info@mibanco.com', 'alertas@mibanco.com'],
        enabled: true,
        createdAt: TS,
        updatedAt: TS,
      },
      180,
    );
    expect(q).toBe('from:@mibanco.com newer_than:180d');
  });
});

describe('Detección automática de TODAS las tarjetas (2 cuentas Gmail, 3 bancos, 6 tarjetas, paginación)', () => {
  let store: DexieFinanceStore;

  beforeEach(async () => {
    store = new DexieFinanceStore(`test-cards-6-${Math.random().toString(36).slice(2)}`);
    await store.init();
  });

  it('detecta las 6 tarjetas distintas (incluida 1 adicional) en 3 bancos y 2 cuentas de Gmail con nextPageToken', async () => {
    const settings = await store.getSettings();
    await store.saveSettings(
      applyGmailAccountsToSettings(
        settings,
        [
          { email: 'cuenta.uno@example.com', status: 'connected', connectedAt: TS, updatedAt: TS },
          { email: 'cuenta.dos@example.com', status: 'connected', connectedAt: TS, updatedAt: TS },
        ],
        TS,
      ),
    );

    // Habilitar los 2 bancos base y agregar un 3er banco personalizado (3 bancos en total)
    const catalog = await store.listBankCatalog();
    for (const b of catalog) {
      await store.saveBankCatalogEntry({ ...b, enabled: true });
    }
    await store.saveBankCatalogEntry({
      id: 'banco-demo-3',
      name: 'Banco Sol',
      senders: ['@bancosol.example'],
      enabled: true,
      isCustom: true,
      createdAt: TS,
      updatedAt: TS,
    });

    // 6 tarjetas ficticias repartidas en 2 cuentas de Gmail y 3 bancos:
    // Cuenta 1: BAC 1111 (página 1), BAC 2222 adicional (página 2), Cuscatlán 3333
    // Cuenta 2: Cuscatlán 4444, Banco Sol 5555, Banco Sol 6666
    const makeHtmlEmail = (opts: {
      bankBrand: string;
      last4: string;
      additional?: boolean;
      merchant: string;
      amount: string;
    }) => `
      <html><body>
        <p>Compra con tu tarjeta ${opts.additional ? 'adicional ' : ''}${opts.bankBrand} terminada en ${opts.last4}${opts.additional ? ' a nombre de NOMBRE FICTICIO' : ''}</p>
        <table>
          <tr><th>Comercio</th><th>Monto</th></tr>
          <tr><td>${opts.merchant}</td><td>${opts.amount}</td></tr>
        </table>
        <table><tr><td>Fecha y hora</td><td>2026/11/20-08:10:00</td></tr></table>
        <table><tr><th>Tipo de la compra</th><th>Estado</th></tr><tr><td>Tarjeta Presente</td><td>Aprobada</td></tr></table>
      </body></html>
    `;

    const msgPayloads: Record<string, { from: string; html: string }> = {
      m1: {
        from: 'info@baccredomatic.com',
        html: makeHtmlEmail({ bankBrand: 'VISA', last4: '1111', merchant: 'TIENDA A', amount: '10.00' }),
      },
      m2: {
        from: 'info@baccredomatic.com',
        html: makeHtmlEmail({
          bankBrand: 'MASTERCARD',
          last4: '2222',
          additional: true,
          merchant: 'TIENDA B',
          amount: '20.00',
        }),
      },
      m3: {
        from: 'notificaciones@bancocuscatlan.com',
        html: makeHtmlEmail({ bankBrand: 'VISA', last4: '3333', merchant: 'TIENDA C', amount: '30.00' }),
      },
      m4: {
        from: 'notificaciones@bancocuscatlan.com',
        html: makeHtmlEmail({ bankBrand: 'AMEX', last4: '4444', merchant: 'TIENDA D', amount: '40.00' }),
      },
      m5: {
        from: 'alertas@bancosol.example',
        html: makeHtmlEmail({ bankBrand: 'VISA', last4: '5555', merchant: 'TIENDA E', amount: '50.00' }),
      },
      m6: {
        from: 'alertas@bancosol.example',
        html: makeHtmlEmail({ bankBrand: 'MASTERCARD', last4: '6666', merchant: 'TIENDA F', amount: '60.00' }),
      },
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const auth = String((init?.headers as Record<string, string> | undefined)?.Authorization ?? '');
      const isAcc1 = auth.includes('tok-cuenta.uno');
      const decodedUrl = decodeURIComponent(url);

      if (decodedUrl.includes('/messages?q=')) {
        if (isAcc1 && decodedUrl.includes('@baccredomatic.com')) {
          // Simular paginación real con nextPageToken
          if (!decodedUrl.includes('pageToken=page2')) {
            return new Response(
              JSON.stringify({ messages: [{ id: 'm1' }], nextPageToken: 'page2' }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ messages: [{ id: 'm2' }] }), { status: 200 });
        }
        if (isAcc1 && decodedUrl.includes('@bancocuscatlan.com')) {
          return new Response(JSON.stringify({ messages: [{ id: 'm3' }] }), { status: 200 });
        }
        if (!isAcc1 && decodedUrl.includes('@bancocuscatlan.com')) {
          return new Response(JSON.stringify({ messages: [{ id: 'm4' }] }), { status: 200 });
        }
        if (!isAcc1 && decodedUrl.includes('@bancosol.example')) {
          return new Response(JSON.stringify({ messages: [{ id: 'm5' }, { id: 'm6' }] }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ messages: [] }), { status: 200 });
      }

      const id = Object.keys(msgPayloads).find((k) => decodedUrl.includes(`/messages/${k}`));
      const entry = id ? msgPayloads[id] : undefined;
      return new Response(
        JSON.stringify({
          id,
          internalDate: String(Date.UTC(2026, 10, 20, 14, 10, 0)),
          payload: {
            headers: [{ name: 'From', value: entry?.from ?? '' }],
            mimeType: 'text/html',
            body: { data: toBase64Url(entry?.html ?? '') },
          },
        }),
        { status: 200 },
      );
    });

    const scanRes = await detectAllCardsFromConnectedGmails(store, {
      getToken: async (email) => ({
        ok: true,
        data: {
          accessToken: `tok-${email}`,
          grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          email,
        },
      }),
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    expect(scanRes.ok).toBe(true);
    expect(scanRes.accountsScanned).toBe(2);
    expect(scanRes.summary.bankCount).toBe(3);
    expect(scanRes.summary.candidates).toHaveLength(6);

    const last4s = scanRes.summary.candidates.map((c) => c.last4).sort();
    expect(last4s).toEqual(['1111', '2222', '3333', '4444', '5555', '6666']);

    const adic = scanRes.summary.candidates.find((c) => c.last4 === '2222');
    expect(adic?.isAdditional).toBe(true);
    expect(adic?.inferredNetwork).toBe('mastercard');

    // También verificar que sync guarda diagnóstico agregado por cuenta y banco sin contenido
    const parseLogs: string[] = [];
    const syncRes = await syncBankEmailsFromGmail(store, {
      getToken: async (email) => ({
        ok: true,
        data: {
          accessToken: `tok-${email}`,
          grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'],
          email,
        },
      }),
      logParseDiagnostic: (msg) => parseLogs.push(msg),
      fetchFn: fetchMock as unknown as typeof fetch,
    });
    expect(syncRes.ok).toBe(true);
    expect(syncRes.addedTransactions).toBe(6);
    expect(syncRes.diagnostics?.entries.length).toBeGreaterThanOrEqual(6);
    expect(parseLogs.join('\n')).not.toContain('NOMBRE FICTICIO');
    expect(parseLogs.join('\n')).not.toContain('1111');
  });
});

describe('Fuente de dígitos pixel art 5x7 hecha a mano', () => {
  it('define todos los dígitos 0-9 en matriz exacta 5x7 con 5 claramente distinto de 8', () => {
    for (const d of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']) {
      const glyph = PIXEL_DIGIT_GLYPHS[d];
      expect(glyph).toHaveLength(7);
      for (const row of glyph) {
        expect(row).toHaveLength(5);
      }
    }

    // 5 tiene tope plano arriba y no se cierra a la izquierda abajo (distinto de 8)
    expect(PIXEL_DIGIT_GLYPHS['5'][0]).toBe('XXXXX');
    expect(PIXEL_DIGIT_GLYPHS['5'][4][0]).toBe('.');
    expect(PIXEL_DIGIT_GLYPHS['5'][5][0]).toBe('.');
    expect(PIXEL_DIGIT_GLYPHS['8'][4][0]).toBe('X');
    expect(PIXEL_DIGIT_GLYPHS['8'][5][0]).toBe('X');

    // 1 con base plana y bandera superior
    expect(PIXEL_DIGIT_GLYPHS['1'][1]).toBe('.XX..');
    expect(PIXEL_DIGIT_GLYPHS['1'][6]).toBe('XXXXX');

    // 0 con marca central
    expect(PIXEL_DIGIT_GLYPHS['0'][3]).toBe('X.X.X');
  });

  it('renderiza SVG nítido >= 14 px y se integra en TarjetaPixel', () => {
    const svg = renderPixelDigitsSvg('0123456789', { height: 18, color: '#FFFFFF' });
    expect(svg).toContain('shape-rendering="crispEdges"');
    expect(svg).toContain('height="18"');
    expect(svg).toContain('data-pixel-digits="0123456789"');

    const cardHtml = renderTarjetaPixel({
      displayName: 'Ejemplo',
      bankLabel: 'BAC Credomatic',
      last4: '5885',
      network: 'mastercard',
      styleId: 'azul',
    });
    expect(cardHtml).toContain('ra-pixel-digits');
    expect(cardHtml).toContain('•••• 5885');
  });
});
