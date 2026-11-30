import { inferCardNetwork } from './cardPresets';
import {
  ALL_ACCOUNT_BANKS,
  type Account,
  type AccountBank,
  type AccountType,
  type CardNetwork,
  type Transaction,
} from './types';

/**
 * Tope de seguridad muy alto únicamente para proteger memoria ante datos anómalos.
 * No existe ningún límite práctico de tarjetas ni por banco ni por cuenta.
 */
export const MAX_DETECTED_CARDS_SAFETY_LIMIT = 200;

export interface DetectedCardCandidate {
  key: string;
  bank: AccountBank;
  bankNameCustom: string | null;
  bankLabel: string;
  last4: string;
  inferredNetwork: CardNetwork | null;
  inferredType: AccountType;
  isAdditional: boolean;
  txCount: number;
}

export interface DetectedCardObservation {
  bankName: string;
  last4: string;
  cardBrand?: string | null;
  inferredType?: AccountType | null;
  isAdditional?: boolean;
}

export interface CardDetectionSummary {
  candidates: DetectedCardCandidate[];
  bankCount: number;
}

export function normalizeBankForCardDetection(rawBank: string): {
  bank: AccountBank;
  bankNameCustom: string | null;
  bankLabel: string;
} {
  const trimmed = rawBank.trim();
  const upper = trimmed.toUpperCase();
  if (upper === 'BAC' || upper.includes('BAC CREDOMATIC')) {
    return { bank: 'BAC', bankNameCustom: null, bankLabel: 'BAC Credomatic' };
  }
  if (upper.includes('CUSCATL')) {
    return { bank: 'Cuscatlán', bankNameCustom: null, bankLabel: 'Banco Cuscatlán' };
  }
  for (const known of ALL_ACCOUNT_BANKS) {
    if (known !== 'Otro' && known.toUpperCase() === upper) {
      return { bank: known, bankNameCustom: null, bankLabel: known };
    }
  }
  return {
    bank: 'Otro',
    bankNameCustom: trimmed || null,
    bankLabel: trimmed || 'Otro',
  };
}

export function buildCardPairKey(
  bank: AccountBank,
  bankNameCustom: string | null | undefined,
  last4: string,
): string {
  const bKey = (bankNameCustom?.trim() || bank).toLowerCase();
  return `${bKey}|${last4}`;
}

/**
 * Agrega observaciones de tarjetas (desde gastos locales y/o escaneo multi-cuenta de Gmail)
 * usando la clave única `banco + últimos 4 dígitos`, excluyendo las tarjetas ya registradas.
 * Sin límite por banco ni por cuenta (solo tope de seguridad MAX_DETECTED_CARDS_SAFETY_LIMIT = 200).
 */
export function aggregateUnregisteredCardCandidates(
  observations: readonly DetectedCardObservation[],
  accounts: readonly Account[],
): CardDetectionSummary {
  const registeredKeys = new Set<string>();
  for (const acc of accounts) {
    const cleanLast4 = (acc.last4 ?? '').replace(/\D/g, '').slice(-4);
    if (cleanLast4.length === 4) {
      registeredKeys.add(buildCardPairKey(acc.bank, acc.bankNameCustom, cleanLast4));
    }
  }

  const candidates = new Map<string, DetectedCardCandidate>();

  for (const obs of observations) {
    const rawLast4 = (obs.last4 ?? '').replace(/\D/g, '').slice(-4);
    const rawBank = (obs.bankName ?? '').trim();
    if (rawLast4.length !== 4 || !rawBank) continue;

    const { bank, bankNameCustom, bankLabel } = normalizeBankForCardDetection(rawBank);
    const key = buildCardPairKey(bank, bankNameCustom, rawLast4);

    if (registeredKeys.has(key)) {
      continue;
    }

    const existing = candidates.get(key);
    const net = inferCardNetwork(obs.cardBrand);
    const obsType: AccountType =
      obs.inferredType === 'credito' || obs.inferredType === 'debito'
        ? obs.inferredType
        : 'por_confirmar';

    if (existing) {
      existing.txCount += 1;
      if (!existing.inferredNetwork && net) {
        existing.inferredNetwork = net;
      }
      if (existing.inferredType === 'por_confirmar' && obsType !== 'por_confirmar') {
        existing.inferredType = obsType;
      }
      if (obs.isAdditional) {
        existing.isAdditional = true;
      }
    } else if (candidates.size < MAX_DETECTED_CARDS_SAFETY_LIMIT) {
      candidates.set(key, {
        key,
        bank,
        bankNameCustom,
        bankLabel,
        last4: rawLast4,
        inferredNetwork: net,
        inferredType: obsType,
        isAdditional: Boolean(obs.isAdditional),
        txCount: 1,
      });
    }
  }

  const sorted = [...candidates.values()].sort((a, b) => {
    if (b.txCount !== a.txCount) return b.txCount - a.txCount;
    const bankCmp = a.bankLabel.localeCompare(b.bankLabel, 'es');
    if (bankCmp !== 0) return bankCmp;
    return a.last4.localeCompare(b.last4);
  });

  const uniqueBanks = new Set(sorted.map((c) => c.bankLabel.toLowerCase()));
  return {
    candidates: sorted,
    bankCount: uniqueBanks.size,
  };
}

/**
 * Detecta tarjetas no registradas a partir de los gastos ya guardados localmente
 * (banco + últimos 4 dígitos). Sin límite por banco ni por cuenta.
 */
export function detectUnregisteredCardsFromLocalTransactions(
  transactions: readonly Transaction[],
  accounts: readonly Account[],
): DetectedCardCandidate[] {
  const observations: DetectedCardObservation[] = [];

  for (const tx of transactions) {
    const rawLast4 = (tx.detectedLast4 ?? '').replace(/\D/g, '').slice(-4);
    const rawBank = (tx.detectedBank ?? '').trim();
    if (rawLast4.length !== 4 || !rawBank) continue;

    observations.push({
      bankName: rawBank,
      last4: rawLast4,
      cardBrand: tx.detectedCardBrand,
      inferredType: 'por_confirmar',
      isAdditional: tx.detectedCardHolder === 'adicional',
    });
  }

  return aggregateUnregisteredCardCandidates(observations, accounts).candidates;
}
