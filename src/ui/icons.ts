/**
 * Íconos de pixel 16x16 dibujados con rectángulos usando fill="currentColor".
 * Sin emojis ni librerías de íconos.
 */

export type PixelIconName =
  | 'resumen'
  | 'movimientos'
  | 'dashboard'
  | 'plus'
  | 'back'
  | 'cuentas'
  | 'presupuesto'
  | 'metas'
  | 'reportes'
  | 'revisar'
  | 'config'
  | 'bancos'
  | 'comentarios'
  | 'buscar'
  | 'menu'
  | 'folder'
  | 'hourglass'
  | 'lock'
  | 'warning'
  | 'info'
  | 'question'
  | 'error'
  | 'chevron-down'
  | 'clock'
  | 'cat-comida'
  | 'cat-supermercado'
  | 'cat-transporte'
  | 'cat-servicios'
  | 'cat-suscripciones'
  | 'cat-salud'
  | 'cat-educacion'
  | 'cat-ocio'
  | 'cat-hogar'
  | 'cat-ahorro'
  | 'cat-ingresos'
  | 'cat-otros';

const ICON_RECTS: Record<PixelIconName, string> = {
  // Casa / Resumen
  resumen: `
    <rect x="7" y="1" width="2" height="2"/>
    <rect x="5" y="3" width="6" height="2"/>
    <rect x="3" y="5" width="10" height="2"/>
    <rect x="1" y="7" width="14" height="2"/>
    <rect x="3" y="9" width="3" height="6"/>
    <rect x="10" y="9" width="3" height="6"/>
    <rect x="6" y="9" width="4" height="2"/>
    <rect x="3" y="14" width="10" height="1"/>
  `,

  // Libreta / Movimientos
  movimientos: `
    <rect x="3" y="1" width="11" height="2"/>
    <rect x="3" y="13" width="11" height="2"/>
    <rect x="3" y="1" width="2" height="14"/>
    <rect x="12" y="1" width="2" height="14"/>
    <rect x="1" y="4" width="2" height="1"/>
    <rect x="1" y="8" width="2" height="1"/>
    <rect x="1" y="12" width="2" height="1"/>
    <rect x="6" y="5" width="5" height="1"/>
    <rect x="6" y="8" width="5" height="1"/>
    <rect x="6" y="11" width="4" height="1"/>
  `,

  // Gráfico de barras / Dashboard
  dashboard: `
    <rect x="1" y="13" width="14" height="2"/>
    <rect x="2" y="8" width="3" height="5"/>
    <rect x="6" y="5" width="3" height="8"/>
    <rect x="10" y="2" width="3" height="11"/>
  `,

  // Signo más
  plus: `
    <rect x="7" y="2" width="2" height="12"/>
    <rect x="2" y="7" width="12" height="2"/>
  `,

  // Flecha volver
  back: `
    <rect x="7" y="2" width="2" height="2"/>
    <rect x="5" y="4" width="2" height="2"/>
    <rect x="3" y="6" width="2" height="2"/>
    <rect x="2" y="7" width="12" height="2"/>
    <rect x="3" y="8" width="2" height="2"/>
    <rect x="5" y="10" width="2" height="2"/>
    <rect x="7" y="12" width="2" height="2"/>
  `,

  // Tarjeta / Cuentas
  cuentas: `
    <rect x="1" y="3" width="14" height="2"/>
    <rect x="1" y="11" width="14" height="2"/>
    <rect x="1" y="3" width="2" height="10"/>
    <rect x="13" y="3" width="2" height="10"/>
    <rect x="2" y="6" width="12" height="2"/>
    <rect x="4" y="9" width="3" height="1"/>
    <rect x="9" y="9" width="3" height="1"/>
  `,

  // Sobre / Presupuesto
  presupuesto: `
    <rect x="1" y="3" width="14" height="2"/>
    <rect x="1" y="12" width="14" height="2"/>
    <rect x="1" y="3" width="2" height="11"/>
    <rect x="13" y="3" width="2" height="11"/>
    <rect x="3" y="5" width="2" height="2"/>
    <rect x="5" y="7" width="2" height="2"/>
    <rect x="7" y="8" width="2" height="2"/>
    <rect x="9" y="7" width="2" height="2"/>
    <rect x="11" y="5" width="2" height="2"/>
  `,

  // Alcancía / Metas
  metas: `
    <rect x="6" y="1" width="4" height="2"/>
    <rect x="4" y="4" width="8" height="2"/>
    <rect x="2" y="6" width="12" height="6"/>
    <rect x="14" y="8" width="1" height="2"/>
    <rect x="4" y="12" width="2" height="3"/>
    <rect x="10" y="12" width="2" height="3"/>
  `,

  // Reportes
  reportes: `
    <rect x="2" y="1" width="12" height="2"/>
    <rect x="2" y="13" width="12" height="2"/>
    <rect x="2" y="1" width="2" height="14"/>
    <rect x="12" y="1" width="2" height="14"/>
    <rect x="5" y="9" width="2" height="3"/>
    <rect x="8" y="6" width="2" height="6"/>
    <rect x="5" y="4" width="5" height="1"/>
  `,

  // Bandeja / Por revisar
  revisar: `
    <rect x="7" y="1" width="2" height="4"/>
    <rect x="7" y="6" width="2" height="2"/>
    <rect x="1" y="9" width="14" height="2"/>
    <rect x="1" y="13" width="14" height="2"/>
    <rect x="1" y="9" width="2" height="6"/>
    <rect x="13" y="9" width="2" height="6"/>
  `,

  // Engranaje / Configuración
  config: `
    <rect x="6" y="1" width="4" height="2"/>
    <rect x="6" y="13" width="4" height="2"/>
    <rect x="1" y="6" width="2" height="4"/>
    <rect x="13" y="6" width="2" height="4"/>
    <rect x="3" y="3" width="10" height="2"/>
    <rect x="3" y="11" width="10" height="2"/>
    <rect x="3" y="3" width="2" height="10"/>
    <rect x="11" y="3" width="2" height="10"/>
    <rect x="6" y="6" width="4" height="4"/>
  `,

  // Edificio / Tus bancos
  bancos: `
    <rect x="7" y="1" width="2" height="1"/>
    <rect x="4" y="2" width="8" height="2"/>
    <rect x="2" y="4" width="12" height="2"/>
    <rect x="3" y="6" width="2" height="6"/>
    <rect x="7" y="6" width="2" height="6"/>
    <rect x="11" y="6" width="2" height="6"/>
    <rect x="1" y="12" width="14" height="2"/>
  `,

  // Globo de mensaje / Comentarios
  comentarios: `
    <rect x="2" y="2" width="12" height="2"/>
    <rect x="2" y="10" width="5" height="2"/>
    <rect x="9" y="10" width="5" height="2"/>
    <rect x="2" y="2" width="2" height="10"/>
    <rect x="12" y="2" width="2" height="10"/>
    <rect x="5" y="12" width="2" height="2"/>
    <rect x="7" y="11" width="2" height="2"/>
    <rect x="5" y="6" width="6" height="1"/>
    <rect x="5" y="8" width="4" height="1"/>
  `,

  // Lupa / Descubrir remitentes (solo depuración)
  buscar: `
    <rect x="4" y="2" width="6" height="2"/>
    <rect x="4" y="9" width="6" height="2"/>
    <rect x="2" y="4" width="2" height="5"/>
    <rect x="10" y="4" width="2" height="5"/>
    <rect x="10" y="10" width="2" height="2"/>
    <rect x="12" y="12" width="2" height="2"/>
  `,

  // Menú / Más
  menu: `
    <rect x="2" y="3" width="12" height="2"/>
    <rect x="2" y="7" width="12" height="2"/>
    <rect x="2" y="11" width="12" height="2"/>
  `,

  // Carpeta
  folder: `
    <rect x="1" y="3" width="6" height="2"/>
    <rect x="1" y="5" width="14" height="2"/>
    <rect x="1" y="12" width="14" height="2"/>
    <rect x="1" y="5" width="2" height="9"/>
    <rect x="13" y="5" width="2" height="9"/>
  `,

  // Reloj de arena
  hourglass: `
    <rect x="2" y="1" width="12" height="2"/>
    <rect x="2" y="13" width="12" height="2"/>
    <rect x="3" y="3" width="2" height="3"/>
    <rect x="11" y="3" width="2" height="3"/>
    <rect x="5" y="6" width="6" height="2"/>
    <rect x="7" y="8" width="2" height="2"/>
    <rect x="3" y="10" width="2" height="3"/>
    <rect x="11" y="10" width="2" height="3"/>
    <rect x="5" y="11" width="6" height="2"/>
  `,

  // Candado
  lock: `
    <rect x="5" y="1" width="6" height="2"/>
    <rect x="4" y="3" width="2" height="4"/>
    <rect x="10" y="3" width="2" height="4"/>
    <rect x="3" y="7" width="10" height="8"/>
  `,

  // Alerta / Advertencia
  warning: `
    <rect x="7" y="1" width="2" height="2"/>
    <rect x="5" y="3" width="6" height="2"/>
    <rect x="4" y="5" width="2" height="3"/>
    <rect x="10" y="5" width="2" height="3"/>
    <rect x="3" y="8" width="2" height="4"/>
    <rect x="11" y="8" width="2" height="4"/>
    <rect x="2" y="12" width="12" height="2"/>
    <rect x="7" y="6" width="2" height="4"/>
    <rect x="7" y="11" width="2" height="1"/>
  `,

  info: `
    <rect x="4" y="1" width="8" height="2"/>
    <rect x="4" y="13" width="8" height="2"/>
    <rect x="1" y="4" width="2" height="8"/>
    <rect x="13" y="4" width="2" height="8"/>
    <rect x="7" y="4" width="2" height="2"/>
    <rect x="7" y="7" width="2" height="5"/>
  `,

  question: `
    <rect x="5" y="2" width="6" height="2"/>
    <rect x="9" y="4" width="2" height="3"/>
    <rect x="7" y="7" width="2" height="2"/>
    <rect x="7" y="11" width="2" height="2"/>
  `,

  error: `
    <rect x="3" y="3" width="2" height="2"/>
    <rect x="5" y="5" width="2" height="2"/>
    <rect x="7" y="7" width="2" height="2"/>
    <rect x="9" y="9" width="2" height="2"/>
    <rect x="11" y="11" width="2" height="2"/>
    <rect x="11" y="3" width="2" height="2"/>
    <rect x="9" y="5" width="2" height="2"/>
    <rect x="5" y="9" width="2" height="2"/>
    <rect x="3" y="11" width="2" height="2"/>
  `,

  'chevron-down': `
    <rect x="2" y="5" width="2" height="2"/>
    <rect x="4" y="7" width="2" height="2"/>
    <rect x="6" y="9" width="4" height="2"/>
    <rect x="10" y="7" width="2" height="2"/>
    <rect x="12" y="5" width="2" height="2"/>
  `,

  clock: `
    <rect x="5" y="1" width="6" height="2"/>
    <rect x="3" y="3" width="2" height="2"/>
    <rect x="11" y="3" width="2" height="2"/>
    <rect x="1" y="5" width="2" height="6"/>
    <rect x="13" y="5" width="2" height="6"/>
    <rect x="3" y="11" width="2" height="2"/>
    <rect x="11" y="11" width="2" height="2"/>
    <rect x="5" y="13" width="6" height="2"/>
    <rect x="7" y="4" width="2" height="5"/>
    <rect x="9" y="7" width="3" height="2"/>
  `,

  // --- Categorías (16x16 currentColor) ---
  'cat-comida': `
    <rect x="3" y="2" width="1" height="5"/>
    <rect x="5" y="2" width="1" height="5"/>
    <rect x="3" y="6" width="3" height="2"/>
    <rect x="4" y="8" width="1" height="6"/>
    <rect x="10" y="2" width="3" height="6"/>
    <rect x="11" y="8" width="2" height="6"/>
  `,
  'cat-supermercado': `
    <rect x="1" y="3" width="3" height="2"/>
    <rect x="3" y="5" width="11" height="2"/>
    <rect x="3" y="9" width="11" height="2"/>
    <rect x="3" y="5" width="2" height="6"/>
    <rect x="12" y="5" width="2" height="6"/>
    <rect x="5" y="12" width="2" height="2"/>
    <rect x="10" y="12" width="2" height="2"/>
  `,
  'cat-transporte': `
    <rect x="4" y="4" width="8" height="2"/>
    <rect x="2" y="6" width="12" height="5"/>
    <rect x="3" y="11" width="3" height="3"/>
    <rect x="10" y="11" width="3" height="3"/>
  `,
  'cat-servicios': `
    <rect x="8" y="1" width="3" height="3"/>
    <rect x="6" y="4" width="4" height="3"/>
    <rect x="4" y="7" width="8" height="2"/>
    <rect x="6" y="9" width="4" height="3"/>
    <rect x="5" y="12" width="3" height="3"/>
  `,
  'cat-suscripciones': `
    <rect x="2" y="3" width="12" height="2"/>
    <rect x="2" y="11" width="12" height="2"/>
    <rect x="2" y="3" width="2" height="10"/>
    <rect x="12" y="3" width="2" height="10"/>
    <rect x="6" y="6" width="2" height="4"/>
    <rect x="8" y="7" width="2" height="2"/>
  `,
  'cat-salud': `
    <rect x="6" y="2" width="4" height="12"/>
    <rect x="2" y="6" width="12" height="4"/>
  `,
  'cat-educacion': `
    <rect x="2" y="3" width="12" height="2"/>
    <rect x="2" y="11" width="12" height="2"/>
    <rect x="2" y="3" width="2" height="10"/>
    <rect x="7" y="3" width="2" height="10"/>
    <rect x="12" y="3" width="2" height="10"/>
  `,
  // Control de videojuegos / Ocio (100% currentColor, funciona en fondos claros y oscuros)
  'cat-ocio': `
    <rect x="3" y="3" width="10" height="2"/>
    <rect x="1" y="5" width="2" height="7"/>
    <rect x="13" y="5" width="2" height="7"/>
    <rect x="3" y="10" width="3" height="2"/>
    <rect x="10" y="10" width="3" height="2"/>
    <rect x="6" y="9" width="4" height="2"/>
    <rect x="4" y="6" width="1" height="3"/>
    <rect x="3" y="7" width="3" height="1"/>
    <rect x="10" y="6" width="2" height="1"/>
    <rect x="11" y="8" width="2" height="1"/>
  `,
  'cat-hogar': `
    <rect x="7" y="2" width="2" height="2"/>
    <rect x="5" y="4" width="6" height="2"/>
    <rect x="3" y="6" width="10" height="2"/>
    <rect x="3" y="8" width="2" height="6"/>
    <rect x="11" y="8" width="2" height="6"/>
    <rect x="3" y="13" width="10" height="1"/>
    <rect x="7" y="10" width="2" height="4"/>
  `,
  // Alcancía / Ahorro
  'cat-ahorro': `
    <rect x="6" y="1" width="4" height="2"/>
    <rect x="4" y="4" width="8" height="2"/>
    <rect x="2" y="6" width="12" height="6"/>
    <rect x="14" y="8" width="1" height="2"/>
    <rect x="4" y="12" width="2" height="2"/>
    <rect x="10" y="12" width="2" height="2"/>
  `,
  // Moneda con flecha arriba / Ingresos
  'cat-ingresos': `
    <rect x="7" y="1" width="2" height="2"/>
    <rect x="5" y="3" width="6" height="2"/>
    <rect x="3" y="5" width="3" height="2"/>
    <rect x="10" y="5" width="3" height="2"/>
    <rect x="7" y="5" width="2" height="6"/>
    <rect x="2" y="12" width="12" height="3"/>
  `,
  'cat-otros': `
    <rect x="2" y="2" width="5" height="5"/>
    <rect x="9" y="2" width="5" height="5"/>
    <rect x="2" y="9" width="5" height="5"/>
    <rect x="9" y="9" width="5" height="5"/>
  `,
};

export function getCategoryIconName(categoryId: string): PixelIconName {
  const candidate = categoryId as PixelIconName;
  return candidate in ICON_RECTS ? candidate : 'folder';
}

export function renderPixelIcon(name: PixelIconName, size: 16 | 20 | 24 = 16): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true" style="display:block;flex-shrink:0">${ICON_RECTS[name]}</svg>`;
}
