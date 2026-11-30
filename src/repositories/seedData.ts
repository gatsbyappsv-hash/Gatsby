import { APP_CONFIG } from '../config/appConfig';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import type { AppSettings, BiweeklyBudget, Category } from '../domain/types';

export function createDefaultCategories(timestamp = getNowIsoElSalvador()): Category[] {
  const defs: Array<{ id: string; name: string; isDiscretionary: boolean }> = [
    { id: 'cat-comida', name: 'Comida', isDiscretionary: true },
    { id: 'cat-supermercado', name: 'Supermercado', isDiscretionary: false },
    { id: 'cat-transporte', name: 'Transporte y gasolina', isDiscretionary: false },
    {
      id: 'cat-servicios',
      name: 'Servicios (agua, luz, internet, teléfono)',
      isDiscretionary: false,
    },
    { id: 'cat-suscripciones', name: 'Suscripciones', isDiscretionary: true },
    { id: 'cat-salud', name: 'Salud', isDiscretionary: false },
    { id: 'cat-educacion', name: 'Educación', isDiscretionary: false },
    { id: 'cat-ocio', name: 'Ocio', isDiscretionary: true },
    { id: 'cat-hogar', name: 'Hogar', isDiscretionary: false },
    { id: 'cat-ahorro', name: 'Ahorro', isDiscretionary: false },
    { id: 'cat-ingresos', name: 'Ingresos', isDiscretionary: false },
    { id: 'cat-otros', name: 'Otros', isDiscretionary: true },
  ];

  return defs.map((item, idx) => ({
    id: item.id,
    name: item.name,
    isDiscretionary: item.isDiscretionary,
    isSystem: true,
    sortOrder: idx + 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  }));
}

export function createDefaultSettings(timestamp = getNowIsoElSalvador()): AppSettings {
  return {
    id: 'app',
    currency: APP_CONFIG.DEFAULT_CURRENCY,
    dateFormat: APP_CONFIG.DEFAULT_DATE_FORMAT,
    timezone: APP_CONFIG.DEFAULT_TIMEZONE,
    language: 'auto',
    periodMode: 'biweekly',
    paydayStart1: APP_CONFIG.DEFAULT_PAYDAY_START_1,
    paydayStart2: APP_CONFIG.DEFAULT_PAYDAY_START_2,
    monthlyStartDay: 1,
    soundsEnabled: false,
    pinEnabled: false,
    pinHash: null,
    pinSalt: null,
    biometricEnabled: false,
    hideInRecents: false,
    backupReminderEnabled: true,
    lastBackupAt: null,
    gmailAccounts: [],
    gmailConnected: false,
    gmailConnectedEmail: null,
    petId: 'michito',
    updatedAt: timestamp,
  };
}

/**
 * Presupuesto inicial vacío para usuario nuevo.
 * isConfigured = false mantiene los días restantes en 0 hasta que el usuario guarde su primer presupuesto.
 */
export function createDefaultBudget(timestamp = getNowIsoElSalvador()): BiweeklyBudget {
  return {
    id: 'default',
    isConfigured: false,
    expectedIncomeCents: 0,
    totalBudgetCents: 0,
    discretionaryBudgetCents: 0,
    categoryLimits: {},
    updatedAt: timestamp,
  };
}
