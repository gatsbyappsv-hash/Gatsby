/**
 * Lógica pura de la guía de bienvenida de Gatsby (máximo 7 pasos).
 * Garantiza migración sin fricción para usuarios existentes que ya tienen PIN o datos.
 */

import { getConnectedGmailAccounts } from './gmailAccounts';
import type {
  Account,
  AppSettings,
  BiweeklyBudget,
  SavingsGoal,
  Transaction,
} from './types';

export const ONBOARDING_TOTAL_STEPS = 7;
export const ONBOARDING_STEP_WELCOME = 0;
export const ONBOARDING_STEP_PIN = 1;
export const ONBOARDING_STEP_PREFS = 2;
export const ONBOARDING_STEP_GMAIL = 3;
export const ONBOARDING_STEP_CARDS = 4;
export const ONBOARDING_STEP_GOALS = 5;
export const ONBOARDING_STEP_DONE = 6;

export interface OnboardingSnapshotInput {
  settings: AppSettings;
  transactions: readonly Transaction[];
  accounts: readonly Account[];
  budget: BiweeklyBudget;
  savingsGoals: readonly SavingsGoal[];
}

export interface OnboardingEntryDecision {
  /** 'mandatory_flow' para instalaciones nuevas; 'none' para usuarios existentes o quienes ya terminaron. */
  mode: 'mandatory_flow' | 'none';
  /** Para usuarios existentes (con PIN o datos): ofrecer la guía UNA sola vez de forma opcional. */
  showOptionalPrompt: boolean;
  /** Paso inicial (0..6) al abrir la guía. */
  resumeStep: number;
}

export function hasConfiguredPin(settings: AppSettings): boolean {
  return Boolean(settings.pinEnabled && settings.pinHash && settings.pinSalt);
}

/**
 * Detecta si la persona ya usaba Gatsby antes de v1.3.0 (tiene PIN o cualquier dato propio).
 * A estos usuarios nunca se les impone la guía obligatoria ni se les borra nada.
 */
export function isExistingUser(input: OnboardingSnapshotInput): boolean {
  if (hasConfiguredPin(input.settings)) return true;
  if (input.transactions.length > 0) return true;
  if (input.accounts.length > 0) return true;
  if (input.budget.isConfigured) return true;
  if (input.savingsGoals.length > 0) return true;
  if (getConnectedGmailAccounts(input.settings).length > 0) return true;
  return false;
}

export function clampOnboardingStep(step: number): number {
  if (!Number.isFinite(step) || step < 0) return 0;
  if (step >= ONBOARDING_TOTAL_STEPS) return ONBOARDING_TOTAL_STEPS - 1;
  return Math.floor(step);
}

/**
 * Calcula qué paso reanudar si cerraron la app a medias.
 * Si todavía no existe PIN y el paso guardado superaba el paso de PIN, vuelve al paso del PIN.
 */
export function resolveOnboardingResumeStep(settings: AppSettings, isManualReplay = false): number {
  if (isManualReplay) return ONBOARDING_STEP_WELCOME;
  const saved = clampOnboardingStep(settings.onboardingStep ?? ONBOARDING_STEP_WELCOME);
  if (!hasConfiguredPin(settings) && saved > ONBOARDING_STEP_PIN) {
    return ONBOARDING_STEP_PIN;
  }
  return saved;
}

export function evaluateOnboardingEntry(input: OnboardingSnapshotInput): OnboardingEntryDecision {
  const { settings } = input;
  const existing = isExistingUser(input);

  if (settings.onboardingCompleted) {
    return {
      mode: 'none',
      showOptionalPrompt: false,
      resumeStep: ONBOARDING_STEP_WELCOME,
    };
  }

  if (existing) {
    // Usuario existente con PIN o datos: no bloquear con guía obligatoria; ofrecerla 1 vez opcionalmente.
    return {
      mode: 'none',
      showOptionalPrompt: !settings.onboardingOptionalPromptDismissed,
      resumeStep: ONBOARDING_STEP_WELCOME,
    };
  }

  // Instalación nueva sin PIN ni datos: abrir guía obligatoria desde el último paso guardado.
  return {
    mode: 'mandatory_flow',
    showOptionalPrompt: false,
    resumeStep: resolveOnboardingResumeStep(settings, false),
  };
}

export function canAdvanceOnboardingStep(step: number, hasPin: boolean): boolean {
  if (step === ONBOARDING_STEP_PIN) {
    return hasPin;
  }
  return step >= 0 && step < ONBOARDING_TOTAL_STEPS;
}

export function canSkipOnboardingStep(step: number): boolean {
  return (
    step === ONBOARDING_STEP_PREFS ||
    step === ONBOARDING_STEP_GMAIL ||
    step === ONBOARDING_STEP_CARDS ||
    step === ONBOARDING_STEP_GOALS
  );
}
