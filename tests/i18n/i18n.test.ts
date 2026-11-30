import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../../src/config/appConfig';
import {
  getManifestNotesForLocale,
  parseAndValidateVersionManifest,
} from '../../src/domain/appUpdate';
import { parseGenericBankEmail } from '../../src/domain/genericEmailParser';
import type { Category } from '../../src/domain/types';
import {
  formatDateForLocale,
  formatNumberForLocale,
  formatShortPeriodRange,
  getCategoryDisplayName,
  getLanguagePreference,
  getLocale,
  getTxTypeLabel,
  setLanguagePreference,
  setLocale,
  t,
  tr,
} from '../../src/i18n/i18n';
import { EN_MESSAGES, ES_MESSAGES, type MessageKey } from '../../src/i18n/messages';
import { mapNativeAuthError } from '../../src/services/gmailAuthService';

describe('branding e i18n (Gatsby, ES / EN / Automático)', () => {
  it('usa Gatsby como nombre único en APP_CONFIG y deriva URLs HTTPS de SITE_URL', () => {
    expect(APP_CONFIG.APP_NAME).toBe('Gatsby');
    expect(APP_CONFIG.SITE_URL).toBe('https://gatsbyappsv-hash.github.io/Gatsby/');
    expect(APP_CONFIG.UPDATE_MANIFEST_URL).toBe(
      'https://gatsbyappsv-hash.github.io/Gatsby/version.json',
    );
    expect(APP_CONFIG.DOWNLOAD_PAGE_URL).toBe(
      'https://gatsbyappsv-hash.github.io/Gatsby/',
    );
    expect(APP_CONFIG.PRIVACY_URL).toBe(
      'https://gatsbyappsv-hash.github.io/Gatsby/privacidad.html',
    );
    expect(APP_CONFIG.CONTACT_EMAIL).toBe('gatsby.app.sv@gmail.com');
  });

  it('cambia entre español, inglés y automático al instante y traduce textos de UI y tipos', () => {
    setLocale('es');
    expect(getLocale()).toBe('es');
    expect(t().summary.addExpense).toBe('Registrar gasto');
    expect(tr('ignore.localOnlyNotice')).toBe('Solo se oculta en Gatsby. No se borra nada de tu Gmail.');
    expect(getTxTypeLabel('compra')).toBe('Compra');

    setLocale('en');
    expect(getLocale()).toBe('en');
    expect(t().summary.addExpense).toBe('Add expense');
    expect(tr('ignore.localOnlyNotice')).toBe('Only hidden in Gatsby. Nothing is deleted from your Gmail.');
    expect(getTxTypeLabel('compra')).toBe('Purchase');

    setLanguagePreference('auto');
    expect(getLanguagePreference()).toBe('auto');

    setLocale('es');
  });

  it('mantiene paridad 100 % de claves y parámetros entre ES y EN', () => {
    const esKeys = Object.keys(ES_MESSAGES).sort() as MessageKey[];
    const enKeys = Object.keys(EN_MESSAGES).sort() as MessageKey[];
    expect(enKeys).toEqual(esKeys);

    const placeholderRe = /\{([a-zA-Z0-9_]+)\}/g;
    for (const key of esKeys) {
      expect(ES_MESSAGES[key].trim().length, `ES vacío en ${key}`).toBeGreaterThan(0);
      expect(EN_MESSAGES[key].trim().length, `EN vacío en ${key}`).toBeGreaterThan(0);

      const esParams = [...ES_MESSAGES[key].matchAll(placeholderRe)].map((m) => m[1]).sort();
      const enParams = [...EN_MESSAGES[key].matchAll(placeholderRe)].map((m) => m[1]).sort();
      expect(enParams, `Parámetros distintos en ${key}`).toEqual(esParams);
    }
  });

  it('traduce categorías predefinidas pero conserva tal cual las personalizadas sin alterar datos guardados', () => {
    const now = '2026-03-10T10:00:00-06:00';
    const systemCat: Category = {
      id: 'cat-supermercado',
      name: 'Supermercado',
      isDiscretionary: false,
      isSystem: true,
      sortOrder: 2,
      createdAt: now,
      updatedAt: now,
    };
    const customCat: Category = {
      id: 'cat-user-1',
      name: 'Mascotas',
      isDiscretionary: true,
      isSystem: false,
      sortOrder: 13,
      createdAt: now,
      updatedAt: now,
    };

    setLocale('en');
    expect(getCategoryDisplayName(systemCat)).toBe('Groceries');
    expect(getCategoryDisplayName(customCat)).toBe('Mascotas');
    // El objeto guardado nunca se muta
    expect(systemCat.name).toBe('Supermercado');

    setLocale('es');
    expect(getCategoryDisplayName(systemCat)).toBe('Supermercado');
    expect(getCategoryDisplayName(customCat)).toBe('Mascotas');
  });

  it('formatea fechas, rangos cortos y números según idioma', () => {
    expect(formatDateForLocale('2026-11-29T10:00:00-06:00', 'es')).toBe('29/11/2026');
    expect(formatDateForLocale('2026-11-29T10:00:00-06:00', 'en')).toBe('11/29/2026');
    expect(formatShortPeriodRange('2026-11-16', '2026-11-30', 'es')).toBe('16–30 nov');
    expect(formatShortPeriodRange('2026-11-16', '2026-11-30', 'en')).toBe('Nov 16–30');
    expect(formatShortPeriodRange('2026-12-16', '2027-01-15', 'es')).toBe('16 dic–15 ene');
    expect(formatShortPeriodRange('2026-12-16', '2027-01-15', 'en')).toBe('Dec 16–Jan 15');
    expect(formatNumberForLocale(1250, 'en')).toContain('1');
  });

  it('parser de correos reconoce sinónimos en inglés independientemente del idioma de la UI', () => {
    setLocale('es');
    const parsedEn = parseGenericBankEmail({
      bankName: 'Demo Bank',
      receivedAtIso: '2026-11-28T14:20:00-06:00',
      plainBody: [
        'Purchase Alert',
        'Merchant: NORTH COFFEE SHOP',
        'Amount: $14.75',
        'Date and time: Nov 28, 2026 14:15',
        'Status: Approved',
        'Card ending in 1111',
      ].join('\n'),
    });

    expect(parsedEn.ok).toBe(true);
    if (parsedEn.ok && parsedEn.kind === 'transaction') {
      expect(parsedEn.amountCents).toBe(1475);
      expect(parsedEn.merchant).toBe('NORTH COFFEE SHOP');
      expect(parsedEn.last4).toBe('1111');
      expect(parsedEn.occurredAt.startsWith('2026-11-28')).toBe(true);
    }

    const declinedEn = parseGenericBankEmail({
      bankName: 'Demo Bank',
      receivedAtIso: '2026-11-28T14:20:00-06:00',
      plainBody: [
        'Merchant: NORTH COFFEE SHOP',
        'Amount: $14.75',
        'Date: Nov 28, 2026',
        'Status: Declined',
        'Card ending in 1111',
      ].join('\n'),
    });
    expect(declinedEn.ok).toBe(true);
    if (declinedEn.ok) {
      expect(declinedEn.kind).toBe('ignored_status');
    }
  });

  it('version.json soporta notas bilingües { es, en } manteniendo compatibilidad con string[]', () => {
    const sha = 'a'.repeat(64);
    const bilingual = parseAndValidateVersionManifest({
      versionCode: 7,
      versionName: '1.2.0',
      apkUrl: 'https://gatsbyappsv-hash.github.io/Gatsby/gatsby-v1.2.0.apk',
      sha256: sha,
      minVersionCode: 1,
      notas: {
        es: ['Nuevo nombre e ícono: Gatsby'],
        en: ['New name and icon: Gatsby'],
      },
    });
    expect(bilingual.ok).toBe(true);
    if (bilingual.ok) {
      expect(getManifestNotesForLocale(bilingual.manifest, 'es')).toEqual(['Nuevo nombre e ícono: Gatsby']);
      expect(getManifestNotesForLocale(bilingual.manifest, 'en')).toEqual(['New name and icon: Gatsby']);
    }

    const legacy = parseAndValidateVersionManifest({
      versionCode: 6,
      versionName: '1.1.4',
      apkUrl: 'https://gatsbyappsv-hash.github.io/Gatsby/gatsby-v1.1.4.apk',
      sha256: sha,
      minVersionCode: 1,
      notas: ['Mejora general'],
    });
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(getManifestNotesForLocale(legacy.manifest, 'en')).toEqual(['Mejora general']);
    }
  });

  it('mapea correctamente ACCESS_TEMP_DISABLED (tope de usuarios de Google) en gmailAuthService', () => {
    expect(mapNativeAuthError({ code: 'ACCESS_TEMP_DISABLED' })).toBe('ACCESS_TEMP_DISABLED');
    expect(mapNativeAuthError({ message: 'ACCESS_BLOCKED by Google' })).toBe('ACCESS_TEMP_DISABLED');
  });

  it('verificación estática: vistas principales no contienen textos españoles fijos obsoletos', () => {
    const viewFiles = [
      'src/ui/views/summaryView.ts',
      'src/ui/views/reportsView.ts',
      'src/ui/views/dashboardView.ts',
      'src/ui/views/banksView.ts',
      'src/ui/views/settingsView.ts',
      'src/ui/views/budgetView.ts',
      'src/ui/views/goalsView.ts',
      'src/ui/views/reviewView.ts',
      'src/ui/views/transactionsView.ts',
      'src/ui/views/transactionFormView.ts',
      'src/ui/views/menuView.ts',
      'src/ui/views/feedbackView.ts',
    ];
    const forbiddenHardcodedPatterns = [
      />Quincena actual</,
      />Comparación con quincena anterior</,
      /en pruebas para amigos/i,
      />No es un cargo</,
      />Marcar como spam</,
      />Más opciones</,
      />Guardar cambios</,
      />Registrar gasto</,
    ];

    for (const rel of viewFiles) {
      const content = readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      for (const re of forbiddenHardcodedPatterns) {
        expect(re.test(content), `Texto fijo encontrado en ${rel}: ${re}`).toBe(false);
      }
    }
  });
});
