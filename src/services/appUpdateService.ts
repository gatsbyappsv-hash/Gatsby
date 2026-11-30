import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { APP_CONFIG } from '../config/appConfig';
import {
  evaluateUpdateRequirement,
  isConfiguredUpdateManifestUrl,
  isStrictHttpsUrl,
  parseAndValidateVersionManifest,
  shouldAutoCheckUpdate,
  type RemoteVersionManifest,
  type UpdateRequirement,
} from '../domain/appUpdate';

const LAST_UPDATE_CHECK_KEY = 'budgie_last_update_check_ms';
const UPDATE_FETCH_TIMEOUT_MS = 10_000;

export interface InstalledAppVersion {
  versionCode: number;
  versionName: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
}

export interface AppUpdaterNativePlugin {
  getInstalledVersion(): Promise<InstalledAppVersion>;
  canRequestPackageInstalls(): Promise<{ allowed: boolean }>;
  openUnknownSourcesSettings(): Promise<void>;
  downloadAndVerifyApk(options: {
    apkUrl: string;
    expectedSha256: string;
    versionCode: number;
  }): Promise<{ filePath: string; sha256: string }>;
  installDownloadedApk(options: { filePath: string }): Promise<{ launched: boolean }>;
  addListener(
    eventName: 'updateDownloadProgress',
    listenerFunc: (progress: UpdateDownloadProgress) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeAppUpdater = registerPlugin<AppUpdaterNativePlugin>('AppUpdater');

export type UpdateCheckOutcome =
  | { status: 'skipped' }
  | { status: 'up_to_date'; installed: InstalledAppVersion; manifest: RemoteVersionManifest }
  | {
      status: 'update_available';
      requirement: Exclude<UpdateRequirement, 'up_to_date'>;
      installed: InstalledAppVersion;
      manifest: RemoteVersionManifest;
    }
  | { status: 'unavailable'; reason: string };

export interface CheckUpdateDeps {
  manifestUrl?: string;
  installedVersion?: InstalledAppVersion;
  force?: boolean;
  nowMs?: number;
  lastCheckedAtMs?: number | null;
  onSaveLastCheckedAtMs?: (ts: number) => void;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function readLastCheckedAtMs(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_UPDATE_CHECK_KEY);
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function saveLastCheckedAtMs(ts: number): void {
  try {
    window.localStorage.setItem(LAST_UPDATE_CHECK_KEY, String(ts));
  } catch {
    // Sin localStorage disponible
  }
}

export function isNativeAndroidUpdaterAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function getInstalledAppVersion(): Promise<InstalledAppVersion> {
  if (isNativeAndroidUpdaterAvailable()) {
    try {
      const info = await NativeAppUpdater.getInstalledVersion();
      if (info && typeof info.versionCode === 'number' && info.versionCode > 0) {
        return info;
      }
    } catch {
      // Respaldo a configuración de compilación
    }
  }
  return {
    versionCode: APP_CONFIG.APP_VERSION_CODE,
    versionName: APP_CONFIG.APP_VERSION,
  };
}

/**
 * Consulta por HTTPS el archivo público version.json (sin datos personales, sin cabeceras
 * personalizadas ni identificadores).
 * - En modo automático (`force=false`): corre máximo una vez cada 6 horas y omite en silencio
 *   si no hay internet o el archivo es inválido (nunca se mezcla con errores de Gmail).
 */
export async function checkForAppUpdate(deps: CheckUpdateDeps = {}): Promise<UpdateCheckOutcome> {
  const force = Boolean(deps.force);
  const manifestUrl = (deps.manifestUrl ?? APP_CONFIG.UPDATE_MANIFEST_URL).trim();
  const nowMs = deps.nowMs ?? Date.now();
  const lastChecked =
    deps.lastCheckedAtMs !== undefined ? deps.lastCheckedAtMs : readLastCheckedAtMs();
  const persistChecked = deps.onSaveLastCheckedAtMs ?? saveLastCheckedAtMs;
  const timeoutMs = deps.timeoutMs ?? UPDATE_FETCH_TIMEOUT_MS;

  if (!isStrictHttpsUrl(manifestUrl)) {
    return force
      ? { status: 'unavailable', reason: 'La dirección de actualización debe usar HTTPS.' }
      : { status: 'skipped' };
  }

  if (!isConfiguredUpdateManifestUrl(manifestUrl)) {
    return force
      ? { status: 'unavailable', reason: 'Aún no hay una dirección de actualizaciones configurada.' }
      : { status: 'skipped' };
  }

  if (!force && !shouldAutoCheckUpdate(lastChecked, nowMs, APP_CONFIG.UPDATE_CHECK_INTERVAL_MS)) {
    return { status: 'skipped' };
  }

  const installed = deps.installedVersion ?? (await getInstalledAppVersion());
  const invokeFetch: typeof fetch = deps.fetchFn
    ? (input, init) => deps.fetchFn!(input, init)
    : (input, init) => globalThis.fetch(input, init);

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  if (controller && timeoutMs > 0) {
    timerId = setTimeout(() => controller.abort(), timeoutMs);
  }

  try {
    // GET limpio por HTTPS: sin cabeceras personalizadas, sin cookies ni identificadores
    const resp = await invokeFetch(manifestUrl, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!resp.ok) {
      return force
        ? { status: 'unavailable', reason: 'No se pudo consultar si hay una versión nueva.' }
        : { status: 'skipped' };
    }

    const text = await resp.text();
    const parsed = parseAndValidateVersionManifest(text);
    if (!parsed.ok) {
      return force
        ? { status: 'unavailable', reason: 'El archivo de versión no es válido.' }
        : { status: 'skipped' };
    }

    persistChecked(nowMs);
    const requirement = evaluateUpdateRequirement({
      installedVersionCode: installed.versionCode,
      manifest: parsed.manifest,
    });

    if (requirement === 'up_to_date') {
      return { status: 'up_to_date', installed, manifest: parsed.manifest };
    }

    return {
      status: 'update_available',
      requirement,
      installed,
      manifest: parsed.manifest,
    };
  } catch {
    return force
      ? { status: 'unavailable', reason: 'Sin conexión para buscar actualizaciones.' }
      : { status: 'skipped' };
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}

export async function canInstallUnknownApps(): Promise<boolean> {
  if (!isNativeAndroidUpdaterAvailable()) return false;
  try {
    const res = await NativeAppUpdater.canRequestPackageInstalls();
    return Boolean(res.allowed);
  } catch {
    return false;
  }
}

export async function openInstallPermissionSettings(): Promise<void> {
  if (!isNativeAndroidUpdaterAvailable()) return;
  await NativeAppUpdater.openUnknownSourcesSettings();
}

export async function downloadAndInstallApkUpdate(params: {
  manifest: RemoteVersionManifest;
  onProgress?: (progress: UpdateDownloadProgress) => void;
}): Promise<
  | { ok: true; state: 'installer_opened' }
  | { ok: false; code: 'NOT_ANDROID' | 'PERMISSION_REQUIRED' | 'HASH_MISMATCH' | 'INCOMPATIBLE_SIGNATURE' | 'DOWNLOAD_ERROR'; message: string; filePath?: string }
> {
  if (!isNativeAndroidUpdaterAvailable()) {
    return {
      ok: false,
      code: 'NOT_ANDROID',
      message: 'La instalación de actualizaciones funciona únicamente en la app de Android.',
    };
  }

  let listenerHandle: PluginListenerHandle | null = null;
  if (params.onProgress) {
    try {
      listenerHandle = await NativeAppUpdater.addListener(
        'updateDownloadProgress',
        params.onProgress,
      );
    } catch {
      listenerHandle = null;
    }
  }

  try {
    const downloaded = await NativeAppUpdater.downloadAndVerifyApk({
      apkUrl: params.manifest.apkUrl,
      expectedSha256: params.manifest.sha256,
      versionCode: params.manifest.versionCode,
    });

    const allowed = await canInstallUnknownApps();
    if (!allowed) {
      return {
        ok: false,
        code: 'PERMISSION_REQUIRED',
        message: 'Permite instalar desde Gatsby para continuar.',
        filePath: downloaded.filePath,
      };
    }

    await NativeAppUpdater.installDownloadedApk({ filePath: downloaded.filePath });
    return { ok: true, state: 'installer_opened' };
  } catch (err) {
    const code = (err as { code?: string })?.code ?? '';
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (code === 'HASH_MISMATCH' || msg.includes('HASH_MISMATCH')) {
      return {
        ok: false,
        code: 'HASH_MISMATCH',
        message: 'No se pudo verificar la descarga.',
      };
    }
    if (
      code === 'INCOMPATIBLE_SIGNATURE' ||
      msg.includes('INSTALL_FAILED_UPDATE_INCOMPATIBLE')
    ) {
      return {
        ok: false,
        code: 'INCOMPATIBLE_SIGNATURE',
        message:
          'La actualización tiene una firma distinta a la app instalada. Exporta tu respaldo antes de reinstalar.',
      };
    }
    return {
      ok: false,
      code: 'DOWNLOAD_ERROR',
      message: 'No se pudo descargar la actualización. Intenta más tarde.',
    };
  } finally {
    if (listenerHandle) {
      await listenerHandle.remove().catch(() => {});
    }
  }
}

export async function launchInstallerForFile(
  filePath: string,
): Promise<{ ok: true } | { ok: false; code: 'PERMISSION_REQUIRED' | 'INCOMPATIBLE_SIGNATURE' | 'INSTALL_ERROR'; message: string }> {
  if (!isNativeAndroidUpdaterAvailable()) {
    return { ok: false, code: 'INSTALL_ERROR', message: 'Solo disponible en Android.' };
  }
  const allowed = await canInstallUnknownApps();
  if (!allowed) {
    return {
      ok: false,
      code: 'PERMISSION_REQUIRED',
      message: 'Permite instalar desde Gatsby para continuar.',
    };
  }
  try {
    await NativeAppUpdater.installDownloadedApk({ filePath });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (msg.includes('INSTALL_FAILED_UPDATE_INCOMPATIBLE')) {
      return {
        ok: false,
        code: 'INCOMPATIBLE_SIGNATURE',
        message:
          'La actualización no coincide con la firma instalada. Exporta tu respaldo antes de reinstalar.',
      };
    }
    return {
      ok: false,
      code: 'INSTALL_ERROR',
      message: 'No se pudo abrir el instalador de Android.',
    };
  }
}
