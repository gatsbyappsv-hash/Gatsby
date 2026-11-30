/**
 * Lógica pura de bloqueo por segundo plano, inactividad y límite de intentos de PIN.
 * Diseñada con reloj inyectable (`clock`) para pruebas deterministas sin esperas reales.
 */

import { APP_CONFIG } from '../config/appConfig';

export type SessionPhase = 'active' | 'warning' | 'locked';

export interface SessionLockOptions {
  clock?: () => number;
  backgroundTimeoutMs?: number;
  inactivityTimeoutMs?: number;
  inactivityCountdownMs?: number;
}

export interface ForegroundResumeOutcome {
  shouldLock: boolean;
  reason: 'none' | 'background_timeout' | 'clock_skew';
}

export interface InactivityTickOutcome {
  phase: SessionPhase;
  /** Segundos restantes del aviso (0..30) cuando está en fase 'warning'. */
  remainingSeconds: number;
  /** True justo cuando el contador llega a 00:00 y debe bloquearse + minimizarse la app. */
  shouldLockAndMinimize: boolean;
}

export class SessionLockController {
  private readonly clock: () => number;
  private readonly backgroundTimeoutMs: number;
  private readonly inactivityTimeoutMs: number;
  private readonly inactivityCountdownMs: number;

  private lockEnabled = false;
  private phase: SessionPhase = 'active';
  private backgroundedAtMs: number | null = null;
  private lastActivityAtMs: number;
  private warningDeadlineMs: number | null = null;
  private readonly suppressReasons = new Map<string, number>();

  constructor(options?: SessionLockOptions) {
    this.clock = options?.clock ?? (() => Date.now());
    this.backgroundTimeoutMs = options?.backgroundTimeoutMs ?? APP_CONFIG.BACKGROUND_LOCK_TIMEOUT_MS;
    this.inactivityTimeoutMs = options?.inactivityTimeoutMs ?? APP_CONFIG.INACTIVITY_TIMEOUT_MS;
    this.inactivityCountdownMs =
      options?.inactivityCountdownMs ?? APP_CONFIG.INACTIVITY_COUNTDOWN_MS;
    this.lastActivityAtMs = this.clock();
  }

  setLockEnabled(enabled: boolean): void {
    this.lockEnabled = enabled;
    if (!enabled) {
      this.backgroundedAtMs = null;
      this.warningDeadlineMs = null;
      if (this.phase !== 'active') {
        this.phase = 'active';
      }
    }
  }

  isLockEnabled(): boolean {
    return this.lockEnabled;
  }

  getPhase(): SessionPhase {
    return this.phase;
  }

  getWarningDeadlineMs(): number | null {
    return this.warningDeadlineMs;
  }

  /**
   * Activa una supresión explícita (ej. 'gmail_oauth', 'biometric', 'apk_installer',
   * 'apk_permission', 'file_picker', 'update_download', 'onboarding').
   * Devuelve una función para liberar exactamente esa supresión.
   */
  suppressLock(reason: string): () => void {
    const prev = this.suppressReasons.get(reason) ?? 0;
    this.suppressReasons.set(reason, prev + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.suppressReasons.get(reason) ?? 0;
      if (cur <= 1) {
        this.suppressReasons.delete(reason);
      } else {
        this.suppressReasons.set(reason, cur - 1);
      }
      // Al volver de un flujo suprimido, reiniciar reloj de actividad y limpiar marca de segundo plano
      if (!this.isSuppressed()) {
        this.backgroundedAtMs = null;
        this.lastActivityAtMs = this.clock();
      }
    };
  }

  async withLockSuppressed<T>(reason: string, fn: () => Promise<T>): Promise<T> {
    const release = this.suppressLock(reason);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  isSuppressed(): boolean {
    return this.suppressReasons.size > 0;
  }

  getActiveSuppressionReasons(): string[] {
    return [...this.suppressReasons.keys()];
  }

  /**
   * Determina si el arranque en frío debe pedir PIN/huella antes de mostrar contenido.
   */
  shouldRequireColdStartLock(params: { hasPin: boolean; onboardingActive: boolean }): boolean {
    return params.hasPin && !params.onboardingActive;
  }

  /**
   * Llamar cuando la app pasa a segundo plano (appStateChange false o visibilitychange hidden).
   */
  onEnterBackground(): void {
    if (!this.lockEnabled || this.phase === 'locked' || this.isSuppressed()) {
      return;
    }
    if (this.backgroundedAtMs === null) {
      this.backgroundedAtMs = this.clock();
    }
  }

  /**
   * Llamar cuando la app regresa a primer plano.
   * Bloquea si pasaron más de `backgroundTimeoutMs` o si el reloj retrocedió (`now < backgroundedAtMs`).
   */
  onReturnForeground(): ForegroundResumeOutcome {
    if (!this.lockEnabled || this.phase === 'locked') {
      this.backgroundedAtMs = null;
      return { shouldLock: false, reason: 'none' };
    }
    if (this.isSuppressed()) {
      this.backgroundedAtMs = null;
      this.lastActivityAtMs = this.clock();
      return { shouldLock: false, reason: 'none' };
    }

    const bgAt = this.backgroundedAtMs;
    this.backgroundedAtMs = null;
    if (bgAt === null) {
      return { shouldLock: false, reason: 'none' };
    }

    const now = this.clock();
    if (now < bgAt) {
      this.markLocked();
      return { shouldLock: true, reason: 'clock_skew' };
    }

    if (now - bgAt > this.backgroundTimeoutMs) {
      this.markLocked();
      return { shouldLock: true, reason: 'background_timeout' };
    }

    return { shouldLock: false, reason: 'none' };
  }

  /**
   * Registra interacción del usuario (pointerdown, touchstart, scroll, keydown, teclear monto).
   */
  recordActivity(): void {
    if (this.phase !== 'active') return;
    this.lastActivityAtMs = this.clock();
  }

  /**
   * Evalúa inactividad con la app abierta y calcula el contador regresivo desde `warningDeadlineMs`.
   */
  evaluateInactivity(): InactivityTickOutcome {
    if (!this.lockEnabled || this.phase === 'locked') {
      return { phase: this.phase, remainingSeconds: 0, shouldLockAndMinimize: false };
    }

    const now = this.clock();

    if (this.isSuppressed()) {
      // Pausar inactividad durante flujos suprimidos (guía, descargas, login Google, biometría, etc.)
      this.lastActivityAtMs = now;
      if (this.phase === 'warning') {
        this.phase = 'active';
        this.warningDeadlineMs = null;
      }
      return { phase: 'active', remainingSeconds: 0, shouldLockAndMinimize: false };
    }

    if (this.phase === 'active') {
      if (now < this.lastActivityAtMs) {
        // Reloj retrocedió con la app abierta -> mostrar aviso de inmediato por seguridad
        this.phase = 'warning';
        this.warningDeadlineMs = now + this.inactivityCountdownMs;
        return {
          phase: 'warning',
          remainingSeconds: Math.ceil(this.inactivityCountdownMs / 1000),
          shouldLockAndMinimize: false,
        };
      }
      if (now - this.lastActivityAtMs >= this.inactivityTimeoutMs) {
        this.phase = 'warning';
        this.warningDeadlineMs = now + this.inactivityCountdownMs;
        return {
          phase: 'warning',
          remainingSeconds: Math.ceil(this.inactivityCountdownMs / 1000),
          shouldLockAndMinimize: false,
        };
      }
      return { phase: 'active', remainingSeconds: 0, shouldLockAndMinimize: false };
    }

    // phase === 'warning'
    const deadline = this.warningDeadlineMs ?? now;
    const remainingMs = deadline - now;
    if (remainingMs <= 0) {
      this.markLocked();
      return { phase: 'locked', remainingSeconds: 0, shouldLockAndMinimize: true };
    }

    return {
      phase: 'warning',
      remainingSeconds: Math.min(
        Math.ceil(this.inactivityCountdownMs / 1000),
        Math.ceil(remainingMs / 1000),
      ),
      shouldLockAndMinimize: false,
    };
  }

  /**
   * "Extender sesión": cierra el aviso y reinicia el reloj de actividad.
   */
  extendSession(): void {
    this.phase = 'active';
    this.warningDeadlineMs = null;
    this.lastActivityAtMs = this.clock();
  }

  /**
   * Marca la sesión como bloqueada (pantalla de bloqueo visible).
   */
  markLocked(): void {
    this.phase = 'locked';
    this.warningDeadlineMs = null;
    this.backgroundedAtMs = null;
  }

  /**
   * Marca la sesión como desbloqueada tras validar PIN o huella.
   */
  markUnlocked(): void {
    this.phase = 'active';
    this.warningDeadlineMs = null;
    this.backgroundedAtMs = null;
    this.lastActivityAtMs = this.clock();
  }
}

export function formatCountdownMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// --- Límite de intentos de PIN con espera creciente tras 5 fallos ---

export const PIN_MAX_FREE_ATTEMPTS = 5;
const PIN_BACKOFF_SECONDS = [30, 60, 120, 300, 600] as const;

export interface PinAttemptState {
  failedAttempts: number;
  lockoutUntilMs: number | null;
}

export function getPinLockoutRemainingMs(state: PinAttemptState, nowMs: number): number {
  if (!state.lockoutUntilMs) return 0;
  return Math.max(0, state.lockoutUntilMs - nowMs);
}

export function registerPinFailure(state: PinAttemptState, nowMs: number): PinAttemptState {
  const nextAttempts = (state.failedAttempts || 0) + 1;
  if (nextAttempts < PIN_MAX_FREE_ATTEMPTS) {
    return {
      failedAttempts: nextAttempts,
      lockoutUntilMs: null,
    };
  }
  const tierIdx = Math.min(
    PIN_BACKOFF_SECONDS.length - 1,
    nextAttempts - PIN_MAX_FREE_ATTEMPTS,
  );
  const waitMs = PIN_BACKOFF_SECONDS[tierIdx] * 1000;
  return {
    failedAttempts: nextAttempts,
    lockoutUntilMs: nowMs + waitMs,
  };
}

export function resetPinAttempts(): PinAttemptState {
  return {
    failedAttempts: 0,
    lockoutUntilMs: null,
  };
}

export const appSessionLock = new SessionLockController();
