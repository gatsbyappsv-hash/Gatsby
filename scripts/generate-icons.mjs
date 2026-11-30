#!/usr/bin/env node
/**
 * Genera de forma reproducible todos los íconos pixel art de Gatsby (bordes nítidos,
 * sin suavizado) a partir de la cuadrícula 16x16 oficial definida en gatsby-icon.svg
 * y verificando la presencia de gatsby-icon-1024.png.
 *
 * Salidas:
 * - Android launcher por densidad (ldpi..xxxhdpi): ic_launcher.png (redondeado) e ic_launcher_round.png (circular)
 * - Android adaptive icon: foreground 432x432 (G dorada dentro del 66% central), background #2F5BEA,
 *   vector drawables + capa monochrome para íconos temáticos (Android 13+)
 * - Android splash screens (todas las carpetas drawable*\/splash.png)
 * - Web favicons / PWA icons en public/ (favicon.svg, favicon-32x32.png, apple-touch-icon.png, icon-192.png, icon-512.png)
 * - Open Graph image 1200x630 en docs/assets/og-image.png
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const BLUE_HEX = '#2F5BEA';
const GOLD_HEX = '#FFC93C';
const BLUE_RGBA = [0x2f, 0x5b, 0xea, 0xff];
const GOLD_RGBA = [0xff, 0xc9, 0x3c, 0xff];
const WHITE_RGBA = [0xff, 0xff, 0xff, 0xff];
const INK_RGBA = [0x11, 0x11, 0x11, 0xff];
const TRANSPARENT_RGBA = [0, 0, 0, 0];

// Celdas exactas de la G pixel art en cuadrícula 16x16 (x, y, w, h)
const G_CELLS = [
  [5, 3, 6, 1],
  [4, 4, 8, 1],
  [3, 5, 3, 6],
  [10, 5, 3, 1],
  [8, 8, 5, 2],
  [10, 10, 3, 1],
  [4, 11, 9, 1],
  [5, 12, 6, 1],
];

// Mapa 16x16 booleano de la G
const G_GRID = Array.from({ length: 16 }, () => Array(16).fill(false));
for (const [rx, ry, rw, rh] of G_CELLS) {
  for (let y = ry; y < ry + rh; y++) {
    for (let x = rx; x < rx + rw; x++) {
      G_GRID[y][x] = true;
    }
  }
}

// --- Codificador PNG puro (RGBA 8-bit, sin dependencias externas) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, pixels) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filtro None
    pixels.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createCanvas(width, height, bgRgba) {
  const buf = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    buf[off] = bgRgba[0];
    buf[off + 1] = bgRgba[1];
    buf[off + 2] = bgRgba[2];
    buf[off + 3] = bgRgba[3];
  }
  return buf;
}

function fillRect(buf, cw, ch, x0, y0, w, h, rgba) {
  const startX = Math.max(0, Math.round(x0));
  const startY = Math.max(0, Math.round(y0));
  const endX = Math.min(cw, Math.round(x0 + w));
  const endY = Math.min(ch, Math.round(y0 + h));
  for (let y = startY; y < endY; y++) {
    for (let x = startX; x < endX; x++) {
      const off = (y * cw + x) * 4;
      buf[off] = rgba[0];
      buf[off + 1] = rgba[1];
      buf[off + 2] = rgba[2];
      buf[off + 3] = rgba[3];
    }
  }
}

/**
 * Dibuja la cuadrícula 16x16 de la G (sin suavizar) escalada exactamente al cuadro [originX..originX+boxSize].
 */
function drawPixelG(buf, cw, ch, originX, originY, boxSize, fgRgba) {
  for (let gy = 0; gy < 16; gy++) {
    const py0 = originY + Math.floor((gy * boxSize) / 16);
    const py1 = originY + Math.floor(((gy + 1) * boxSize) / 16);
    for (let gx = 0; gx < 16; gx++) {
      if (!G_GRID[gy][gx]) continue;
      const px0 = originX + Math.floor((gx * boxSize) / 16);
      const px1 = originX + Math.floor(((gx + 1) * boxSize) / 16);
      fillRect(buf, cw, ch, px0, py0, px1 - px0, py1 - py0, fgRgba);
    }
  }
}

function applyMask(buf, size, mode) {
  if (mode === 'square') return;
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const radius = mode === 'circle' ? size / 2 : size * 0.22;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let inside = true;
      if (mode === 'circle') {
        const dx = x - cx;
        const dy = y - cy;
        inside = dx * dx + dy * dy <= radius * radius;
      } else if (mode === 'rounded') {
        const r = radius;
        const inLeft = x < r;
        const inRight = x > size - 1 - r;
        const inTop = y < r;
        const inBottom = y > size - 1 - r;
        if ((inLeft || inRight) && (inTop || inBottom)) {
          const cornerX = inLeft ? r : size - 1 - r;
          const cornerY = inTop ? r : size - 1 - r;
          const dx = x - cornerX;
          const dy = y - cornerY;
          inside = dx * dx + dy * dy <= r * r;
        }
      }
      if (!inside) {
        const off = (y * size + x) * 4;
        buf[off] = 0;
        buf[off + 1] = 0;
        buf[off + 2] = 0;
        buf[off + 3] = 0;
      }
    }
  }
}

function renderSquareIconPng(size, maskMode = 'square') {
  const buf = createCanvas(size, size, BLUE_RGBA);
  drawPixelG(buf, size, size, 0, 0, size, GOLD_RGBA);
  applyMask(buf, size, maskMode);
  return encodeRgbaPng(size, size, buf);
}

/**
 * Capa frontal del ícono adaptable Android (108dp):
 * La G (10x10 celdas útiles dentro de 16x16) se dibuja dentro del 66% central (zona segura).
 */
function renderAdaptiveForegroundPng(size) {
  const buf = createCanvas(size, size, TRANSPARENT_RGBA);
  const safeBox = Math.round(size * 0.66);
  const origin = Math.round((size - safeBox) / 2);
  drawPixelG(buf, size, size, origin, origin, safeBox, GOLD_RGBA);
  return encodeRgbaPng(size, size, buf);
}

function renderSolidBgPng(size) {
  const buf = createCanvas(size, size, BLUE_RGBA);
  return encodeRgbaPng(size, size, buf);
}

function renderSplashPng(width, height) {
  const buf = createCanvas(width, height, BLUE_RGBA);
  const minSide = Math.min(width, height);
  const gBox = Math.max(64, Math.floor((minSide * 0.36) / 16) * 16);
  const ox = Math.floor((width - gBox) / 2);
  const oy = Math.floor((height - gBox) / 2);
  drawPixelG(buf, width, height, ox, oy, gBox, GOLD_RGBA);
  return encodeRgbaPng(width, height, buf);
}

// Letras 5x7 para dibujar "GATSBY" en la tarjeta og:image (1200x630)
const PIXEL_FONT_5X7 = {
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
};

function drawPixelWord(buf, cw, ch, word, startX, startY, scale, rgba) {
  let cursorX = startX;
  for (const chKey of word) {
    const glyph = PIXEL_FONT_5X7[chKey];
    if (glyph) {
      for (let r = 0; r < glyph.length; r++) {
        for (let c = 0; c < glyph[r].length; c++) {
          if (glyph[r][c] === '1') {
            fillRect(buf, cw, ch, cursorX + c * scale, startY + r * scale, scale, scale, rgba);
          }
        }
      }
      cursorX += 6 * scale;
    } else {
      cursorX += 4 * scale;
    }
  }
}

function renderOgImagePng() {
  const w = 1200;
  const h = 630;
  const buf = createCanvas(w, h, BLUE_RGBA);

  // Marco pixel exterior e interior
  fillRect(buf, w, h, 24, 24, w - 48, 8, GOLD_RGBA);
  fillRect(buf, w, h, 24, h - 32, w - 48, 8, GOLD_RGBA);
  fillRect(buf, w, h, 24, 24, 8, h - 48, GOLD_RGBA);
  fillRect(buf, w, h, w - 32, 24, 8, h - 48, GOLD_RGBA);

  // Icono G grande a la izquierda (352x352 = 16*22)
  const gSize = 352;
  const gx = 92;
  const gy = Math.floor((h - gSize) / 2);
  // Sombra dura pixel
  drawPixelG(buf, w, h, gx + 10, gy + 10, gSize, INK_RGBA);
  drawPixelG(buf, w, h, gx, gy, gSize, GOLD_RGBA);

  // Título "GATSBY" pixel art a la derecha
  const scale = 18;
  const tx = 480;
  const ty = Math.floor((h - 7 * scale) / 2);
  drawPixelWord(buf, w, h, 'GATSBY', tx + 6, ty + 6, scale, INK_RGBA);
  drawPixelWord(buf, w, h, 'GATSBY', tx, ty, scale, WHITE_RGBA);

  // Línea dorada decorativa debajo del título
  fillRect(buf, w, h, tx, ty + 7 * scale + 28, 6 * 6 * scale - scale, 12, GOLD_RGBA);

  return encodeRgbaPng(w, h, buf);
}

function writeBin(relPath, buf) {
  const abs = path.join(ROOT, relPath);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, buf);
}

function writeText(relPath, content) {
  const abs = path.join(ROOT, relPath);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
}

function buildAdaptiveVectorXml(fillColor) {
  // Viewport 108x108; cuadrícula 16x16 mapeada a [22..86] (64x64 = 59.2%, dentro del 66% seguro)
  const scale = 4; // 16 * 4 = 64
  const offset = 22;
  const pathParts = G_CELLS.map(([x, y, w, h]) => {
    const vx = offset + x * scale;
    const vy = offset + y * scale;
    const vw = w * scale;
    const vh = h * scale;
    return `M${vx},${vy}h${vw}v${vh}h-${vw}z`;
  }).join('');

  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="${fillColor}"
        android:pathData="${pathParts}" />
</vector>
`;
}

function buildCleanFaviconSvg() {
  const rects = G_CELLS.map(
    ([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`,
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><rect width="16" height="16" fill="${BLUE_HEX}"/><g fill="${GOLD_HEX}">${rects}</g></svg>\n`;
}

function main() {
  const svgSrc = path.join(ROOT, 'gatsby-icon.svg');
  const pngSrc = path.join(ROOT, 'gatsby-icon-1024.png');
  if (!existsSync(svgSrc) || !existsSync(pngSrc)) {
    throw new Error('Faltan gatsby-icon.svg o gatsby-icon-1024.png en la raíz del proyecto.');
  }

  // 1) Android launcher icons por densidad (redondeados y circulares) + capas adaptables PNG
  const densities = [
    { name: 'ldpi', launcher: 36, adaptive: 81 },
    { name: 'mdpi', launcher: 48, adaptive: 108 },
    { name: 'hdpi', launcher: 72, adaptive: 162 },
    { name: 'xhdpi', launcher: 96, adaptive: 216 },
    { name: 'xxhdpi', launcher: 144, adaptive: 324 },
    { name: 'xxxhdpi', launcher: 192, adaptive: 432 },
  ];

  for (const d of densities) {
    const dir = `android/app/src/main/res/mipmap-${d.name}`;
    writeBin(`${dir}/ic_launcher.png`, renderSquareIconPng(d.launcher, 'rounded'));
    writeBin(`${dir}/ic_launcher_round.png`, renderSquareIconPng(d.launcher, 'circle'));
    writeBin(`${dir}/ic_launcher_foreground.png`, renderAdaptiveForegroundPng(d.adaptive));
    writeBin(`${dir}/ic_launcher_background.png`, renderSolidBgPng(d.adaptive));
  }

  // 2) Android adaptive icon XML (background #2F5BEA, foreground G dorada, monochrome G blanca)
  writeText(
    'android/app/src/main/res/values/ic_launcher_background.xml',
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BLUE_HEX}</color>\n</resources>\n`,
  );

  writeText(
    'android/app/src/main/res/drawable/ic_launcher_background.xml',
    `<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp"\n    android:height="108dp"\n    android:viewportWidth="108"\n    android:viewportHeight="108">\n    <path\n        android:fillColor="${BLUE_HEX}"\n        android:pathData="M0,0h108v108h-108z" />\n</vector>\n`,
  );

  writeText(
    'android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml',
    buildAdaptiveVectorXml(GOLD_HEX),
  );
  writeText(
    'android/app/src/main/res/drawable-v24/ic_launcher_monochrome.xml',
    buildAdaptiveVectorXml('#FFFFFF'),
  );

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />
</adaptive-icon>
`;
  writeText('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', adaptiveXml);
  writeText('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', adaptiveXml);

  // 3) Android splash screens con la G dorada sobre #2F5BEA
  const splashTargets = [
    ['drawable', 480, 800],
    ['drawable-night', 480, 800],
    ['drawable-port-ldpi', 240, 320],
    ['drawable-port-mdpi', 320, 480],
    ['drawable-port-hdpi', 480, 800],
    ['drawable-port-xhdpi', 720, 1280],
    ['drawable-port-xxhdpi', 960, 1600],
    ['drawable-port-xxxhdpi', 1280, 1920],
    ['drawable-port-night-ldpi', 240, 320],
    ['drawable-port-night-mdpi', 320, 480],
    ['drawable-port-night-hdpi', 480, 800],
    ['drawable-port-night-xhdpi', 720, 1280],
    ['drawable-port-night-xxhdpi', 960, 1600],
    ['drawable-port-night-xxxhdpi', 1280, 1920],
    ['drawable-land-ldpi', 320, 240],
    ['drawable-land-mdpi', 480, 320],
    ['drawable-land-hdpi', 800, 480],
    ['drawable-land-xhdpi', 1280, 720],
    ['drawable-land-xxhdpi', 1600, 960],
    ['drawable-land-xxxhdpi', 1920, 1280],
    ['drawable-land-night-ldpi', 320, 240],
    ['drawable-land-night-mdpi', 480, 320],
    ['drawable-land-night-hdpi', 800, 480],
    ['drawable-land-night-xhdpi', 1280, 720],
    ['drawable-land-night-xxhdpi', 1600, 960],
    ['drawable-land-night-xxxhdpi', 1920, 1280],
  ];

  for (const [folder, w, h] of splashTargets) {
    writeBin(`android/app/src/main/res/${folder}/splash.png`, renderSplashPng(w, h));
  }

  // 4) Favicons e íconos web en public/ y docs/assets/
  const cleanSvg = buildCleanFaviconSvg();
  const fav32 = renderSquareIconPng(32, 'rounded');
  const apple180 = renderSquareIconPng(180, 'square');
  const icon192 = renderSquareIconPng(192, 'rounded');
  const icon512 = renderSquareIconPng(512, 'rounded');
  const ogImg = renderOgImagePng();

  writeText('public/favicon.svg', cleanSvg);
  writeBin('public/favicon-32x32.png', fav32);
  writeBin('public/apple-touch-icon.png', apple180);
  writeBin('public/icon-192.png', icon192);
  writeBin('public/icon-512.png', icon512);

  writeText('docs/assets/favicon.svg', cleanSvg);
  writeBin('docs/assets/favicon-32x32.png', fav32);
  writeBin('docs/assets/apple-touch-icon.png', apple180);
  writeBin('docs/assets/icon-192.png', icon192);
  writeBin('docs/assets/icon-512.png', icon512);
  writeBin('docs/assets/og-image.png', ogImg);

  console.log('Íconos pixel art de Gatsby generados correctamente (Android, splash, web y og-image).');
}

main();
