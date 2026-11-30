import { describe, expect, it } from 'vitest';
import { BackLayerStack } from '../../src/domain/backStack';

describe('BackLayerStack (pila de capas del gesto Atrás)', () => {
  it('respeta la prioridad: bloqueo > inactividad > dropdown > modal > hoja > guía > pantalla > raíz', () => {
    let now = 1000;
    const stack = new BackLayerStack({ clock: () => now, exitConfirmWindowMs: 2000 });
    const closed: string[] = [];

    stack.push({ id: 'sheet-1', kind: 'sheet', onBack: () => { closed.push('sheet-1'); } });
    stack.push({ id: 'modal-1', kind: 'modal', onBack: () => { closed.push('modal-1'); } });
    stack.push({ id: 'drop-1', kind: 'dropdown', onBack: () => { closed.push('drop-1'); } });

    // 1. Primero cierra el dropdown
    expect(stack.handleBack({ stackDepth: 2, isAtPrimaryRoot: false })).toEqual({
      action: 'closed_layer',
      kind: 'dropdown',
      id: 'drop-1',
    });
    // 2. Luego el modal
    expect(stack.handleBack({ stackDepth: 2, isAtPrimaryRoot: false })).toEqual({
      action: 'closed_layer',
      kind: 'modal',
      id: 'modal-1',
    });
    // 3. Luego la hoja inferior
    expect(stack.handleBack({ stackDepth: 2, isAtPrimaryRoot: false })).toEqual({
      action: 'closed_layer',
      kind: 'sheet',
      id: 'sheet-1',
    });
    expect(closed).toEqual(['drop-1', 'modal-1', 'sheet-1']);

    // 4. Pantalla secundaria -> pop_screen
    expect(stack.handleBack({ stackDepth: 2, isAtPrimaryRoot: false })).toEqual({
      action: 'pop_screen',
    });

    // 5. Otra pestaña principal -> go_root (Resumen)
    expect(stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: false })).toEqual({
      action: 'go_root',
    });

    // 6. En raíz (Resumen): primer atrás avisa, segundo dentro de 2 s minimiza
    expect(stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: true })).toEqual({
      action: 'warn_exit',
    });
    now += 1500;
    expect(stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: true })).toEqual({
      action: 'minimize',
    });
  });

  it('en raíz reinicia el aviso si pasaron más de 2 segundos', () => {
    let now = 5000;
    const stack = new BackLayerStack({ clock: () => now, exitConfirmWindowMs: 2000 });

    expect(stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: true })).toEqual({
      action: 'warn_exit',
    });
    now += 2500;
    expect(stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: true })).toEqual({
      action: 'warn_exit',
    });
  });

  it('en bloqueo minimiza siempre y en aviso de inactividad no hace nada', () => {
    const stack = new BackLayerStack();

    const removeInact = stack.push({ id: 'inact', kind: 'inactivity' });
    expect(stack.handleBack({ stackDepth: 2, isAtPrimaryRoot: false })).toEqual({
      action: 'noop',
    });

    // Bloqueo prevalece incluso si hay otras capas
    const removeLock = stack.push({ id: 'lock', kind: 'lock' });
    expect(stack.handleBack({ stackDepth: 2, isAtPrimaryRoot: false })).toEqual({
      action: 'minimize',
    });

    removeLock();
    removeInact();
  });

  it('en la guía retrocede al paso anterior y en el primer paso minimiza', () => {
    const stack = new BackLayerStack();
    let step = 2;
    stack.push({
      id: 'guide',
      kind: 'onboarding',
      onBack: () => {
        if (step > 0) {
          step -= 1;
          return true;
        }
        return false;
      },
    });

    expect(stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: true })).toEqual({
      action: 'closed_layer',
      kind: 'onboarding',
      id: 'guide',
    });
    expect(step).toBe(1);

    stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: true });
    expect(step).toBe(0);

    // En paso 0 -> minimiza
    expect(stack.handleBack({ stackDepth: 1, isAtPrimaryRoot: true })).toEqual({
      action: 'minimize',
    });
  });
});
