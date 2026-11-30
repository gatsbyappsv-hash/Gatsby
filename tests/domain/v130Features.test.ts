import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  canAdvanceOnboardingStep,
  canSkipOnboardingStep,
  evaluateOnboardingEntry,
  ONBOARDING_STEP_GMAIL,
  ONBOARDING_STEP_PIN,
  ONBOARDING_STEP_WELCOME,
  resolveOnboardingResumeStep,
} from '../../src/domain/onboarding';
import { resetPinAttempts } from '../../src/domain/sessionLock';
import { setLocale } from '../../src/i18n/i18n';
import { createDefaultBudget, createDefaultCategories, createDefaultSettings } from '../../src/repositories/seedData';
import { generateSalt, hashPin, validateAndBuildPinChange, verifyPin } from '../../src/services/securityService';
import { renderCategoryDropdown, splitCategoryLabel } from '../../src/ui/components/CategoryDropdown';
import { renderGloboMichito } from '../../src/ui/components/GloboMichito';
import { GUIDE_HAT_PALETTE, renderMichito } from '../../src/ui/components/Michito';

const ROOT = path.resolve(__dirname, '..', '..');

describe('v1.3.0: Categorías, Guía de bienvenida, Cambio de PIN y Sombrero de Michito', () => {
  it('divide nombres largos de categoría en etiqueta corta y texto secundario', () => {
    expect(splitCategoryLabel('Servicios (agua, luz, internet, teléfono)')).toEqual({
      primary: 'Servicios',
      secondary: 'agua, luz, internet, teléfono',
    });
    expect(splitCategoryLabel('Utilities (water, power, internet, phone)')).toEqual({
      primary: 'Utilities',
      secondary: 'water, power, internet, phone',
    });
    expect(splitCategoryLabel('Comida')).toEqual({
      primary: 'Comida',
      secondary: null,
    });

    setLocale('es');
    const cats = createDefaultCategories();
    const html = renderCategoryDropdown({
      id: 'test-cat',
      categories: cats,
      selectedValue: 'cat-servicios',
    });
    expect(html).toContain('role="listbox"');
    expect(html).toContain('role="option"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('Servicios');
    expect(html).toContain('agua, luz, internet, teléfono');

    setLocale('en');
    const htmlEn = renderCategoryDropdown({
      id: 'test-cat-en',
      categories: cats,
      selectedValue: 'cat-servicios',
    });
    expect(htmlEn).toContain('Utilities');
    expect(htmlEn).toContain('water, power, internet, phone');
    setLocale('es');
  });

  it('guía de bienvenida: usuarios nuevos entran al flujo obligatorio y existentes solo ven aviso opcional una vez', () => {
    const baseSettings = createDefaultSettings();
    const emptyBudget = createDefaultBudget();

    // Instalación limpia -> guía obligatoria desde paso 0
    const newUser = evaluateOnboardingEntry({
      settings: baseSettings,
      transactions: [],
      accounts: [],
      budget: emptyBudget,
      savingsGoals: [],
    });
    expect(newUser).toEqual({
      mode: 'mandatory_flow',
      showOptionalPrompt: false,
      resumeStep: ONBOARDING_STEP_WELCOME,
    });

    // Si cerró en paso 3 sin crear PIN, reanuda en paso de PIN
    expect(
      resolveOnboardingResumeStep({ ...baseSettings, onboardingStep: ONBOARDING_STEP_GMAIL }),
    ).toBe(ONBOARDING_STEP_PIN);

    // No se puede omitir ni avanzar sin PIN en el paso de PIN
    expect(canAdvanceOnboardingStep(ONBOARDING_STEP_PIN, false)).toBe(false);
    expect(canAdvanceOnboardingStep(ONBOARDING_STEP_PIN, true)).toBe(true);
    expect(canSkipOnboardingStep(ONBOARDING_STEP_PIN)).toBe(false);
    expect(canSkipOnboardingStep(ONBOARDING_STEP_GMAIL)).toBe(true);

    // Usuario existente con PIN -> nunca guía obligatoria; aviso opcional solo 1 vez
    const existingWithPin = evaluateOnboardingEntry({
      settings: { ...baseSettings, pinEnabled: true, pinHash: 'abc', pinSalt: 'def' },
      transactions: [],
      accounts: [],
      budget: emptyBudget,
      savingsGoals: [],
    });
    expect(existingWithPin).toEqual({
      mode: 'none',
      showOptionalPrompt: true,
      resumeStep: ONBOARDING_STEP_WELCOME,
    });

    // Tras descartar el aviso opcional, no vuelve a salir
    const dismissed = evaluateOnboardingEntry({
      settings: {
        ...baseSettings,
        pinEnabled: true,
        pinHash: 'abc',
        pinSalt: 'def',
        onboardingOptionalPromptDismissed: true,
      },
      transactions: [],
      accounts: [],
      budget: emptyBudget,
      savingsGoals: [],
    });
    expect(dismissed.showOptionalPrompt).toBe(false);
  });

  it('cambio seguro de PIN exige PIN actual, bloquea tras 5 fallos, rechaza PIN igual y conserva SHA-256 + salt', async () => {
    const salt = generateSalt();
    const hash = await hashPin('1234', salt);

    // 1. PIN actual incorrecto -> falla y suma intento
    let attempts = resetPinAttempts();
    const wrong = await validateAndBuildPinChange({
      hasExistingPin: true,
      currentSalt: salt,
      currentHash: hash,
      currentPinInput: '9999',
      newPinInput: '5678',
      confirmPinInput: '5678',
      attemptState: attempts,
      nowMs: 1000,
    });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) {
      expect(wrong.code).toBe('WRONG_CURRENT_PIN');
      attempts = wrong.attemptState;
    }

    // 2. Nuevo PIN igual al actual -> rechazado
    const same = await validateAndBuildPinChange({
      hasExistingPin: true,
      currentSalt: salt,
      currentHash: hash,
      currentPinInput: '1234',
      newPinInput: '1234',
      confirmPinInput: '1234',
      attemptState: resetPinAttempts(),
      nowMs: 2000,
    });
    expect(same.ok).toBe(false);
    if (!same.ok) expect(same.code).toBe('SAME_AS_CURRENT');

    // 3. Tras 5 fallos -> lockout activo impide incluso el PIN correcto durante la espera
    let lockedAttempts = resetPinAttempts();
    for (let i = 0; i < 5; i++) {
      const r = await validateAndBuildPinChange({
        hasExistingPin: true,
        currentSalt: salt,
        currentHash: hash,
        currentPinInput: '0000',
        newPinInput: '5678',
        confirmPinInput: '5678',
        attemptState: lockedAttempts,
        nowMs: 10_000,
      });
      if (!r.ok) lockedAttempts = r.attemptState;
    }
    const duringLockout = await validateAndBuildPinChange({
      hasExistingPin: true,
      currentSalt: salt,
      currentHash: hash,
      currentPinInput: '1234',
      newPinInput: '5678',
      confirmPinInput: '5678',
      attemptState: lockedAttempts,
      nowMs: 15_000,
    });
    expect(duringLockout.ok).toBe(false);
    if (!duringLockout.ok) expect(duringLockout.code).toBe('LOCKED_OUT');

    // 4. Cambio válido tras pasar la espera -> nuevo hash/salt SHA-256 verificable
    const okRes = await validateAndBuildPinChange({
      hasExistingPin: true,
      currentSalt: salt,
      currentHash: hash,
      currentPinInput: '1234',
      newPinInput: '5678',
      confirmPinInput: '5678',
      attemptState: lockedAttempts,
      nowMs: 50_000,
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.pinHash).not.toBe('5678');
      expect(await verifyPin('5678', okRes.pinSalt, okRes.pinHash)).toBe(true);
      expect(await verifyPin('1234', okRes.pinSalt, okRes.pinHash)).toBe(false);
    }
  });

  it('el sombrero salacot aparece SOLO en Michito original con guide=true (nunca en Resumen, otras mascotas ni ícono)', () => {
    const guideSvg = renderMichito({ mood: 'contento', petId: 'michito', guide: true });
    expect(guideSvg).toContain('data-michito-guide-hat="true"');
    expect(guideSvg).toContain(GUIDE_HAT_PALETTE.outline);
    expect(guideSvg).toContain(GUIDE_HAT_PALETTE.beige);
    expect(guideSvg).toContain(GUIDE_HAT_PALETTE.shadow);
    expect(guideSvg).toContain(GUIDE_HAT_PALETTE.band);
    expect(guideSvg).toContain('image-rendering:pixelated');

    // Sin guide=true -> NUNCA sombrero
    const normalSvg = renderMichito({ mood: 'contento', petId: 'michito' });
    expect(normalSvg).not.toContain('data-michito-guide-hat');

    // Otras mascotas -> NUNCA sombrero aunque se pase guide=true
    for (const other of ['negro', 'blanco', 'gris', 'naranja', 'atigrado'] as const) {
      const otherSvg = renderMichito({ mood: 'contento', petId: other, guide: true });
      expect(otherSvg).not.toContain('data-michito-guide-hat');
    }

    // Globo de Resumen -> NUNCA sombrero
    const summaryBubble = renderGloboMichito({ mood: 'contento', text: 'Hola' });
    expect(summaryBubble).not.toContain('data-michito-guide-hat');

    // Ícono de la app -> NUNCA sombrero
    const appIconSvg = readFileSync(path.join(ROOT, 'gatsby-icon.svg'), 'utf8');
    expect(appIconSvg).not.toContain('data-michito-guide-hat');
  });
});
