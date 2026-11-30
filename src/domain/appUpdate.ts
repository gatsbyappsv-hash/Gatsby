export interface BilingualReleaseNotes {
  es: string[];
  en: string[];
}

export interface RemoteVersionManifest {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256: string;
  minVersionCode: number;
  notas: string[];
  notasByLang?: BilingualReleaseNotes;
}

export function getManifestNotesForLocale(
  manifest: RemoteVersionManifest,
  locale: 'es' | 'en',
): string[] {
  if (manifest.notasByLang) {
    const localized = manifest.notasByLang[locale];
    if (localized && localized.length > 0) return localized;
    const fallback = manifest.notasByLang[locale === 'en' ? 'es' : 'en'];
    if (fallback && fallback.length > 0) return fallback;
  }
  return manifest.notas;
}

export type UpdateRequirement = 'up_to_date' | 'optional' | 'mandatory';

export type ManifestParseOutcome =
  | { ok: true; manifest: RemoteVersionManifest }
  | { ok: false; reason: string };

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const MAX_RELEASE_NOTES = 3;
const MAX_NOTE_LENGTH = 120;

/**
 * Valida estrictamente que una URL sea HTTPS válida (rechaza http, file, javascript, etc.).
 */
export function isStrictHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isConfiguredUpdateManifestUrl(url: string): boolean {
  if (!isStrictHttpsUrl(url)) return false;
  const lower = url.toLowerCase();
  if (lower.includes('tu-usuario') || lower.includes('example.invalid')) {
    return false;
  }
  return true;
}

/**
 * Deriva la URL HTTPS del APK en la misma carpeta y dominio que `manifestUrl`.
 */
export function buildReleaseApkUrl(manifestUrl: string, versionName: string): string {
  if (!isStrictHttpsUrl(manifestUrl)) {
    throw new Error('UPDATE_MANIFEST_URL debe usar HTTPS.');
  }
  const cleanVersion = versionName.trim();
  if (!cleanVersion) {
    throw new Error('versionName no puede estar vacío.');
  }
  const parsed = new URL(manifestUrl);
  const lastSlash = parsed.pathname.lastIndexOf('/');
  const basePath = lastSlash >= 0 ? parsed.pathname.slice(0, lastSlash) : '';
  return `${parsed.origin}${basePath}/gatsby-v${cleanVersion}.apk`;
}

/**
 * Parsea y valida estrictamente un objeto o cadena JSON de version.json:
 * { versionCode, versionName, apkUrl, sha256, minVersionCode, notas (máx 3 líneas cortas) }.
 */
export function parseAndValidateVersionManifest(raw: unknown): ManifestParseOutcome {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return { ok: false, reason: 'JSON de versión malformado.' };
    }
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, reason: 'Formato de version.json inválido.' };
  }

  const record = obj as Record<string, unknown>;

  const versionCode = record.versionCode;
  if (typeof versionCode !== 'number' || !Number.isInteger(versionCode) || versionCode <= 0) {
    return { ok: false, reason: 'versionCode inválido.' };
  }

  const versionName =
    typeof record.versionName === 'string' ? record.versionName.trim() : '';
  if (!versionName || versionName.length > 32) {
    return { ok: false, reason: 'versionName inválido.' };
  }

  if (!isStrictHttpsUrl(record.apkUrl)) {
    return { ok: false, reason: 'apkUrl debe usar HTTPS.' };
  }

  const sha256Raw = typeof record.sha256 === 'string' ? record.sha256.trim().toLowerCase() : '';
  if (!SHA256_HEX_RE.test(sha256Raw)) {
    return { ok: false, reason: 'sha256 inválido (se esperan 64 dígitos hexadecimales).' };
  }

  const minVersionCode =
    record.minVersionCode === undefined ? 1 : record.minVersionCode;
  if (
    typeof minVersionCode !== 'number' ||
    !Number.isInteger(minVersionCode) ||
    minVersionCode < 0
  ) {
    return { ok: false, reason: 'minVersionCode inválido.' };
  }

  const sanitizeNotesList = (rawList: unknown): string[] => {
    if (Array.isArray(rawList)) {
      return rawList
        .filter((item): item is string => typeof item === 'string')
        .map((line) => line.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_LENGTH))
        .filter(Boolean)
        .slice(0, MAX_RELEASE_NOTES);
    }
    if (typeof rawList === 'string' && rawList.trim()) {
      return rawList
        .split(/\r?\n/)
        .map((line) => line.trim().slice(0, MAX_NOTE_LENGTH))
        .filter(Boolean)
        .slice(0, MAX_RELEASE_NOTES);
    }
    return [];
  };

  let notas: string[] = [];
  let notasByLang: BilingualReleaseNotes | undefined;
  if (
    record.notas &&
    typeof record.notas === 'object' &&
    !Array.isArray(record.notas)
  ) {
    const objNotes = record.notas as Record<string, unknown>;
    const esNotes = sanitizeNotesList(objNotes.es);
    const enNotes = sanitizeNotesList(objNotes.en);
    notasByLang = { es: esNotes, en: enNotes };
    notas = esNotes.length > 0 ? esNotes : enNotes;
  } else {
    notas = sanitizeNotesList(record.notas);
  }

  return {
    ok: true,
    manifest: {
      versionCode,
      versionName,
      apkUrl: record.apkUrl.trim(),
      sha256: sha256Raw,
      minVersionCode,
      notas,
      ...(notasByLang ? { notasByLang } : {}),
    },
  };
}

/**
 * Compara el versionCode instalado contra el manifiesto remoto.
 */
export function evaluateUpdateRequirement(params: {
  installedVersionCode: number;
  manifest: RemoteVersionManifest;
}): UpdateRequirement {
  const { installedVersionCode, manifest } = params;
  if (manifest.versionCode <= installedVersionCode) {
    return 'up_to_date';
  }
  if (installedVersionCode < manifest.minVersionCode) {
    return 'mandatory';
  }
  return 'optional';
}

/**
 * Compara dos hashes SHA-256 hexadecimales de forma segura e insensible a mayúsculas.
 */
export function verifySha256Match(expectedHex: string, actualHex: string): boolean {
  const a = expectedHex.trim().toLowerCase();
  const b = actualHex.trim().toLowerCase();
  if (!SHA256_HEX_RE.test(a) || !SHA256_HEX_RE.test(b)) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifica si corresponde ejecutar la comprobación automática (máximo 1 vez cada 6 horas).
 */
export function shouldAutoCheckUpdate(
  lastCheckedAtMs: number | null | undefined,
  nowMs: number,
  intervalMs: number,
): boolean {
  if (typeof lastCheckedAtMs !== 'number' || !Number.isFinite(lastCheckedAtMs) || lastCheckedAtMs <= 0) {
    return true;
  }
  return nowMs - lastCheckedAtMs >= intervalMs;
}
