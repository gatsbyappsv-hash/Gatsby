import { describe, expect, it } from 'vitest';
import {
  formatCountdownMmSs,
  getPinLockoutRemainingMs,
  PIN_MAX_FREE_ATTEMPTS,
  registerPinFailure,
  resetPinAttempts,
  SessionLockController,
} from '../../src/domain/sessionLock';

describe('SessionLockController (bloqueo 30 s, reloj atrás, suppressLock e inactividad)', () => {
  it('bloquea al volver tras más de 30 s en segundo plano y no bloquea antes de 30 s', () => {
    let now = 1_000_000;
    const ctrl = new SessionLockController({
      clock: () => now,
      backgroundTimeoutMs: 30_000,
    });
    ctrl.setLockEnabled(true);

    // 25 s en segundo plano -> NO bloquea
    ctrl.onEnterBackground();
    now += 25_000;
    expect(ctrl.onReturnForeground()).toEqual({ shouldLock: false, reason: 'none' });
    expect(ctrl.getPhase()).toBe('active');

    // Exactamente 30 s -> NO bloquea (> 30 s)
    ctrl.onEnterBackground();
    now += 30_000;
    expect(ctrl.onReturnForeground()).toEqual({ shouldLock: false, reason: 'none' });

    // 31 s -> SÍ bloquea
    ctrl.onEnterBackground();
    now += 31_000;
    expect(ctrl.onReturnForeground()).toEqual({ shouldLock: true, reason: 'background_timeout' });
    expect(ctrl.getPhase()).toBe('locked');
  });

  it('bloquea igualmente si el reloj del dispositivo retrocedió', () => {
    let now = 2_000_000;
    const ctrl = new SessionLockController({ clock: () => now });
    ctrl.setLockEnabled(true);

    ctrl.onEnterBackground();
    now -= 5_000; // reloj hacia atrás
    expect(ctrl.onReturnForeground()).toEqual({ shouldLock: true, reason: 'clock_skew' });
    expect(ctrl.getPhase()).toBe('locked');
  });

  it('no bloquea ni arranca contador durante flujos suppressLock (Gmail, huella, instalador, archivos)', () => {
    let now = 5_000_000;
    const ctrl = new SessionLockController({
      clock: () => now,
      backgroundTimeoutMs: 30_000,
      inactivityTimeoutMs: 30_000,
    });
    ctrl.setLockEnabled(true);

    const releaseGmail = ctrl.suppressLock('gmail_oauth');
    const releaseBio = ctrl.suppressLock('biometric');
    expect(ctrl.isSuppressed()).toBe(true);

    ctrl.onEnterBackground();
    now += 120_000; // 2 minutos fuera durante login de Google
    expect(ctrl.onReturnForeground()).toEqual({ shouldLock: false, reason: 'none' });
    expect(ctrl.evaluateInactivity().phase).toBe('active');

    releaseGmail();
    expect(ctrl.isSuppressed()).toBe(true); // aún sigue biometric
    releaseBio();
    expect(ctrl.isSuppressed()).toBe(false);

    // Al liberar, el contador de inactividad arranca limpio desde cero
    now += 10_000;
    expect(ctrl.evaluateInactivity().phase).toBe('active');
  });

  it('pide bloqueo en arranque en frío si hay PIN y no está en guía obligatoria', () => {
    const ctrl = new SessionLockController();
    expect(ctrl.shouldRequireColdStartLock({ hasPin: true, onboardingActive: false })).toBe(true);
    expect(ctrl.shouldRequireColdStartLock({ hasPin: true, onboardingActive: true })).toBe(false);
    expect(ctrl.shouldRequireColdStartLock({ hasPin: false, onboardingActive: false })).toBe(false);
  });

  it('muestra aviso tras 30 s sin actividad, cuenta desde deadline y soporta Extender o Expirar', () => {
    let now = 10_000_000;
    const ctrl = new SessionLockController({
      clock: () => now,
      inactivityTimeoutMs: 30_000,
      inactivityCountdownMs: 30_000,
    });
    ctrl.setLockEnabled(true);

    // Actividad a los 20 s reinicia el contador
    now += 20_000;
    ctrl.recordActivity();
    now += 20_000;
    expect(ctrl.evaluateInactivity().phase).toBe('active');

    // A los 30 s sin actividad -> entra en aviso 00:30
    now += 10_000;
    const warn = ctrl.evaluateInactivity();
    expect(warn.phase).toBe('warning');
    expect(warn.remainingSeconds).toBe(30);
    expect(formatCountdownMmSs(warn.remainingSeconds)).toBe('00:30');

    // Salto brusco de 17 s (simula temporizadores retrasados): deadline sigue exacto -> 13 s
    now += 17_000;
    const mid = ctrl.evaluateInactivity();
    expect(mid.phase).toBe('warning');
    expect(mid.remainingSeconds).toBe(13);
    expect(formatCountdownMmSs(mid.remainingSeconds)).toBe('00:13');

    // Extender sesión vuelve a activo y reinicia
    ctrl.extendSession();
    expect(ctrl.getPhase()).toBe('active');
    now += 29_000;
    expect(ctrl.evaluateInactivity().phase).toBe('active');

    // Dejar expirar por completo -> bloquea y minimiza
    now += 1_000;
    expect(ctrl.evaluateInactivity().phase).toBe('warning');
    now += 30_000;
    const expired = ctrl.evaluateInactivity();
    expect(expired.phase).toBe('locked');
    expect(expired.shouldLockAndMinimize).toBe(true);
  });

  it('aplica espera creciente tras 5 fallos consecutivos de PIN y reinicia al acertar', () => {
    let state = resetPinAttempts();
    const t0 = 50_000;

    for (let i = 1; i < PIN_MAX_FREE_ATTEMPTS; i++) {
      state = registerPinFailure(state, t0);
      expect(getPinLockoutRemainingMs(state, t0)).toBe(0);
    }

    // 5to fallo -> 30 s
    state = registerPinFailure(state, t0);
    expect(getPinLockoutRemainingMs(state, t0)).toBe(30_000);

    // 6to fallo -> 60 s
    state = registerPinFailure(state, t0 + 31_000);
    expect(getPinLockoutRemainingMs(state, t0 + 31_000)).toBe(60_000);

    // Reset al ingresar PIN correcto
    state = resetPinAttempts();
    expect(state.failedAttempts).toBe(0);
    expect(getPinLockoutRemainingMs(state, t0 + 31_000)).toBe(0);
  });
});
