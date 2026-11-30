/**
 * Puente de ciclo de vida y botón atrás con @capacitor/app en Android
 * y respaldo estándar (visibilitychange) en navegador web.
 * Nunca llama App.exitApp(); siempre usa App.minimizeApp().
 */

import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function minimizeAppSafely(): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    await App.minimizeApp();
  } catch {
    // Entorno sin plugin nativo
  }
}

export function subscribeAppStateChanges(onStateChange: (isActive: boolean) => void): () => void {
  const cleanups: Array<() => void> = [];

  if (isNativePlatform()) {
    let removed = false;
    const handlePromise = App.addListener('appStateChange', (state) => {
      onStateChange(Boolean(state.isActive));
    });
    cleanups.push(() => {
      if (removed) return;
      removed = true;
      void handlePromise.then((h) => h.remove()).catch(() => {});
    });
  }

  if (typeof document !== 'undefined') {
    const onVis = () => {
      onStateChange(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVis);
    cleanups.push(() => document.removeEventListener('visibilitychange', onVis));
  }

  return () => {
    for (const fn of cleanups) {
      fn();
    }
  };
}

export function subscribeNativeBackButton(onBack: () => void): () => void {
  if (!isNativePlatform()) {
    return () => {};
  }
  let removed = false;
  const handlePromise = App.addListener('backButton', () => {
    onBack();
  });
  return () => {
    if (removed) return;
    removed = true;
    void handlePromise.then((h) => h.remove()).catch(() => {});
  };
}
