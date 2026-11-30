/**
 * Catálogo de mascotas (arte pixel-art original creado para esta app).
 *
 * REGLA PRINCIPAL: el gato original ('michito') nunca se elimina, renombra ni modifica.
 * Las demás variantes reutilizan el mismo sprite 16x10 mediante una tabla de paletas.
 */

export type PetId = 'michito' | 'negro' | 'blanco' | 'gris' | 'naranja' | 'atigrado';

export interface PetPalette {
  readonly cuerpo: string;
  readonly hocico?: string;
  readonly orejas: string;
  readonly mejillas: string;
  readonly contorno: string;
  readonly ojos: string;
  readonly ojosDormido?: string;
  readonly boca: string;
  readonly nariz: string;
}

export interface PetExtraLayer {
  readonly fill: string;
  readonly d: string;
}

export interface PetDefinition {
  readonly id: PetId;
  readonly nombre: string;
  readonly isOriginal?: boolean;
  readonly paleta: Readonly<PetPalette>;
  readonly capaOpcional?: readonly Readonly<PetExtraLayer>[];
}

export const DEFAULT_PET_ID: PetId = 'michito';

/**
 * Paleta exacta del gato original (protegida por pruebas automáticas).
 */
export const ORIGINAL_MICHITO_PALETTE = Object.freeze({
  outline: '#2B1D14',
  fur: '#9A7350',
  stripes: '#5A4230',
  cream: '#FBF5E6',
  nose: '#E88A96',
  cheeks: '#F2B5BC',
} as const);

/**
 * Rayas dibujadas a mano (capa extra de píxeles en viewBox 0 0 16 10) para el gato atigrado:
 * 3 rayas en la frente y 2 rayas por mejilla, sin interferir con ojos, nariz ni boca.
 */
const TABBY_STRIPES_LAYER: readonly PetExtraLayer[] = Object.freeze([
  Object.freeze({
    fill: '#6B5844',
    d: 'M5 3h1v1h-1zM7 3h2v2h-2zM10 3h1v1h-1zM1 4h2v1h-2zM13 4h2v1h-2zM1 6h2v1h-2zM13 6h2v1h-2z',
  }),
]);

/**
 * Mapa simple { id, nombre, paleta, capaOpcional } de mascotas disponibles.
 * El gato original siempre va PRIMERO y no puede quitarse.
 */
export const PETS_CATALOG: readonly PetDefinition[] = Object.freeze([
  Object.freeze({
    id: 'michito',
    nombre: 'Michito',
    isOriginal: true,
    paleta: Object.freeze({
      cuerpo: ORIGINAL_MICHITO_PALETTE.fur,
      hocico: ORIGINAL_MICHITO_PALETTE.cream,
      orejas: ORIGINAL_MICHITO_PALETTE.fur,
      mejillas: ORIGINAL_MICHITO_PALETTE.cheeks,
      contorno: ORIGINAL_MICHITO_PALETTE.outline,
      ojos: ORIGINAL_MICHITO_PALETTE.outline,
      ojosDormido: ORIGINAL_MICHITO_PALETTE.outline,
      boca: ORIGINAL_MICHITO_PALETTE.outline,
      nariz: ORIGINAL_MICHITO_PALETTE.nose,
    }),
  }),
  Object.freeze({
    id: 'negro',
    nombre: 'Negro',
    paleta: Object.freeze({
      cuerpo: '#2B2B30',
      orejas: '#F4A3A8',
      mejillas: '#F08B95',
      contorno: '#15151A',
      ojos: '#F5DC7A',
      ojosDormido: '#C8B98E',
      boca: '#D8D4CC',
      nariz: '#F4A3A8',
    }),
  }),
  Object.freeze({
    id: 'blanco',
    nombre: 'Blanco',
    paleta: Object.freeze({
      cuerpo: '#FAFAFA',
      orejas: '#F4A3A8',
      mejillas: '#F4A3A8',
      contorno: '#2A2A30',
      ojos: '#2A2A30',
      ojosDormido: '#2A2A30',
      boca: '#2A2A30',
      nariz: '#F08B95',
    }),
  }),
  Object.freeze({
    id: 'gris',
    nombre: 'Gris',
    paleta: Object.freeze({
      cuerpo: '#8C8E94',
      orejas: '#F4A3A8',
      mejillas: '#F08B95',
      contorno: '#3A3A40',
      ojos: '#23242A',
      ojosDormido: '#23242A',
      boca: '#23242A',
      nariz: '#E88A96',
    }),
  }),
  Object.freeze({
    id: 'naranja',
    nombre: 'Naranja',
    paleta: Object.freeze({
      cuerpo: '#F2A65A',
      hocico: '#FBE8C8',
      orejas: '#F4A3A8',
      mejillas: '#F4A3A8',
      contorno: '#8A4B1F',
      ojos: '#3E210C',
      ojosDormido: '#5C2F10',
      boca: '#5C2F10',
      nariz: '#E27C85',
    }),
  }),
  Object.freeze({
    id: 'atigrado',
    nombre: 'Atigrado',
    paleta: Object.freeze({
      cuerpo: '#B39A7C',
      orejas: '#E6A4A6',
      mejillas: '#E3949B',
      contorno: '#3F3226',
      ojos: '#261E18',
      ojosDormido: '#261E18',
      boca: '#261E18',
      nariz: '#C9777A',
    }),
    capaOpcional: TABBY_STRIPES_LAYER,
  }),
]);

export const PETS_BY_ID: Readonly<Record<PetId, PetDefinition>> = Object.freeze(
  PETS_CATALOG.reduce(
    (acc, pet) => {
      acc[pet.id] = pet;
      return acc;
    },
    {} as Record<PetId, PetDefinition>,
  ),
);

export function resolvePetId(raw?: string | null): PetId {
  if (raw && Object.prototype.hasOwnProperty.call(PETS_BY_ID, raw)) {
    return raw as PetId;
  }
  return DEFAULT_PET_ID;
}

export function getPetDefinition(raw?: string | null): PetDefinition {
  return PETS_BY_ID[resolvePetId(raw)];
}
