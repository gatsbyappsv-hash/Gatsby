import { Capacitor, registerPlugin } from '@capacitor/core';
import { APP_CONFIG } from '../config/appConfig';
import { appSessionLock } from '../domain/sessionLock';
import { tr } from '../i18n/i18n';

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export type GmailAuthErrorCode =
  | 'NO_INTERNET'
  | 'PERMISSION_DENIED'
  | 'ACCESS_REVOKED'
  | 'RESOLUTION_REQUIRED'
  | 'CONFIG_ERROR'
  | 'ACCESS_TEMP_DISABLED'
  | 'NOT_ANDROID'
  | 'AUTH_ERROR';

export interface GmailTokenPayload {
  accessToken: string;
  grantedScopes: string[];
  email?: string;
}

export interface DeviceBuildInfo {
  isDebug: boolean;
  appVersion: string;
  androidVersion: string;
  deviceModel: string;
  packageName?: string;
  googleClientId?: string;
  signingSha1?: string;
}

export type GmailAuthOutcome =
  | { ok: true; data: GmailTokenPayload }
  | { ok: false; code: GmailAuthErrorCode; message: string; diagnostic?: string };

export interface GmailAuthNativePlugin {
  connectGmail(options?: { email?: string }): Promise<GmailTokenPayload>;
  getAccessTokenSilent(options?: { email?: string }): Promise<GmailTokenPayload>;
  refreshAccessToken(options: { email: string; staleToken?: string }): Promise<GmailTokenPayload>;
  disconnectGmail(options?: { email?: string }): Promise<void>;
  scheduleBackgroundSync(options?: { intervalMinutes?: number }): Promise<void>;
  cancelBackgroundSync(): Promise<void>;
  getBuildInfo(): Promise<DeviceBuildInfo>;
  logDiagnostic(options: {
    level?: 'info' | 'warn' | 'error';
    message: string;
    tag?: 'BudgieGmailAuth' | 'BudgieMailParse';
  }): Promise<void>;
}

const NativeGmailAuth = registerPlugin<GmailAuthNativePlugin>('GmailAuth');

export function getGmailErrorMessage(code: GmailAuthErrorCode): string {
  switch (code) {
    case 'NO_INTERNET':
      return tr('gmail.errNoInternet');
    case 'PERMISSION_DENIED':
      return tr('gmail.errCanceled');
    case 'ACCESS_REVOKED':
    case 'RESOLUTION_REQUIRED':
      return tr('gmail.errAccessRevoked');
    case 'CONFIG_ERROR':
      return tr('gmail.errConfig');
    case 'ACCESS_TEMP_DISABLED':
      return tr('gmail.errTempDisabled');
    case 'NOT_ANDROID':
      return tr('gmail.errNotAndroid');
    default:
      return tr('gmail.errGeneric');
  }
}

export function extractNativeErrorDiagnostic(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const code = (err as { code?: unknown }).code;
  const message = (err as { message?: unknown }).message;
  const parts: string[] = [];
  if (typeof code === 'string' && code.trim()) {
    parts.push(`[${code.trim()}]`);
  }
  if (typeof message === 'string' && message.trim()) {
    parts.push(message.trim());
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

export function mapNativeAuthError(err: unknown): GmailAuthErrorCode {
  if (err && typeof err === 'object') {
    const code = (err as { code?: unknown }).code;
    if (
      code === 'NO_INTERNET' ||
      code === 'PERMISSION_DENIED' ||
      code === 'ACCESS_REVOKED' ||
      code === 'RESOLUTION_REQUIRED' ||
      code === 'CONFIG_ERROR' ||
      code === 'ACCESS_TEMP_DISABLED' ||
      code === 'NOT_ANDROID' ||
      code === 'AUTH_ERROR'
    ) {
      return code;
    }
    const msg = String((err as { message?: unknown }).message ?? '').toUpperCase();
    if (msg.includes('NO_INTERNET') || msg.includes('NETWORK')) return 'NO_INTERNET';
    if (
      msg.includes('ACCESS_BLOCKED') ||
      msg.includes('ACCESS_TEMP_DISABLED') ||
      msg.includes('USER_CAP') ||
      msg.includes('LIMIT_EXCEEDED') ||
      msg.includes('APP_NOT_VERIFIED') ||
      msg.includes('ORG_INTERNAL')
    ) {
      return 'ACCESS_TEMP_DISABLED';
    }
    if (msg.includes('DEVELOPER_ERROR') || msg.includes('12500') || msg.includes('CONFIG_ERROR')) {
      return 'CONFIG_ERROR';
    }
    if (msg.includes('RESOLUTION_REQUIRED') || msg.includes('HASRESOLUTION=TRUE')) {
      return 'RESOLUTION_REQUIRED';
    }
    if (msg.includes('ACCESS_REVOKED') || msg.includes('REVOKED')) return 'ACCESS_REVOKED';
    if (msg.includes('PERMISSION_DENIED') || msg.includes('CANCEL')) return 'PERMISSION_DENIED';
  }
  return 'AUTH_ERROR';
}

export interface GmailAuthAdapter {
  isAndroid(): boolean;
  isOnline(): boolean;
  connectGmail(email?: string): Promise<GmailTokenPayload>;
  getAccessTokenSilent(email?: string): Promise<GmailTokenPayload>;
  refreshAccessToken?(email: string, staleToken?: string): Promise<GmailTokenPayload>;
  disconnectGmail(email?: string): Promise<void>;
  scheduleBackgroundSync?(intervalMinutes: number): Promise<void>;
  cancelBackgroundSync?(): Promise<void>;
  getBuildInfo?(): Promise<DeviceBuildInfo>;
  logDiagnostic?(
    level: 'info' | 'warn' | 'error',
    message: string,
    tag?: 'BudgieGmailAuth' | 'BudgieMailParse',
  ): Promise<void>;
}

const defaultAdapter: GmailAuthAdapter = {
  isAndroid: () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android',
  // No confiar en navigator.onLine (falsos negativos en WebView Android); el chequeo real ocurre en nativo/red.
  isOnline: () => true,
  connectGmail: (email?: string) => NativeGmailAuth.connectGmail(email ? { email } : {}),
  getAccessTokenSilent: (email?: string) =>
    NativeGmailAuth.getAccessTokenSilent(email ? { email } : {}),
  refreshAccessToken: (email: string, staleToken?: string) =>
    NativeGmailAuth.refreshAccessToken({ email, staleToken }),
  disconnectGmail: (email?: string) => NativeGmailAuth.disconnectGmail(email ? { email } : {}),
  scheduleBackgroundSync: (intervalMinutes: number) =>
    NativeGmailAuth.scheduleBackgroundSync({ intervalMinutes }),
  cancelBackgroundSync: () => NativeGmailAuth.cancelBackgroundSync(),
  getBuildInfo: () => NativeGmailAuth.getBuildInfo(),
  logDiagnostic: (level, message, tag) => NativeGmailAuth.logDiagnostic({ level, message, tag }),
};

export interface GmailAuthCallOptions {
  email?: string;
  adapter?: GmailAuthAdapter;
}

function isGmailAuthAdapter(val: unknown): val is GmailAuthAdapter {
  return Boolean(val && typeof val === 'object' && typeof (val as GmailAuthAdapter).connectGmail === 'function');
}

function resolveCallArgs(
  arg?: GmailAuthAdapter | GmailAuthCallOptions,
): { email?: string; adapter: GmailAuthAdapter } {
  if (!arg) return { adapter: defaultAdapter };
  if (isGmailAuthAdapter(arg)) return { adapter: arg };
  return {
    email: arg.email?.trim().toLowerCase() || undefined,
    adapter: arg.adapter ?? defaultAdapter,
  };
}

/**
 * Conecta una cuenta de Gmail con permiso gmail.readonly.
 * - Si se pasa `email`: solicita autorización directamente para esa cuenta (reconexión).
 * - Si no se pasa `email`: abre el selector de cuenta Google para agregar otra cuenta.
 */
export async function connectGmailAccount(
  arg?: GmailAuthAdapter | GmailAuthCallOptions,
): Promise<GmailAuthOutcome> {
  const { email, adapter } = resolveCallArgs(arg);

  if (!adapter.isAndroid()) {
    return {
      ok: false,
      code: 'NOT_ANDROID',
      message: getGmailErrorMessage('NOT_ANDROID'),
    };
  }
  if (!adapter.isOnline()) {
    return {
      ok: false,
      code: 'NO_INTERNET',
      message: getGmailErrorMessage('NO_INTERNET'),
    };
  }

  return appSessionLock.withLockSuppressed('gmail_oauth', async () => {
    try {
      const data = await adapter.connectGmail(email);
      if (!data.accessToken || !data.grantedScopes?.includes(GMAIL_READONLY_SCOPE)) {
        return {
          ok: false,
          code: 'PERMISSION_DENIED',
          message: getGmailErrorMessage('PERMISSION_DENIED'),
          diagnostic: 'connectGmail resolvió sin accessToken o sin el scope gmail.readonly.',
        };
      }
      if (adapter.scheduleBackgroundSync) {
        await adapter.scheduleBackgroundSync(APP_CONFIG.SYNC_INTERVAL_MINUTES).catch(() => {});
      }
      return { ok: true, data };
    } catch (err) {
      const code = mapNativeAuthError(err);
      const diagnostic = extractNativeErrorDiagnostic(err);
      return {
        ok: false,
        code,
        message: getGmailErrorMessage(code),
        diagnostic,
      };
    }
  });
}

/**
 * Obtiene un token de acceso de Gmail sin mostrar pantallas para una cuenta específica.
 */
export async function getGmailAccessTokenSilent(
  arg?: GmailAuthAdapter | GmailAuthCallOptions,
): Promise<GmailAuthOutcome> {
  const { email, adapter } = resolveCallArgs(arg);

  if (!adapter.isAndroid()) {
    return {
      ok: false,
      code: 'NOT_ANDROID',
      message: getGmailErrorMessage('NOT_ANDROID'),
    };
  }
  if (!adapter.isOnline()) {
    return {
      ok: false,
      code: 'NO_INTERNET',
      message: getGmailErrorMessage('NO_INTERNET'),
    };
  }

  try {
    const data = await adapter.getAccessTokenSilent(email);
    if (!data.accessToken || !data.grantedScopes?.includes(GMAIL_READONLY_SCOPE)) {
      return {
        ok: false,
        code: 'ACCESS_REVOKED',
        message: getGmailErrorMessage('ACCESS_REVOKED'),
      };
    }
    return { ok: true, data };
  } catch (err) {
    const code = mapNativeAuthError(err);
    const diagnostic = extractNativeErrorDiagnostic(err);
    return {
      ok: false,
      code,
      message: getGmailErrorMessage(code),
      diagnostic,
    };
  }
}

/**
 * Limpia un token rechazado con HTTP 401 en Play Services y SecureTokenStore,
 * y solicita un token nuevo una vez para esa cuenta.
 */
export async function refreshGmailAccessTokenAfter401(params: {
  email: string;
  staleToken?: string;
  adapter?: GmailAuthAdapter;
}): Promise<GmailAuthOutcome> {
  const adapter = params.adapter ?? defaultAdapter;
  const email = params.email.trim().toLowerCase();

  if (!adapter.isAndroid()) {
    return {
      ok: false,
      code: 'NOT_ANDROID',
      message: getGmailErrorMessage('NOT_ANDROID'),
    };
  }
  if (!adapter.isOnline()) {
    return {
      ok: false,
      code: 'NO_INTERNET',
      message: getGmailErrorMessage('NO_INTERNET'),
    };
  }

  try {
    const data = adapter.refreshAccessToken
      ? await adapter.refreshAccessToken(email, params.staleToken)
      : await adapter.getAccessTokenSilent(email);
    if (!data.accessToken || !data.grantedScopes?.includes(GMAIL_READONLY_SCOPE)) {
      return {
        ok: false,
        code: 'ACCESS_REVOKED',
        message: getGmailErrorMessage('ACCESS_REVOKED'),
      };
    }
    return { ok: true, data };
  } catch (err) {
    const code = mapNativeAuthError(err);
    const diagnostic = extractNativeErrorDiagnostic(err);
    return {
      ok: false,
      code,
      message: getGmailErrorMessage(code),
      diagnostic,
    };
  }
}

/**
 * Envía un evento de diagnóstico técnico (sin tokens ni correos) al logcat BudgieGmailAuth.
 */
export function logGmailAuthDiagnostic(
  message: string,
  level: 'info' | 'warn' | 'error' = 'warn',
  adapter: GmailAuthAdapter = defaultAdapter,
): void {
  if (!adapter.isAndroid() || !adapter.logDiagnostic) return;
  void adapter.logDiagnostic(level, message, 'BudgieGmailAuth').catch(() => {});
}

/**
 * Envía un evento de diagnóstico de lectura de correos (tag BudgieMailParse) sin correos,
 * sin montos ni números de tarjeta.
 */
export function logMailParseDiagnostic(
  message: string,
  level: 'info' | 'warn' | 'error' = 'info',
  adapter: GmailAuthAdapter = defaultAdapter,
): void {
  if (!adapter.isAndroid() || !adapter.logDiagnostic) return;
  void adapter.logDiagnostic(level, message, 'BudgieMailParse').catch(() => {});
}

/**
 * Desconecta una cuenta específica (si se indica `email`) o todas las cuentas (si `email` se omite).
 */
export async function disconnectGmailAccount(
  arg?: GmailAuthAdapter | GmailAuthCallOptions,
): Promise<void> {
  const { email, adapter } = resolveCallArgs(arg);
  if (!adapter.isAndroid()) {
    return;
  }
  try {
    await adapter.disconnectGmail(email);
  } catch {
    // Limpieza silenciosa del estado local
  }
}

export async function ensureBackgroundSyncScheduled(
  adapter: GmailAuthAdapter = defaultAdapter,
): Promise<void> {
  if (!adapter.isAndroid() || !adapter.scheduleBackgroundSync) return;
  try {
    await adapter.scheduleBackgroundSync(APP_CONFIG.SYNC_INTERVAL_MINUTES);
  } catch {
    // Ignorar fallo silenciosamente
  }
}

/**
 * Devuelve datos técnicos del dispositivo (versión de app, Android, modelo e idioma).
 * Nunca incluye información financiera ni correos.
 */
export async function getDeviceTechnicalInfo(
  adapter: GmailAuthAdapter = defaultAdapter,
): Promise<DeviceBuildInfo> {
  if (adapter.isAndroid() && adapter.getBuildInfo) {
    try {
      return await adapter.getBuildInfo();
    } catch {
      // Fallback debajo
    }
  }
  return {
    isDebug: Boolean(import.meta.env.DEV || import.meta.env.MODE === 'debug'),
    appVersion: APP_CONFIG.APP_VERSION,
    androidVersion: 'Web',
    deviceModel: typeof navigator !== 'undefined' ? navigator.platform || 'Navegador' : 'Desconocido',
    packageName: 'web',
    googleClientId: '',
    signingSha1: '',
  };
}
