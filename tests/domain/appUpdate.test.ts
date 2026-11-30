import { describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '../../src/config/appConfig';
import {
  buildReleaseApkUrl,
  evaluateUpdateRequirement,
  isConfiguredUpdateManifestUrl,
  isStrictHttpsUrl,
  parseAndValidateVersionManifest,
  shouldAutoCheckUpdate,
  verifySha256Match,
} from '../../src/domain/appUpdate';
import { checkForAppUpdate } from '../../src/services/appUpdateService';

const VALID_SHA = 'a'.repeat(64);
const VALID_MANIFEST = {
  versionCode: 5,
  versionName: '1.4.0',
  apkUrl: 'https://downloads.example.org/gatsby-v1.4.0.apk',
  sha256: VALID_SHA,
  minVersionCode: 3,
  notas: ['Lector genérico mejorado', 'Dígitos 5x7 más legibles', 'Correcciones menores', 'Cuarta línea se recorta'],
};

describe('Actualizador remoto - validación de version.json, versiones y SHA-256', () => {
  it('lee y valida version.json correctamente y limita notas a máximo 3 líneas', () => {
    const parsed = parseAndValidateVersionManifest(JSON.stringify(VALID_MANIFEST));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.manifest.versionCode).toBe(5);
      expect(parsed.manifest.versionName).toBe('1.4.0');
      expect(parsed.manifest.apkUrl).toBe('https://downloads.example.org/gatsby-v1.4.0.apk');
      expect(parsed.manifest.sha256).toBe(VALID_SHA);
      expect(parsed.manifest.minVersionCode).toBe(3);
      expect(parsed.manifest.notas).toHaveLength(3);
    }
  });

  it('rechaza URLs con http:// y archivos malformados', () => {
    expect(isStrictHttpsUrl('http://downloads.example.org/version.json')).toBe(false);
    expect(isStrictHttpsUrl('https://downloads.example.org/version.json')).toBe(true);

    const httpApk = parseAndValidateVersionManifest({
      ...VALID_MANIFEST,
      apkUrl: 'http://downloads.example.org/app.apk',
    });
    expect(httpApk.ok).toBe(false);

    expect(parseAndValidateVersionManifest('{json roto').ok).toBe(false);
    expect(parseAndValidateVersionManifest({ ...VALID_MANIFEST, sha256: 'corto' }).ok).toBe(false);
    expect(parseAndValidateVersionManifest({ ...VALID_MANIFEST, versionCode: 0 }).ok).toBe(false);
  });

  it('compara versiones correctamente (al día, opcional y obligatoria por minVersionCode)', () => {
    const parsed = parseAndValidateVersionManifest(VALID_MANIFEST);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(
      evaluateUpdateRequirement({ installedVersionCode: 5, manifest: parsed.manifest }),
    ).toBe('up_to_date');
    expect(
      evaluateUpdateRequirement({ installedVersionCode: 6, manifest: parsed.manifest }),
    ).toBe('up_to_date');
    expect(
      evaluateUpdateRequirement({ installedVersionCode: 4, manifest: parsed.manifest }),
    ).toBe('optional');
    expect(
      evaluateUpdateRequirement({ installedVersionCode: 2, manifest: parsed.manifest }),
    ).toBe('mandatory');
  });

  it('detecta hash SHA-256 incorrecto', () => {
    expect(verifySha256Match(VALID_SHA, VALID_SHA.toUpperCase())).toBe(true);
    expect(verifySha256Match(VALID_SHA, 'b'.repeat(64))).toBe(false);
    expect(verifySha256Match(VALID_SHA, 'no-hex')).toBe(false);
  });

  it('respeta intervalo de 6 horas, rechaza http, omite en silencio sin red y no envía cabeceras personalizadas', async () => {
    const sixHours = 6 * 60 * 60 * 1000;
    const now = 1_700_000_000_000;
    expect(shouldAutoCheckUpdate(null, now, sixHours)).toBe(true);
    expect(shouldAutoCheckUpdate(now - 2 * 60 * 60 * 1000, now, sixHours)).toBe(false);
    expect(shouldAutoCheckUpdate(now - sixHours, now, sixHours)).toBe(true);

    // HTTP rechazado sin llamar a fetch
    const fetchSpy = vi.fn();
    const httpAuto = await checkForAppUpdate({
      manifestUrl: 'http://downloads.example.org/version.json',
      force: false,
      fetchFn: fetchSpy as unknown as typeof fetch,
    });
    expect(httpAuto.status).toBe('skipped');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Sin conexión: en automático omite en silencio (skipped); en manual informa unavailable
    const offlineFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    const autoOffline = await checkForAppUpdate({
      manifestUrl: 'https://downloads.example.org/version.json',
      installedVersion: { versionCode: 2, versionName: '1.1.0' },
      force: false,
      lastCheckedAtMs: null,
      fetchFn: offlineFetch,
    });
    expect(autoOffline.status).toBe('skipped');

    const manualOffline = await checkForAppUpdate({
      manifestUrl: 'https://downloads.example.org/version.json',
      installedVersion: { versionCode: 2, versionName: '1.1.0' },
      force: true,
      fetchFn: offlineFetch,
    });
    expect(manualOffline.status).toBe('unavailable');

    // GET limpio sin cabeceras personalizadas ni identificadores
    let receivedInit: RequestInit | undefined;
    const okFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      receivedInit = init;
      return new Response(JSON.stringify(VALID_MANIFEST), { status: 200 });
    }) as unknown as typeof fetch;

    const okRes = await checkForAppUpdate({
      manifestUrl: 'https://downloads.example.org/version.json',
      installedVersion: { versionCode: 2, versionName: '1.1.0' },
      force: true,
      onSaveLastCheckedAtMs: () => {},
      fetchFn: okFetch,
    });
    expect(okRes.status).toBe('update_available');
    if (okRes.status === 'update_available') {
      expect(okRes.requirement).toBe('mandatory');
    }
    expect(receivedInit?.method).toBe('GET');
    expect(receivedInit?.credentials).toBe('omit');
    expect(receivedInit?.headers).toBeUndefined();
  });

  it('verifica que UPDATE_MANIFEST_URL y el apkUrl generado usen https:// y apunten al dominio y ruta configurados', () => {
    const manifestUrl = APP_CONFIG.UPDATE_MANIFEST_URL;
    expect(manifestUrl).toBe('https://gatsbyappsv-hash.github.io/Gatsby/version.json');
    expect(manifestUrl.startsWith('https://')).toBe(true);
    expect(isStrictHttpsUrl(manifestUrl)).toBe(true);
    expect(isConfiguredUpdateManifestUrl(manifestUrl)).toBe(true);

    const parsedManifest = new URL(manifestUrl);
    const apkUrl = buildReleaseApkUrl(manifestUrl, '1.2.0');
    const parsedApk = new URL(apkUrl);

    expect(apkUrl).toBe('https://gatsbyappsv-hash.github.io/Gatsby/gatsby-v1.2.0.apk');
    expect(apkUrl.startsWith('https://')).toBe(true);
    expect(parsedApk.origin).toBe(parsedManifest.origin);
    expect(parsedApk.pathname).toBe('/Gatsby/gatsby-v1.2.0.apk');
  });
});
