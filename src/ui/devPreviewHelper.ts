import {
  addDays,
  formatYmdIso,
  getNowIsoElSalvador,
  getPayPeriodForDate,
  getPreviousPayPeriod,
  getTodayElSalvador,
} from '../domain/payPeriod';
import type { IFinanceStore } from '../repositories/interfaces';
import { generateSalt, hashPin } from '../services/securityService';
import type { TeachModeEmailSample } from '../services/gmailSyncService';
import type { WindowId } from './types';
import { openTeachModeWithSamplesForDev } from './views/banksView';
import { openPinChangeFormForDev } from './views/settingsView';

export interface DevPreviewResult {
  screen: WindowId | null;
  overlay?: 'none' | 'inactivity' | 'lock' | 'guide';
  guideStep?: number;
}

function buildDemoSamples(): TeachModeEmailSample[] {
  const nowIso = getNowIsoElSalvador();
  return [
    {
      id: 'demo_s1',
      receivedAtIso: nowIso,
      subject: '¡45% OFF en Farmacia Norte con tu tarjeta!',
      senderAddress: 'promo@baccredomatic.com',
      plainBody: 'Aprovecha 45% OFF hoy en Farmacia Norte.',
      htmlBody: '',
      tokens: [
        { id: 't1', text: '45% OFF', mode: 'context' },
        { id: 't2', text: 'Farmacia Norte', mode: 'context' },
      ],
      isApprovedPurchase: false,
      autoSuggestion: 'promo',
    },
    {
      id: 'demo_s2',
      receivedAtIso: nowIso,
      subject: 'TIENDA BETA: 50% OFF este fin de semana',
      senderAddress: 'promo@baccredomatic.com',
      plainBody: '50% OFF con MultiPuntos en Tienda Beta.',
      htmlBody: '',
      tokens: [
        { id: 't3', text: '50% OFF', mode: 'context' },
        { id: 't4', text: 'Tienda Beta', mode: 'context' },
      ],
      isApprovedPurchase: false,
      autoSuggestion: 'promo',
    },
    {
      id: 'demo_s3',
      receivedAtIso: nowIso,
      subject: 'Nuevo inicio de sesión en tu banca en línea',
      senderAddress: 'seguridad@baccredomatic.com',
      plainBody: 'Detectamos un nuevo inicio de sesión.',
      htmlBody: '',
      tokens: [{ id: 't5', text: 'Nuevo inicio de sesión', mode: 'context' }],
      isApprovedPurchase: false,
      autoSuggestion: 'login',
    },
    {
      id: 'demo_s4',
      receivedAtIso: nowIso,
      subject: 'Notificación de compra aprobada · Café Norte',
      senderAddress: 'notificaciones@baccredomatic.com',
      plainBody: 'Comercio: Café Norte\nMonto: $14.50\nFecha: 2026-11-29\nTarjeta: 1111',
      htmlBody: '',
      tokens: [
        { id: 't6', text: '$14.50', mode: 'context' },
        { id: 't7', text: 'Café Norte', mode: 'context' },
        { id: 't8', text: '29/11/2026', mode: 'context' },
        { id: 't9', text: '1111', mode: 'context' },
      ],
      isApprovedPurchase: true,
      autoSuggestion: null,
    },
  ];
}

export async function applyDevPreviewParams(store: IFinanceStore): Promise<DevPreviewResult | null> {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('devPreview');
  if (!mode) return null;

  const langParam = params.get('lang');
  const nowIso = getNowIsoElSalvador();
  const today = getTodayElSalvador();
  const cfg = { mode: 'biweekly' as const, start1: 1, start2: 16 };
  const curPeriod = getPayPeriodForDate(today, cfg);
  const prevPeriod = getPreviousPayPeriod(curPeriod, cfg);

  const curDay1 = formatYmdIso(curPeriod.start);
  const curDay2 = formatYmdIso(addDays(curPeriod.start, 2));
  const curDay3 = formatYmdIso(addDays(curPeriod.start, 5));
  const prevDay1 = formatYmdIso(addDays(prevPeriod.start, 2));
  const prevDay2 = formatYmdIso(addDays(prevPeriod.start, 6));

  const settings = await store.getSettings();
  const wantsPin = mode === 'lock' || mode === 'change_pin';
  let pinSalt = settings.pinSalt;
  let pinHash = settings.pinHash;
  let pinEnabled = settings.pinEnabled;
  if (wantsPin && (!pinEnabled || !pinHash || !pinSalt)) {
    pinSalt = generateSalt();
    pinHash = await hashPin('1234', pinSalt);
    pinEnabled = true;
  }
  await store.saveSettings({
    ...settings,
    language: langParam === 'en' ? 'en' : 'es',
    periodMode: 'biweekly',
    paydayStart1: 1,
    paydayStart2: 16,
    pinEnabled: mode === 'guide' ? false : pinEnabled,
    pinSalt: mode === 'guide' ? null : pinSalt,
    pinHash: mode === 'guide' ? null : pinHash,
    onboardingCompleted: mode === 'guide' ? false : true,
    onboardingOptionalPromptDismissed: true,
    updatedAt: nowIso,
  });

  if (
    mode === 'seed' ||
    mode === 'teach_select' ||
    mode === 'teach_spam' ||
    mode === 'inactivity' ||
    mode === 'lock' ||
    mode === 'change_pin'
  ) {
    const existingAccs = await store.listAccounts();
    if (!existingAccs.some((a) => a.id === 'acc_demo_1')) {
      await store.saveAccount({
        id: 'acc_demo_1',
        name: 'Tarjeta Azul',
        nickname: 'Tarjeta Azul',
        bank: 'BAC',
        cardNetwork: 'visa',
        cardStyle: 'azul',
        type: 'credito',
        last4: '1111',
        holder: 'propia',
        includeInMyExpenses: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    if (!existingAccs.some((a) => a.id === 'acc_demo_2')) {
      await store.saveAccount({
        id: 'acc_demo_2',
        name: 'Tarjeta Roja',
        nickname: 'Tarjeta Roja',
        bank: 'Otro',
        bankNameCustom: 'Banco Beta',
        cardNetwork: 'mastercard',
        cardStyle: 'rojo',
        type: 'debito',
        last4: '2222',
        holder: 'propia',
        includeInMyExpenses: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    await store.saveBudget({
      id: 'default',
      isConfigured: true,
      expectedIncomeCents: 65000,
      totalBudgetCents: 35000,
      discretionaryBudgetCents: 12000,
      categoryLimits: {},
      updatedAt: nowIso,
    });

    const existingTxs = await store.listTransactions();
    if (existingTxs.length === 0) {
      const demoTxs = [
        { id: 'tx_d1', amountCents: 1850, merchant: 'Café Norte', cat: 'cat-comida', acc: 'acc_demo_1', date: `${curDay1}T09:15:00-06:00` },
        { id: 'tx_d2', amountCents: 6420, merchant: 'Mercado Central', cat: 'cat-supermercado', acc: 'acc_demo_2', date: `${curDay2}T14:30:00-06:00` },
        { id: 'tx_d3', amountCents: 2400, merchant: 'Farmacia Sol', cat: 'cat-salud', acc: 'acc_demo_1', date: `${curDay2}T17:10:00-06:00` },
        { id: 'tx_d4', amountCents: 3100, merchant: 'Estación Este', cat: 'cat-transporte', acc: 'acc_demo_2', date: `${curDay3}T08:05:00-06:00` },
        { id: 'tx_d5', amountCents: 1590, merchant: 'Restaurante Luna', cat: 'cat-comida', acc: 'acc_demo_1', date: `${curDay3}T19:40:00-06:00` },
        // Periodo anterior (mayor gasto para mostrar flecha verde ▼ en Reportes)
        { id: 'tx_p1', amountCents: 14500, merchant: 'Mercado Central', cat: 'cat-supermercado', acc: 'acc_demo_2', date: `${prevDay1}T11:00:00-06:00` },
        { id: 'tx_p2', amountCents: 11924, merchant: 'Tienda Beta', cat: 'cat-hogar', acc: 'acc_demo_1', date: `${prevDay2}T16:20:00-06:00` },
      ];
      for (const item of demoTxs) {
        await store.saveTransaction({
          id: item.id,
          amountCents: item.amountCents,
          currency: 'USD',
          merchant: item.merchant,
          occurredAt: item.date,
          categoryId: item.cat,
          accountId: item.acc,
          type: 'compra',
          note: '',
          status: 'confirmado',
          source: 'manual',
          sourceRef: null,
          dedupeKey: `demo:${item.id}`,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  }

  if (mode === 'teach_select') {
    const catalog = await store.listBankCatalog();
    const bankId = catalog[0]?.id ?? 'bank-bac';
    openTeachModeWithSamplesForDev(bankId, buildDemoSamples(), {
      selectionMode: true,
    });
    return { screen: 'bancos' };
  }

  if (mode === 'teach_spam') {
    const catalog = await store.listBankCatalog();
    const bankId = catalog[0]?.id ?? 'bank-bac';
    openTeachModeWithSamplesForDev(bankId, buildDemoSamples(), {
      selectedSampleId: 'demo_s1',
      spamOpen: true,
    });
    return { screen: 'bancos' };
  }

  if (mode === 'inactivity') {
    return { screen: 'resumen', overlay: 'inactivity' };
  }

  if (mode === 'lock') {
    return { screen: 'resumen', overlay: 'lock' };
  }

  if (mode === 'guide') {
    const step = Number.parseInt(params.get('step') ?? '0', 10);
    return {
      screen: 'resumen',
      overlay: 'guide',
      guideStep: Number.isFinite(step) ? step : 0,
    };
  }

  if (mode === 'change_pin') {
    openPinChangeFormForDev();
    return { screen: 'config' };
  }

  const screen = params.get('screen') as WindowId | null;
  return { screen: screen ?? 'resumen' };
}
