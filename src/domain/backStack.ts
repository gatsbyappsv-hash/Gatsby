/**
 * Pila pura de capas para el gesto y botón Atrás.
 *
 * Orden de prioridad (de mayor a menor):
 * 1. lock       -> minimiza la app (nunca cierra sesión ni sale por exitApp).
 * 2. inactivity -> no hace nada (el usuario debe elegir Extender o Bloquear).
 * 3. dropdown   -> cierra el menú desplegable abierto.
 * 4. modal      -> cierra el modal o diálogo abierto.
 * 5. sheet      -> cierra la hoja inferior abierta.
 * 6. onboarding -> retrocede un paso en la guía (si está en el paso 0, minimiza).
 * 7. Navegación de pantallas (delegada al controlador: secundaria -> raíz -> doble atrás en 2 s minimiza).
 */

import { APP_CONFIG } from '../config/appConfig';

export type BackLayerKind = 'lock' | 'inactivity' | 'dropdown' | 'modal' | 'sheet' | 'onboarding';

export interface BackLayerEntry {
  id: string;
  kind: BackLayerKind;
  /**
   * Llamado al pulsar atrás sobre esta capa.
   * Para `onboarding`, devolver `true` si retrocedió un paso o `false` si ya estaba en el primer paso.
   */
  onBack?: () => boolean | void;
}

export type BackDispatchResult =
  | { action: 'minimize' }
  | { action: 'noop' }
  | { action: 'closed_layer'; kind: BackLayerKind; id: string }
  | { action: 'pop_screen' }
  | { action: 'go_root' }
  | { action: 'warn_exit' };

export interface NavigationBackContext {
  /** Cantidad de pantallas en la pila actual (>= 1). */
  stackDepth: number;
  /** Si la pantalla actual es la raíz principal (Resumen). */
  isAtPrimaryRoot: boolean;
}

const LAYER_PRIORITY: Record<BackLayerKind, number> = {
  lock: 100,
  inactivity: 90,
  dropdown: 70,
  modal: 60,
  sheet: 50,
  onboarding: 40,
};

export class BackLayerStack {
  private layers: BackLayerEntry[] = [];
  private lastRootBackAtMs: number | null = null;
  private readonly clock: () => number;
  private readonly exitConfirmWindowMs: number;

  constructor(options?: { clock?: () => number; exitConfirmWindowMs?: number }) {
    this.clock = options?.clock ?? (() => Date.now());
    this.exitConfirmWindowMs = options?.exitConfirmWindowMs ?? APP_CONFIG.BACK_EXIT_CONFIRM_MS;
  }

  push(entry: BackLayerEntry): () => void {
    this.remove(entry.id);
    this.layers.push(entry);
    return () => this.remove(entry.id);
  }

  remove(id: string): void {
    this.layers = this.layers.filter((l) => l.id !== id);
  }

  hasKind(kind: BackLayerKind): boolean {
    return this.layers.some((l) => l.kind === kind);
  }

  getActiveLayers(): readonly BackLayerEntry[] {
    return this.layers;
  }

  resetRootBackConfirm(): void {
    this.lastRootBackAtMs = null;
  }

  /**
   * Resuelve qué debe ocurrir ante un gesto o botón atrás.
   */
  handleBack(nav: NavigationBackContext): BackDispatchResult {
    // 1. Pantalla de bloqueo siempre tiene máxima prioridad: atrás minimiza
    if (this.hasKind('lock')) {
      return { action: 'minimize' };
    }

    // 2. Aviso de inactividad: atrás no hace nada
    if (this.hasKind('inactivity')) {
      return { action: 'noop' };
    }

    // 3. Buscar la capa interactiva de mayor prioridad (y más reciente dentro de esa prioridad)
    let bestIdx = -1;
    let bestPriority = -1;
    for (let i = 0; i < this.layers.length; i++) {
      const p = LAYER_PRIORITY[this.layers[i].kind];
      if (p >= bestPriority) {
        bestPriority = p;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      const top = this.layers[bestIdx];
      this.lastRootBackAtMs = null;

      if (top.kind === 'onboarding') {
        const handled = top.onBack ? top.onBack() : false;
        if (handled === true) {
          return { action: 'closed_layer', kind: 'onboarding', id: top.id };
        }
        return { action: 'minimize' };
      }

      // dropdown, modal o sheet: retirar y ejecutar cierre
      this.layers.splice(bestIdx, 1);
      top.onBack?.();
      return { action: 'closed_layer', kind: top.kind, id: top.id };
    }

    // 4. Pantalla secundaria -> volver a la pantalla anterior del historial
    if (nav.stackDepth > 1) {
      this.lastRootBackAtMs = null;
      return { action: 'pop_screen' };
    }

    // 5. Otra pestaña principal -> volver a Resumen (raíz)
    if (!nav.isAtPrimaryRoot) {
      this.lastRootBackAtMs = null;
      return { action: 'go_root' };
    }

    // 6. En la raíz (Resumen): primer atrás avisa; segundo dentro de 2 s minimiza
    const now = this.clock();
    if (
      this.lastRootBackAtMs !== null &&
      now >= this.lastRootBackAtMs &&
      now - this.lastRootBackAtMs <= this.exitConfirmWindowMs
    ) {
      this.lastRootBackAtMs = null;
      return { action: 'minimize' };
    }

    this.lastRootBackAtMs = now;
    return { action: 'warn_exit' };
  }
}

export const appBackStack = new BackLayerStack();
