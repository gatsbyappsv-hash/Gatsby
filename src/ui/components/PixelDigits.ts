import { escapeHtml } from '../dom';

/**
 * Fuente de dígitos pixel art dibujada a mano en matriz exacta de 5 columnas x 7 filas.
 * Diseñada para máxima legibilidad en pantallas pequeñas:
 * - 5 con tope plano arriba y abierto abajo a la izquierda (imposible confundir con 8)
 * - 8 completamente cerrado arriba y abajo con cintura clara
 * - 6 y 9 con aro bien definido y cola abierta
 * - 1 con bandera superior y base plana
 * - 0 con barra diagonal central
 */
export const PIXEL_DIGIT_GLYPHS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  '0': [
    '.XXX.',
    'X...X',
    'X..XX',
    'X.X.X',
    'XX..X',
    'X...X',
    '.XXX.',
  ],
  '1': [
    '..X..',
    '.XX..',
    '..X..',
    '..X..',
    '..X..',
    '..X..',
    'XXXXX',
  ],
  '2': [
    '.XXX.',
    'X...X',
    '....X',
    '..XX.',
    '.X...',
    'X....',
    'XXXXX',
  ],
  '3': [
    'XXXX.',
    '....X',
    '....X',
    '.XXX.',
    '....X',
    '....X',
    'XXXX.',
  ],
  '4': [
    '...X.',
    '..XX.',
    '.X.X.',
    'X..X.',
    'XXXXX',
    '...X.',
    '...X.',
  ],
  '5': [
    'XXXXX',
    'X....',
    'X....',
    'XXXX.',
    '....X',
    '....X',
    'XXXX.',
  ],
  '6': [
    '.XXXX',
    'X....',
    'X....',
    'XXXX.',
    'X...X',
    'X...X',
    '.XXX.',
  ],
  '7': [
    'XXXXX',
    '....X',
    '...X.',
    '..X..',
    '.X...',
    '.X...',
    '.X...',
  ],
  '8': [
    '.XXX.',
    'X...X',
    'X...X',
    '.XXX.',
    'X...X',
    'X...X',
    '.XXX.',
  ],
  '9': [
    '.XXX.',
    'X...X',
    'X...X',
    '.XXXX',
    '....X',
    '....X',
    'XXXX.',
  ],
  '•': [
    '...',
    '...',
    'XX.',
    'XX.',
    '...',
    '...',
    '...',
  ],
  '.': [
    '..',
    '..',
    '..',
    '..',
    '..',
    'XX',
    'XX',
  ],
  ',': [
    '..',
    '..',
    '..',
    '..',
    '.X',
    '.X',
    'X.',
  ],
  '$': [
    '..X..',
    '.XXXX',
    'X.X..',
    '.XXX.',
    '..X.X',
    'XXXX.',
    '..X..',
  ],
  '-': [
    '....',
    '....',
    '....',
    'XXXX',
    '....',
    '....',
    '....',
  ],
  '+': [
    '.....',
    '..X..',
    '..X..',
    'XXXXX',
    '..X..',
    '..X..',
    '.....',
  ],
  ' ': [
    '...',
    '...',
    '...',
    '...',
    '...',
    '...',
    '...',
  ],
});

export interface PixelDigitsOptions {
  /** Altura en píxeles CSS (mínimo recomendado: 14 px; ideal múltiplos de 7 como 14, 18, 21, 28). */
  height?: number;
  color?: string;
  /** Espacio entre caracteres en píxeles del grid (1 por defecto). */
  letterSpacingPx?: number;
  ariaLabel?: string;
}

/**
 * Renderiza una cadena de dígitos/símbolos en SVG pixel-art 5x7 nítido (`shape-rendering="crispEdges"`).
 */
export function renderPixelDigitsSvg(
  text: string,
  options: PixelDigitsOptions = {},
): string {
  const heightPx = Math.max(14, Math.round(options.height ?? 18));
  const color = options.color ?? 'currentColor';
  const spacing = Math.max(1, Math.round(options.letterSpacingPx ?? 1));
  const chars = [...text];

  let cursorX = 0;
  const rects: string[] = [];

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const glyph = PIXEL_DIGIT_GLYPHS[ch] ?? PIXEL_DIGIT_GLYPHS[' '];
    const glyphWidth = glyph[0]?.length ?? 3;

    for (let y = 0; y < glyph.length; y++) {
      const row = glyph[y];
      let runStart = -1;
      for (let x = 0; x <= row.length; x++) {
        const on = x < row.length && row[x] === 'X';
        if (on && runStart === -1) {
          runStart = x;
        } else if (!on && runStart !== -1) {
          rects.push(`M${cursorX + runStart} ${y}h${x - runStart}v1h-${x - runStart}z`);
          runStart = -1;
        }
      }
    }

    cursorX += glyphWidth;
    if (i < chars.length - 1) {
      cursorX += spacing;
    }
  }

  const viewWidth = Math.max(1, cursorX);
  const viewHeight = 7;
  const widthPx = Math.round((viewWidth / viewHeight) * heightPx);
  const label = options.ariaLabel ?? text;

  return `
    <svg
      class="ra-pixel-digits"
      width="${widthPx}"
      height="${heightPx}"
      viewBox="0 0 ${viewWidth} ${viewHeight}"
      shape-rendering="crispEdges"
      role="img"
      aria-label="${escapeHtml(label)}"
      data-pixel-digits="${escapeHtml(text)}"
      style="display:inline-block;vertical-align:middle;max-width:100%;height:${heightPx}px;width:auto;flex-shrink:0"
    ><path fill="${escapeHtml(color)}" d="${rects.join('')}"/></svg>
  `.trim();
}
