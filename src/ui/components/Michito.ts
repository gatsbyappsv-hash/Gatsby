/**
 * Componente <Michito mood="dormido|contento|preocupado" />
 * Dibuja la cabecita de Michito en SVG pixel-art (viewBox 0 0 16 10) escalada a 48x30.
 *
 * REGLA PRINCIPAL: el gato original ('michito') conserva exactamente su sprite,
 * colores, expresiones y capas originales sin modificación alguna.
 * Las demás variantes reutilizan el mismo sprite mediante su paleta y capa opcional.
 */

import {
  DEFAULT_PET_ID,
  getPetDefinition,
  resolvePetId,
  type PetId,
} from '../../domain/pets';

export type MichitoMood = 'dormido' | 'contento' | 'preocupado';

export interface MichitoProps {
  mood?: MichitoMood;
  petId?: PetId | string | null;
  width?: number;
  height?: number;
}

const OUTLINE_DORMIDO =
  'M2 0h2v1h-2zM12 0h2v1h-2zM1 1h1v1h-1zM4 1h1v1h-1zM11 1h1v1h-1zM14 1h1v1h-1zM1 2h1v1h-1zM5 2h7v1h-7zM15 2h1v5h-1zM0 3h1v4h-1zM3 5h1v1h-1zM12 5h1v1h-1zM1 7h1v1h-1zM14 7h1v1h-1zM2 8h1v1h-1zM13 8h1v1h-1zM3 9h10v1h-10z';

const OUTLINE_DESPIERTO =
  'M2 0h2v1h-2zM12 0h2v1h-2zM1 1h1v1h-1zM4 1h1v1h-1zM11 1h1v1h-1zM14 1h1v1h-1zM1 2h1v1h-1zM5 2h7v1h-7zM15 2h1v5h-1zM0 3h1v4h-1zM1 7h1v1h-1zM14 7h1v1h-1zM2 8h1v1h-1zM13 8h1v1h-1zM3 9h10v1h-10z';

const FUR_DORMIDO =
  'M2 1h2v1h-2zM12 1h2v1h-2zM2 2h3v1h-3zM12 2h3v1h-3zM1 3h2v1h-2zM4 3h3v1h-3zM9 3h3v1h-3zM13 3h2v1h-2zM1 4h5v1h-5zM10 4h5v1h-5zM1 5h2v1h-2zM13 5h2v1h-2z';

const FUR_DESPIERTO = `${FUR_DORMIDO}M3 5h1v1h-1zM12 5h1v1h-1z`;

const STRIPES_PATH = 'M3 3h1v1h-1zM12 3h1v1h-1z';
const CREAM_PATH =
  'M7 3h2v1h-2zM6 4h4v1h-4zM4 5h8v1h-8zM1 6h6v1h-6zM9 6h6v1h-6zM2 7h12v1h-12zM3 8h10v1h-10z';
const NOSE_PATH = 'M7 6h2v1h-2z';

const INNER_EARS_PATH = 'M2 1h2v1h-2zM12 1h2v1h-2z';
const SLEEPING_EYES_PATH = 'M3 5h1v1h-1zM12 5h1v1h-1z';
const OPEN_EYES_PATH = 'M4 5h1v2h-1zM11 5h1v2h-1z';
const SMILE_PATH = 'M6 7h1v1h-1zM9 7h1v1h-1zM7 8h2v1h-2z';
const CHEEKS_PATH = 'M3 7h1v1h-1zM12 7h1v1h-1z';
const FROWN_PATH = 'M7 7h2v1h-2zM6 8h1v1h-1zM9 8h1v1h-1z';

function renderOriginalMichito(mood: MichitoMood, width: number, height: number): string {
  const isAwake = mood === 'contento' || mood === 'preocupado';
  const outlinePath = isAwake ? OUTLINE_DESPIERTO : OUTLINE_DORMIDO;
  const furPath = isAwake ? FUR_DESPIERTO : FUR_DORMIDO;

  let expressionLayers = '';
  if (mood === 'contento') {
    expressionLayers = `
      <path fill="#2B1D14" d="${OPEN_EYES_PATH}${SMILE_PATH}"/>
      <path fill="#F2B5BC" d="${CHEEKS_PATH}"/>
    `.trim();
  } else if (mood === 'preocupado') {
    expressionLayers = `
      <path fill="#2B1D14" d="${OPEN_EYES_PATH}${FROWN_PATH}"/>
    `.trim();
  }

  return `
    <svg
      width="${width}"
      height="${height}"
      viewBox="0 0 16 10"
      shape-rendering="crispEdges"
      role="img"
      aria-label="Michito (${mood})"
      data-michito-mood="${mood}"
      style="display:block;flex-shrink:0"
    >
      <path fill="#2B1D14" d="${outlinePath}"/>
      <path fill="#9A7350" d="${furPath}"/>
      <path fill="#5A4230" d="${STRIPES_PATH}"/>
      <path fill="#FBF5E6" d="${CREAM_PATH}"/>
      <path fill="#E88A96" d="${NOSE_PATH}"/>
      ${expressionLayers}
    </svg>
  `.trim();
}

export function renderMichito(props: MichitoProps = {}): string {
  const { mood = 'dormido', petId = DEFAULT_PET_ID, width = 48, height = 30 } = props;
  const resolvedId = resolvePetId(petId);

  // El gato original se renderiza de manera exacta e inalterada
  if (resolvedId === DEFAULT_PET_ID) {
    return renderOriginalMichito(mood, width, height);
  }

  const pet = getPetDefinition(resolvedId);
  const { paleta, capaOpcional } = pet;
  const fullBodyPath = `${FUR_DESPIERTO}${STRIPES_PATH}`;
  const muzzleColor = paleta.hocico ?? paleta.cuerpo;

  const extraLayers = (capaOpcional ?? [])
    .map((layer) => `<path fill="${layer.fill}" d="${layer.d}"/>`)
    .join('\n      ');

  let expressionLayers = '';
  if (mood === 'dormido') {
    const sleepColor = paleta.ojosDormido ?? paleta.ojos;
    expressionLayers = `<path fill="${sleepColor}" d="${SLEEPING_EYES_PATH}"/>`;
  } else if (mood === 'contento') {
    expressionLayers = `
      <path fill="${paleta.ojos}" d="${OPEN_EYES_PATH}"/>
      <path fill="${paleta.boca}" d="${SMILE_PATH}"/>
      <path fill="${paleta.mejillas}" d="${CHEEKS_PATH}"/>
    `.trim();
  } else if (mood === 'preocupado') {
    expressionLayers = `
      <path fill="${paleta.ojos}" d="${OPEN_EYES_PATH}"/>
      <path fill="${paleta.boca}" d="${FROWN_PATH}"/>
    `.trim();
  }

  return `
    <svg
      width="${width}"
      height="${height}"
      viewBox="0 0 16 10"
      shape-rendering="crispEdges"
      role="img"
      aria-label="${pet.nombre} (${mood})"
      data-michito-mood="${mood}"
      data-pet-id="${pet.id}"
      style="display:block;flex-shrink:0"
    >
      <path fill="${paleta.contorno}" d="${OUTLINE_DESPIERTO}"/>
      <path fill="${paleta.cuerpo}" d="${fullBodyPath}"/>
      <path fill="${muzzleColor}" d="${CREAM_PATH}"/>
      <path fill="${paleta.orejas}" d="${INNER_EARS_PATH}"/>
      ${extraLayers}
      <path fill="${paleta.nariz}" d="${NOSE_PATH}"/>
      ${expressionLayers}
    </svg>
  `.trim();
}
