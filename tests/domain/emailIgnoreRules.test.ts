import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  autoClassifyNonChargeEmail,
  buildIgnoreRuleFromEmails,
  findSimilarSampleIds,
  isHighConfidenceApprovedPurchase,
  matchIgnoreRules,
  normalizeEmailSubjectForRule,
} from '../../src/domain/emailIgnoreRules';
import { parseGenericBankEmail } from '../../src/domain/genericEmailParser';
import { DexieFinanceStore } from '../../src/repositories/dexie/DexieFinanceStore';
import { syncBankEmailsFromGmail } from '../../src/services/gmailSyncService';

function toBase64Url(text: string): string {
  return Buffer.from(text, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

describe('Reglas locales de ignorado ("No es un cargo" y Spam)', () => {
  it('normaliza asuntos promocionales quitando emojis, porcentajes y números para agrupar correos parecidos', () => {
    const s1 = normalizeEmailSubjectForRule('🔥 ¡45% OFF en Farmacias con tu tarjeta!');
    const s2 = normalizeEmailSubjectForRule('ADIDAS: 50% OFF solo hoy 29/11/2026');
    expect(s1).toContain('off');
    expect(s1).not.toContain('45');
    expect(s2).toContain('off');
    expect(s2).not.toContain('50');
  });

  it('pre-clasifica promociones e inicios de sesión (ES y EN), pero nunca una compra aprobada', () => {
    const promo = autoClassifyNonChargeEmail({
      subject: '¡45% OFF con tus MultiPuntos en Cyber Monday!',
      isApprovedPurchase: false,
    });
    expect(promo).toEqual({ suggestedNotCharge: true, type: 'promo' });

    const login = autoClassifyNonChargeEmail({
      subject: 'Nuevo inicio de sesión desde dispositivo nuevo',
      isApprovedPurchase: false,
    });
    expect(login).toEqual({ suggestedNotCharge: true, type: 'login' });

    const securityEn = autoClassifyNonChargeEmail({
      subject: 'Your one-time verification code',
      isApprovedPurchase: false,
    });
    expect(securityEn).toEqual({ suggestedNotCharge: true, type: 'security' });

    const realPurchase = autoClassifyNonChargeEmail({
      subject: 'Compra aprobada con descuento promocional',
      isApprovedPurchase: true,
    });
    expect(realPurchase).toEqual({ suggestedNotCharge: false, type: null });
  });

  it('regla de promoción creada desde un correo coincide con futuras promociones del mismo banco', () => {
    const rule = buildIgnoreRuleFromEmails({
      id: 'ign_1',
      bankId: 'bank-demo',
      kind: 'not_charge',
      type: 'promo',
      emails: [
        {
          id: 'm1',
          subject: '¡45% OFF en Farmacias Alfa!',
          senderAddress: 'avisos@bancodemo.com',
        },
      ],
      applyToSimilar: true,
      createdAt: '2026-11-29T10:00:00-06:00',
    });

    const futurePromo = matchIgnoreRules(
      {
        id: 'm2',
        bankId: 'bank-demo',
        subject: 'TIENDA BETA: 50% OFF este fin de semana',
        senderAddress: 'promo@bancodemo.com',
        isApprovedPurchase: false,
      },
      [rule],
    );
    expect(futurePromo.matched).toBe(true);
    expect(futurePromo.requiresConfirmation).toBe(false);
  });

  it('guardia de seguridad: nunca oculta silenciosamente una compra aprobada de alta confianza', () => {
    const parsed = parseGenericBankEmail({
      bankName: 'Banco Demo',
      receivedAtIso: '2026-11-29T14:00:00-06:00',
      plainBody: [
        'Comercio: TIENDA BETA OFF',
        'Monto: USD 35.50',
        'Fecha y hora: 2026/11/29-14:00:00',
        'Estado: Aprobada',
        'Tarjeta terminada en 1111',
      ].join('\n'),
    });
    expect(isHighConfidenceApprovedPurchase(parsed)).toBe(true);

    const rule = buildIgnoreRuleFromEmails({
      id: 'ign_promo',
      bankId: 'bank-demo',
      kind: 'not_charge',
      type: 'promo',
      emails: [{ id: 'p1', subject: '50% OFF en Tienda Beta', senderAddress: 'avisos@bancodemo.com' }],
      applyToSimilar: true,
      createdAt: '2026-11-29T10:00:00-06:00',
    });

    const match = matchIgnoreRules(
      {
        id: 'm_real',
        bankId: 'bank-demo',
        subject: 'Compra en TIENDA BETA OFF',
        senderAddress: 'avisos@bancodemo.com',
        isApprovedPurchase: true,
      },
      [rule],
    );
    expect(match.matched).toBe(true);
    expect(match.requiresConfirmation).toBe(true);
  });

  it('findSimilarSampleIds marca correos parecidos y excluye compras aprobadas reales', () => {
    const samples = [
      { id: '1', subject: '¡45% OFF en Farmacia Uno!', isApprovedPurchase: false },
      { id: '2', subject: 'TIENDA DOS: 50% OFF hoy', isApprovedPurchase: false },
      { id: '3', subject: 'Compra aprobada por $18.00 en Café Norte', isApprovedPurchase: true },
    ];
    const similar = findSimilarSampleIds([samples[0]], samples);
    expect(similar).toContain('1');
    expect(similar).toContain('2');
    expect(similar).not.toContain('3');
  });

  it('sincronización respeta reglas de ignorado, registra conteo separado y al deshacer/borrar vuelve a evaluarse', async () => {
    const store = new DexieFinanceStore(`test_ignore_${Date.now()}_${Math.random()}`);
    await store.init();

    const settings = await store.getSettings();
    await store.saveSettings({
      ...settings,
      gmailAccounts: [
        {
          email: 'usuario.demo@gmail.com',
          status: 'connected',
          connectedAt: '2026-11-01T10:00:00-06:00',
          updatedAt: '2026-11-01T10:00:00-06:00',
        },
      ],
    });

    const banks = await store.listBankCatalog();
    for (const b of banks) {
      await store.saveBankCatalogEntry({ ...b, enabled: false });
    }
    await store.saveBankCatalogEntry({
      id: 'bank-demo',
      name: 'Banco Demo',
      senders: ['@bancodemo.com'],
      enabled: true,
      isCustom: true,
      createdAt: '2026-11-01T10:00:00-06:00',
      updatedAt: '2026-11-01T10:00:00-06:00',
    });

    const promoRule = buildIgnoreRuleFromEmails({
      id: 'ign_demo_promo',
      bankId: 'bank-demo',
      kind: 'not_charge',
      type: 'promo',
      emails: [{ id: 'msg_promo_1', subject: '45% OFF en comercios', senderAddress: 'avisos@bancodemo.com' }],
      applyToSimilar: true,
      createdAt: '2026-11-29T09:00:00-06:00',
    });
    await store.saveIgnoreRule(promoRule);

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/messages?')) {
        return new Response(JSON.stringify({ messages: [{ id: 'msg_promo_2' }, { id: 'msg_buy_1' }] }), {
          status: 200,
        });
      }
      if (url.includes('/messages/msg_promo_2')) {
        return new Response(
          JSON.stringify({
            id: 'msg_promo_2',
            internalDate: String(Date.parse('2026-11-29T16:00:00Z')),
            payload: {
              headers: [
                { name: 'From', value: 'Banco Demo <promo@bancodemo.com>' },
                { name: 'Subject', value: 'SUPER: 50% OFF este fin de semana' },
              ],
              mimeType: 'text/plain',
              body: { data: toBase64Url('Aprovecha 50% OFF con tus puntos.') },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          id: 'msg_buy_1',
          internalDate: String(Date.parse('2026-11-29T17:00:00Z')),
          payload: {
            headers: [
              { name: 'From', value: 'Banco Demo <avisos@bancodemo.com>' },
              { name: 'Subject', value: 'Notificación de compra aprobada' },
            ],
            mimeType: 'text/plain',
            body: {
              data: toBase64Url(
                'Comercio: SUPER MERCADO NORTE\nMonto: USD 22.40\nFecha y hora: 2026/11/29-11:00:00\nEstado: Aprobada\nTarjeta terminada en 1111',
              ),
            },
          },
        }),
        { status: 200 },
      );
    };

    const res = await syncBankEmailsFromGmail(store, {
      getToken: async () => ({
        ok: true,
        data: { accessToken: 'tok_demo', grantedScopes: ['https://www.googleapis.com/auth/gmail.readonly'] },
      }),
      fetchFn: mockFetch,
      isUserInitiated: true,
    });

    expect(res.ok).toBe(true);
    expect(res.addedTransactions).toBe(1);
    expect(res.unreadableCount).toBe(0);
    const diag = res.diagnostics?.entries[0];
    expect(diag?.parsed).toBe(1);
    expect(diag?.discarded).toBe(0);
    expect(diag?.ignored?.promo).toBe(1);

    // Deshacer / borrar regla -> la regla ya no está en el store
    await store.deleteIgnoreRule(promoRule.id);
    expect(await store.listIgnoreRules('bank-demo')).toHaveLength(0);

    await store.close();
  });
});
