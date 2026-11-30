#!/usr/bin/env node
/**
 * Script de release automatizado para Gatsby.
 *
 * Qué hace:
 * 1. Incrementa versionCode (+1) y versionName (patch +1, o según --version=X.Y.Z / --no-bump).
 * 2. Sincroniza android/version.properties y src/config/appConfig.ts.
 * 3. Ejecuta pruebas unitarias, build web, npx cap sync android y Gradle assembleRelease (firmado con budgie-release.keystore).
 * 4. Calcula el SHA-256 del APK firmado.
 * 5. Escribe en docs/ el APK gatsby-vX.Y.Z.apk (eliminando APKs anteriores para dejar solo la última versión) y docs/version.json.
 * 6. Actualiza la versión, fecha y enlaces de descarga en docs/index.html y docs/en/index.html.
 * 7. Genera transition/version.json y transition/index.html para el aviso de transición del sitio anterior.
 *    NUNCA copia keystores, contraseñas ni secretos.
 *
 * Uso:
 *   node scripts/release.mjs --version=1.2.0
 *   node scripts/release.mjs --notes-es="Nota 1|Nota 2" --notes-en="Note 1|Note 2"
 */

import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const VERSION_PROPS_PATH = path.join(ROOT, 'android', 'version.properties');
const APP_CONFIG_PATH = path.join(ROOT, 'src', 'config', 'appConfig.ts');
const SIGNED_APK_PATH = path.join(
  ROOT,
  'android',
  'app',
  'build',
  'outputs',
  'apk',
  'release',
  'app-release.apk',
);

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq === -1) {
      out[arg.slice(2)] = 'true';
    } else {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
    }
  }
  return out;
}

function readVersionProperties() {
  if (!existsSync(VERSION_PROPS_PATH)) {
    return { versionCode: 1, versionName: '1.0.0' };
  }
  const text = readFileSync(VERSION_PROPS_PATH, 'utf8');
  const codeMatch = /^versionCode\s*=\s*(\d+)/m.exec(text);
  const nameMatch = /^versionName\s*=\s*(.+)$/m.exec(text);
  return {
    versionCode: codeMatch ? Number.parseInt(codeMatch[1], 10) : 1,
    versionName: nameMatch ? nameMatch[1].trim() : '1.0.0',
  };
}

function bumpPatch(versionName) {
  const parts = versionName.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return `${versionName}.1`;
}

function writeVersionProperties(versionCode, versionName) {
  writeFileSync(
    VERSION_PROPS_PATH,
    `versionCode=${versionCode}\nversionName=${versionName}\n`,
    'utf8',
  );
}

function syncAppConfigVersion(versionCode, versionName) {
  let content = readFileSync(APP_CONFIG_PATH, 'utf8');
  content = content.replace(/APP_VERSION:\s*'[^']*'/, `APP_VERSION: '${versionName}'`);
  content = content.replace(/APP_VERSION_CODE:\s*\d+/, `APP_VERSION_CODE: ${versionCode}`);
  writeFileSync(APP_CONFIG_PATH, content, 'utf8');
}

function resolveSiteUrl() {
  const content = readFileSync(APP_CONFIG_PATH, 'utf8');
  const siteMatch = /const\s+SITE_URL\s*=\s*'([^']+)'/.exec(content);
  if (siteMatch && siteMatch[1]) {
    const raw = siteMatch[1].trim();
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') {
      throw new Error(`SITE_URL debe usar https:// (actual: ${raw})`);
    }
    return raw.endsWith('/') ? raw : `${raw}/`;
  }
  const manifestMatch = /UPDATE_MANIFEST_URL:\s*'([^']+)'/.exec(content);
  if (manifestMatch && manifestMatch[1]) {
    const parsed = new URL(manifestMatch[1].trim());
    if (parsed.protocol !== 'https:') {
      throw new Error(`UPDATE_MANIFEST_URL debe usar https:// (actual: ${manifestMatch[1]})`);
    }
    const lastSlash = parsed.pathname.lastIndexOf('/');
    const basePath = lastSlash >= 0 ? parsed.pathname.slice(0, lastSlash + 1) : '/';
    return `${parsed.origin}${basePath}`;
  }
  throw new Error('No se encontró SITE_URL en src/config/appConfig.ts');
}

function sha256File(filePath) {
  const hash = createHash('sha256');
  hash.update(readFileSync(filePath));
  return hash.digest('hex').toLowerCase();
}

function buildEnv() {
  const env = { ...process.env };
  if (process.platform === 'win32') {
    const defaultJdk = 'C:\\Program Files\\Eclipse Adoptium\\jdk-21.0.13.10002-hotspot';
    if (!env.JAVA_HOME && existsSync(defaultJdk)) {
      env.JAVA_HOME = defaultJdk;
    }
    const defaultSdk = path.join(env.LOCALAPPDATA || '', 'Android', 'Sdk');
    if (!env.ANDROID_HOME && existsSync(defaultSdk)) {
      env.ANDROID_HOME = defaultSdk;
    }
  }
  return env;
}

function run(cmd, cwd, env) {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd, env, stdio: 'inherit' });
}

function splitNotes(raw, fallback) {
  const src = raw && raw.trim() ? raw : fallback;
  return src
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function formatReleaseDate(date, locale) {
  const d = date.getDate();
  const m = date.getMonth();
  const y = date.getFullYear();
  if (locale === 'en') {
    return `${MONTHS_EN[m]} ${d}, ${y}`;
  }
  return `${d} ${MONTHS_ES[m]} ${y}`;
}

function updateSiteIndexHtml(filePath, { versionName, apkFileName, apkHrefPrefix, dateText }) {
  if (!existsSync(filePath)) return false;
  let html = readFileSync(filePath, 'utf8');
  html = html.replace(
    /href="(\.\.?\/)(?:gatsby|michi)-v[^"]+\.apk"/g,
    `href="${apkHrefPrefix}${apkFileName}"`,
  );
  html = html.replace(
    /(<span\s+data-gatsby-version>)[^<]*(<\/span>)/g,
    `$1v${versionName}$2`,
  );
  html = html.replace(
    /(<span\s+data-gatsby-date>)[^<]*(<\/span>)/g,
    `$1${dateText}$2`,
  );
  html = html.replace(
    /<code>(?:gatsby|michi)-v[^<]+\.apk<\/code>/g,
    `<code>${apkFileName}</code>`,
  );
  writeFileSync(filePath, html, 'utf8');
  return true;
}

function buildTransitionRedirectHtml(siteUrl) {
  const esc = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta http-equiv="refresh" content="0; url=${esc(siteUrl)}" />
    <link rel="canonical" href="${esc(siteUrl)}" />
    <title>Gatsby — Nuevo sitio oficial / New official website</title>
    <style>
      body {
        margin: 0;
        padding: 32px 16px;
        font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
        background: #F4F5F7;
        color: #111111;
        text-align: center;
      }
      main {
        max-width: 460px;
        margin: 0 auto;
        background: #FFFFFF;
        border: 3px solid #111111;
        box-shadow: 4px 4px 0 #111111;
        padding: 24px 18px;
      }
      a {
        display: inline-block;
        margin-top: 12px;
        padding: 12px 18px;
        background: #2F5BEA;
        color: #FFFFFF;
        font-weight: 700;
        text-decoration: none;
        border: 2px solid #111111;
      }
    </style>
    <script>
      window.location.replace(${JSON.stringify(siteUrl)});
    </script>
  </head>
  <body>
    <main>
      <h1>Gatsby</h1>
      <p>Nos mudamos al nuevo sitio oficial. / We moved to our new official website.</p>
      <a href="${esc(siteUrl)}">Ir a Gatsby / Go to Gatsby</a>
    </main>
  </body>
</html>
`;
}

function removeOldApks(dirPath) {
  if (!existsSync(dirPath)) return;
  for (const entry of readdirSync(dirPath)) {
    if (/^(?:gatsby|michi)-v.+\.apk$/i.test(entry)) {
      rmSync(path.join(dirPath, entry), { force: true });
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const current = readVersionProperties();
  const noBump = args['no-bump'] === 'true';

  const nextCode = args.code
    ? Number.parseInt(args.code, 10)
    : noBump
      ? current.versionCode
      : current.versionCode + 1;
  const nextName = args.version
    ? args.version.trim()
    : noBump
      ? current.versionName
      : bumpPatch(current.versionName);

  const minVersionCode = args['min-version-code']
    ? Number.parseInt(args['min-version-code'], 10)
    : 1;

  const notesEs = splitNotes(
    args['notes-es'] || args.notes,
    'Navegación atrás por capas y selector de categorías pixel art|Bloqueo automático en 30 s, aviso de inactividad y cambio seguro de PIN|Guía de bienvenida con Michito explorador',
  );
  const notesEn = splitNotes(
    args['notes-en'],
    'Layered back navigation and pixel-art category dropdown|Auto-lock after 30 s, inactivity warning, and secure PIN change|Welcome guide with Explorer Michito',
  );

  const siteUrl = resolveSiteUrl();
  const apkBaseUrl = (args['apk-base-url'] || siteUrl).replace(/\/+$/, '');
  if (!apkBaseUrl.startsWith('https://')) {
    throw new Error('apk-base-url debe comenzar con https://');
  }

  const outDir = path.resolve(ROOT, args['out-dir'] || 'docs');
  const isDocsDir = path.resolve(outDir) === path.resolve(ROOT, 'docs');
  const skipTests = args['skip-tests'] === 'true';

  console.log(`Preparando release Gatsby v${nextName} (versionCode ${nextCode})...`);
  writeVersionProperties(nextCode, nextName);
  syncAppConfigVersion(nextCode, nextName);

  const env = buildEnv();
  if (!skipTests) {
    run('npm test', ROOT, env);
  }
  run('npm run cap:sync', ROOT, env);

  const gradleCmd = process.platform === 'win32' ? '.\\gradlew.bat' : './gradlew';
  run(`${gradleCmd} assembleRelease --no-daemon`, path.join(ROOT, 'android'), env);

  if (!existsSync(SIGNED_APK_PATH)) {
    throw new Error(`No se encontró el APK firmado en ${SIGNED_APK_PATH}`);
  }

  const sha256 = sha256File(SIGNED_APK_PATH);
  const apkFileName = `gatsby-v${nextName}.apk`;

  mkdirSync(outDir, { recursive: true });
  removeOldApks(outDir);

  const destApkPath = path.join(outDir, apkFileName);
  copyFileSync(SIGNED_APK_PATH, destApkPath);

  const manifest = {
    versionCode: nextCode,
    versionName: nextName,
    apkUrl: `${apkBaseUrl}/${apkFileName}`,
    sha256,
    minVersionCode,
    notas: {
      es: notesEs,
      en: notesEn,
    },
  };

  writeFileSync(
    path.join(outDir, 'version.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );

  const now = new Date();
  if (isDocsDir) {
    updateSiteIndexHtml(path.join(outDir, 'index.html'), {
      versionName: nextName,
      apkFileName,
      apkHrefPrefix: './',
      dateText: formatReleaseDate(now, 'es'),
    });
    updateSiteIndexHtml(path.join(outDir, 'en', 'index.html'), {
      versionName: nextName,
      apkFileName,
      apkHrefPrefix: '../',
      dateText: formatReleaseDate(now, 'en'),
    });

    const transitionDir = path.join(ROOT, 'transition');
    mkdirSync(transitionDir, { recursive: true });
    writeFileSync(
      path.join(transitionDir, 'version.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    writeFileSync(
      path.join(transitionDir, 'index.html'),
      buildTransitionRedirectHtml(siteUrl),
      'utf8',
    );
  }

  console.log('\nRelease Gatsby lista (sin keystore ni contraseñas):');
  console.log(`  APK:          ${destApkPath}`);
  console.log(`  version.json: ${path.join(outDir, 'version.json')}`);
  console.log(`  SHA-256:      ${sha256}`);
  if (isDocsDir) {
    console.log('  Sitio ES/EN:  docs/index.html y docs/en/index.html actualizados');
    console.log('  Transición:   transition/version.json y transition/index.html generados');
  }
}

main();
