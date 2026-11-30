import { Capacitor, registerPlugin } from '@capacitor/core';
import { appSessionLock } from '../domain/sessionLock';

export interface AppSecurityPlugin {
  setHideInRecents(options: { enabled: boolean }): Promise<void>;
  isBiometricAvailable(): Promise<{ available: boolean }>;
  authenticateBiometric(options: { title: string; subtitle: string }): Promise<{ authenticated: boolean }>;
}

const NativeSecurity = registerPlugin<AppSecurityPlugin>('AppSecurity');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function applyHideInRecents(enabled: boolean): Promise<void> {
  if (isNativeAndroid()) {
    try {
      await NativeSecurity.setHideInRecents({ enabled });
    } catch {
      // Silencioso en caso de entorno sin plugin nativo registrado
    }
  }
}

export async function checkBiometricAvailability(): Promise<boolean> {
  if (!isNativeAndroid()) {
    return false;
  }
  try {
    const res = await NativeSecurity.isBiometricAvailable();
    return Boolean(res.available);
  } catch {
    return false;
  }
}

export async function promptBiometricUnlock(appName: string): Promise<boolean> {
  if (!isNativeAndroid()) {
    return false;
  }
  return appSessionLock.withLockSuppressed('biometric', async () => {
    try {
      const res = await NativeSecurity.authenticateBiometric({
        title: `Desbloquear ${appName}`,
        subtitle: 'Usa tu huella para abrir tus finanzas',
      });
      return Boolean(res.authenticated);
    } catch {
      return false;
    }
  });
}
