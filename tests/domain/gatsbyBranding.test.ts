import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_CONFIG } from '../../src/config/appConfig';

const ROOT = path.resolve(__dirname, '..', '..');

const SCAN_DIRS = ['src', 'public', 'docs', 'scripts'];
const SCAN_FILES = [
  'index.html',
  'README.md',
  'vite.config.ts',
  'android/app/src/main/res/values/strings.xml',
  'android/app/build.gradle',
];

const TEXT_EXTS = new Set(['.ts', '.js', '.mjs', '.html', '.css', '.md', '.xml', '.json', '.gradle']);

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile() && TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

describe('Gatsby branding, site, and swipe-only Dashboard invariants', () => {
  it('derives all public URLs from a single HTTPS SITE_URL', () => {
    expect(APP_CONFIG.APP_NAME).toBe('Gatsby');
    expect(APP_CONFIG.CONTACT_EMAIL).toBe('gatsby.app.sv@gmail.com');
    expect(APP_CONFIG.SITE_URL).toBe('https://gatsbyappsv-hash.github.io/Gatsby/');
    expect(APP_CONFIG.DOWNLOAD_PAGE_URL).toBe(APP_CONFIG.SITE_URL);
    expect(APP_CONFIG.PRIVACY_URL).toBe(`${APP_CONFIG.SITE_URL}privacidad.html`);
    expect(APP_CONFIG.UPDATE_MANIFEST_URL).toBe(`${APP_CONFIG.SITE_URL}version.json`);
  });

  it('contains no stray old MICHI / MichitoMoney / AntonioOseasxdxd brand references', () => {
    const files: string[] = [];
    for (const dir of SCAN_DIRS) {
      files.push(...walkFiles(path.join(ROOT, dir)));
    }
    for (const rel of SCAN_FILES) {
      const full = path.join(ROOT, rel);
      if (existsSync(full)) files.push(full);
    }

    const forbidden: string[] = [];
    for (const file of files) {
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        // Strip allowed preserved technical keys & mascot name before checking
        const cleaned = line
          .replace(/Michito/gi, '')
          .replace(/michi_dashboard_chart_idx/g, '')
          .replace(/michi_periodic_gmail_sync/g, '')
          .replace(/\(\?:gatsby\|michi\)-v/g, '');

        if (/\bmichi\b/i.test(cleaned) || /michitomoney/i.test(cleaned) || /antoniooseasxdxd/i.test(cleaned)) {
          forbidden.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }

    expect(forbidden).toEqual([]);
  });

  it('keeps Dashboard carousel swipe-only with no arrows or pan-y touch lock', () => {
    const dashView = readFileSync(path.join(ROOT, 'src', 'ui', 'views', 'dashboardView.ts'), 'utf8');
    const retroCss = readFileSync(path.join(ROOT, 'src', 'styles', 'retroAzul.css'), 'utf8');

    expect(dashView).not.toContain('◀');
    expect(dashView).not.toContain('▶');
    expect(dashView).not.toContain('ra-dash-nav-btn');
    expect(dashView).not.toContain('ra-dash-dot-btn');
    expect(dashView).toContain('aria-roledescription');

    const trackMatch = /\.ra-dash-carousel-track\s*\{[^}]*\}/.exec(retroCss);
    expect(trackMatch).toBeTruthy();
    expect(trackMatch![0]).toContain('scroll-snap-type: x mandatory');
    expect(trackMatch![0]).toContain('overscroll-behavior-x: contain');
    expect(trackMatch![0]).not.toContain('touch-action: pan-y');
  });

  it('ships complete self-hosted bilingual website in docs/ and docs/en/', () => {
    const requiredFiles = [
      'docs/.nojekyll',
      'docs/index.html',
      'docs/como-funciona.html',
      'docs/soporte.html',
      'docs/privacidad.html',
      'docs/terminos.html',
      'docs/404.html',
      'docs/en/index.html',
      'docs/en/como-funciona.html',
      'docs/en/soporte.html',
      'docs/en/privacidad.html',
      'docs/en/terminos.html',
      'docs/assets/site.css',
      'docs/assets/og-image.png',
      'docs/assets/favicon.svg',
      'docs/assets/fonts/pixelify-sans-700.woff2',
      'docs/assets/fonts/inter-400.woff2',
    ];

    for (const rel of requiredFiles) {
      expect(existsSync(path.join(ROOT, rel)), `Missing ${rel}`).toBe(true);
    }

    const limitedUsePhrase =
      "Gatsby's use and transfer to any other app of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.";
    const privEs = readFileSync(path.join(ROOT, 'docs', 'privacidad.html'), 'utf8');
    const privEn = readFileSync(path.join(ROOT, 'docs', 'en', 'privacidad.html'), 'utf8');
    expect(privEs).toContain(limitedUsePhrase);
    expect(privEn).toContain(limitedUsePhrase);

    // Ensure no external CDN script/stylesheet links in docs HTML
    const htmlFiles = walkFiles(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.html'));
    for (const htmlFile of htmlFiles) {
      const content = readFileSync(htmlFile, 'utf8');
      expect(content).not.toMatch(/<script[^>]+src="https?:\/\//i);
      expect(content).not.toMatch(/<link[^>]+rel="stylesheet"[^>]+href="https?:\/\//i);
    }

    // Ensure total docs/assets size (excluding APK) is well under 1 MB
    const assetFiles = readdirSync(path.join(ROOT, 'docs', 'assets'), { recursive: true })
      .map((f) => path.join(ROOT, 'docs', 'assets', String(f)))
      .filter((p) => existsSync(p) && statSync(p).isFile());
    const totalAssetBytes = assetFiles.reduce((acc, p) => acc + statSync(p).size, 0);
    expect(totalAssetBytes).toBeLessThan(1024 * 1024);
  });
});
