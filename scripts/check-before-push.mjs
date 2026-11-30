#!/usr/bin/env node
/**
 * Verificación previa a git push para Gatsby.
 * Falla (código 1) si algún archivo candidato a subirse contiene:
 * - Keystores, certificados, archivos de contraseñas o variables de entorno.
 * - Rutas personales de Windows o macOS.
 * - Credenciales o claves privadas embebidas.
 * - Guías locales privadas, capturas reales o la carpeta transition/.
 * - Más de un archivo APK dentro de docs/.
 */

import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'coverage',
  '.idea',
  'release',
  'transition',
  'capturas-reales',
  'real-screenshots',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.md',
  '.txt',
  '.xml',
  '.java',
  '.kt',
  '.gradle',
  '.properties',
  '.yml',
  '.yaml',
  '.svg',
  '.sh',
  '.ps1',
]);

const FORBIDDEN_FILE_PATTERNS = [
  { re: /\.(keystore|jks|p12|pem)$/i, reason: 'Archivo de keystore o certificado privado' },
  { re: /(^|\/)keystore\.properties$/i, reason: 'Archivo keystore.properties con credenciales de firma' },
  { re: /(^|\/)local\.properties$/i, reason: 'Archivo local.properties con ruta del SDK local' },
  { re: /(^|\/)\.env(\..+)?$/i, reason: 'Archivo .env con secretos locales' },
  { re: /guia_y_prompt/i, reason: 'Guía local de continuidad (debe quedarse fuera de Git)' },
  { re: /(^|\/)transition\//i, reason: 'Carpeta transition/ (solo para el repositorio anterior)' },
  { re: /(^|\/)release\//i, reason: 'Carpeta release/ local' },
  { re: /(^|\/)capturas-reales\//i, reason: 'Capturas reales privadas' },
];

const WIN_USER_PATH_RE = new RegExp('[A-Za-z]:\\\\' + 'Users\\\\', 'i');
const POSIX_WIN_USER_PATH_RE = new RegExp('[A-Za-z]:/' + 'Users/', 'i');
const MAC_USER_PATH_RE = new RegExp('/' + 'Users/[A-Za-z0-9._-]+/');
const SECRET_PATTERNS = [
  { re: /^\s*(storePassword|keyPassword|storeFile)\s*=/m, reason: 'Credencial de firma Android' },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, reason: 'Clave privada embebida' },
  { re: /GOCSPX-[0-9A-Za-z_-]{12,}/, reason: 'Posible secreto de cliente OAuth de Google' },
  { re: WIN_USER_PATH_RE, reason: 'Ruta personal local de Windows' },
  { re: POSIX_WIN_USER_PATH_RE, reason: 'Ruta personal local de Windows (slash)' },
  { re: MAC_USER_PATH_RE, reason: 'Ruta personal local de macOS' },
];

function collectFilesFromGit() {
  try {
    const out = execSync('git ls-files --cached --others --exclude-standard', {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

const IGNORED_FILES_WHEN_NO_GIT = [
  /(^|\/)keystore\.properties$/i,
  /(^|\/)local\.properties$/i,
  /(^|\/)\.env(\..+)?$/i,
  /guia_y_prompt/i,
  /prompt.*\.md$/i,
  /\.(keystore|jks|p12|pem|log)$/i,
];

const REQUIRED_GITIGNORE_ENTRIES = [
  '*.keystore',
  '*.jks',
  'keystore.properties',
  'local.properties',
  '.env',
  'transition/',
  '*guia_y_prompt*.md',
  'android/app/build/',
  'android/capacitor-cordova-android-plugins/build/',
];

function walkWorkspace(dir, relBase = '') {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (
        rel === 'android/build' ||
        rel === 'android/.gradle' ||
        rel === 'android/app/build' ||
        rel === 'android/capacitor-cordova-android-plugins/build' ||
        rel.endsWith('/build') && rel.startsWith('android/')
      ) {
        continue;
      }
      if (entry.name.startsWith('release-test-')) continue;
      results.push(...walkWorkspace(path.join(dir, entry.name), rel));
    } else if (entry.isFile()) {
      if (IGNORED_FILES_WHEN_NO_GIT.some((re) => re.test(rel))) continue;
      results.push(rel);
    }
  }
  return results;
}

function isTextFile(relPath) {
  const ext = path.extname(relPath).toLowerCase();
  if (TEXT_EXTENSIONS.has(ext)) return true;
  const base = path.basename(relPath).toLowerCase();
  return base === '.gitignore' || base === '.nojekyll';
}

function main() {
  const gitFiles = collectFilesFromGit();
  const files = gitFiles ?? walkWorkspace(ROOT);
  const errors = [];

  // Verificar que .gitignore proteja todos los secretos locales
  const gitignorePath = path.join(ROOT, '.gitignore');
  if (!existsSync(gitignorePath)) {
    errors.push('[GITIGNORE] Falta el archivo .gitignore en la raíz');
  } else {
    const gi = readFileSync(gitignorePath, 'utf8');
    for (const reqEntry of REQUIRED_GITIGNORE_ENTRIES) {
      if (!gi.includes(reqEntry)) {
        errors.push(`[GITIGNORE] Falta la regla obligatoria "${reqEntry}" en .gitignore`);
      }
    }
  }

  for (const relRaw of files) {
    const rel = relRaw.replace(/\\/g, '/');
    const abs = path.join(ROOT, rel);
    if (!existsSync(abs)) continue;

    for (const rule of FORBIDDEN_FILE_PATTERNS) {
      if (rule.re.test(rel)) {
        errors.push(`[ARCHIVO PROHIBIDO] ${rel} — ${rule.reason}`);
      }
    }

    if (rel === 'scripts/check-before-push.mjs') continue;

    if (isTextFile(rel)) {
      const stat = statSync(abs);
      if (stat.size <= 2 * 1024 * 1024) {
        const content = readFileSync(abs, 'utf8');
        for (const rule of SECRET_PATTERNS) {
          if (rule.re.test(content)) {
            errors.push(`[CONTENIDO PROHIBIDO] ${rel} — ${rule.reason}`);
          }
        }
      }
    }
  }

  // Verificar que docs/ tenga a lo sumo 1 APK y cero secretos
  const docsDir = path.join(ROOT, 'docs');
  if (existsSync(docsDir)) {
    const docsEntries = readdirSync(docsDir);
    const apks = docsEntries.filter((f) => f.toLowerCase().endsWith('.apk'));
    if (apks.length > 1) {
      errors.push(`[DOCS] Hay más de un APK en docs/: ${apks.join(', ')}`);
    }
    for (const f of docsEntries) {
      if (/\.(keystore|jks|p12|properties)$/i.test(f)) {
        errors.push(`[DOCS] Archivo sensible dentro de docs/: ${f}`);
      }
    }
  }

  if (errors.length > 0) {
    console.error('❌ Verificación previa a push FALLIDA:\n');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(`✅ Verificación previa a push superada (${files.length} archivos revisados, sin secretos ni rutas personales).`);
}

main();
