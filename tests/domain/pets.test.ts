import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PET_ID,
  ORIGINAL_MICHITO_PALETTE,
  PETS_BY_ID,
  PETS_CATALOG,
  resolvePetId,
  type PetId,
} from '../../src/domain/pets';
import { createDefaultSettings } from '../../src/repositories/seedData';
import { setLocale } from '../../src/i18n/i18n';
import { renderGloboMichito } from '../../src/ui/components/GloboMichito';
import { renderMichito, type MichitoMood } from '../../src/ui/components/Michito';

const EXPECTED_OUTLINE_DORMIDO =
  'M2 0h2v1h-2zM12 0h2v1h-2zM1 1h1v1h-1zM4 1h1v1h-1zM11 1h1v1h-1zM14 1h1v1h-1zM1 2h1v1h-1zM5 2h7v1h-7zM15 2h1v5h-1zM0 3h1v4h-1zM3 5h1v1h-1zM12 5h1v1h-1zM1 7h1v1h-1zM14 7h1v1h-1zM2 8h1v1h-1zM13 8h1v1h-1zM3 9h10v1h-10z';
const EXPECTED_OUTLINE_DESPIERTO =
  'M2 0h2v1h-2zM12 0h2v1h-2zM1 1h1v1h-1zM4 1h1v1h-1zM11 1h1v1h-1zM14 1h1v1h-1zM1 2h1v1h-1zM5 2h7v1h-7zM15 2h1v5h-1zM0 3h1v4h-1zM1 7h1v1h-1zM14 7h1v1h-1zM2 8h1v1h-1zM13 8h1v1h-1zM3 9h10v1h-10z';
const EXPECTED_FUR_DORMIDO =
  'M2 1h2v1h-2zM12 1h2v1h-2zM2 2h3v1h-3zM12 2h3v1h-3zM1 3h2v1h-2zM4 3h3v1h-3zM9 3h3v1h-3zM13 3h2v1h-2zM1 4h5v1h-5zM10 4h5v1h-5zM1 5h2v1h-2zM13 5h2v1h-2z';
const EXPECTED_FUR_DESPIERTO = `${EXPECTED_FUR_DORMIDO}M3 5h1v1h-1zM12 5h1v1h-1z`;
const EXPECTED_STRIPES = 'M3 3h1v1h-1zM12 3h1v1h-1z';
const EXPECTED_CREAM =
  'M7 3h2v1h-2zM6 4h4v1h-4zM4 5h8v1h-8zM1 6h6v1h-6zM9 6h6v1h-6zM2 7h12v1h-12zM3 8h10v1h-10z';
const EXPECTED_NOSE = 'M7 6h2v1h-2z';
const EXPECTED_OPEN_EYES = 'M4 5h1v2h-1zM11 5h1v2h-1z';
const EXPECTED_SMILE = 'M6 7h1v1h-1zM9 7h1v1h-1zM7 8h2v1h-2z';
const EXPECTED_CHEEKS = 'M3 7h1v1h-1zM12 7h1v1h-1z';
const EXPECTED_FROWN = 'M7 7h2v1h-2zM6 8h1v1h-1zM9 8h1v1h-1z';

describe('Mascota original (intocable) y variantes de gatos', () => {
  it('mantiene el gato original como predeterminado, primero en la lista e inmutable', () => {
    expect(DEFAULT_PET_ID).toBe('michito');
    expect(createDefaultSettings().petId).toBe('michito');
    expect(PETS_CATALOG[0].id).toBe('michito');
    expect(PETS_CATALOG[0].nombre).toBe('Michito');
    expect(PETS_CATALOG[0].isOriginal).toBe(true);

    // No se puede eliminar ni alterar la lista
    expect(Object.isFrozen(PETS_CATALOG)).toBe(true);
    expect(Object.isFrozen(PETS_CATALOG[0])).toBe(true);
    expect(() => {
      (PETS_CATALOG as unknown as unknown[]).shift();
    }).toThrow();

    // Migración segura: ausente, nulo o desconocido conserva el gato original
    expect(resolvePetId(undefined)).toBe('michito');
    expect(resolvePetId(null)).toBe('michito');
    expect(resolvePetId('')).toBe('michito');
    expect(resolvePetId('otro_inexistente')).toBe('michito');
  });

  it('mantiene el sprite y la paleta del gato original exactamente idénticos a los de antes', () => {
    expect(ORIGINAL_MICHITO_PALETTE).toEqual({
      outline: '#2B1D14',
      fur: '#9A7350',
      stripes: '#5A4230',
      cream: '#FBF5E6',
      nose: '#E88A96',
      cheeks: '#F2B5BC',
    });

    const dormido = renderMichito({ mood: 'dormido' });
    expect(dormido).toContain('viewBox="0 0 16 10"');
    expect(dormido).toContain('aria-label="Michito (dormido)"');
    expect(dormido).toContain(`<path fill="#2B1D14" d="${EXPECTED_OUTLINE_DORMIDO}"/>`);
    expect(dormido).toContain(`<path fill="#9A7350" d="${EXPECTED_FUR_DORMIDO}"/>`);
    expect(dormido).toContain(`<path fill="#5A4230" d="${EXPECTED_STRIPES}"/>`);
    expect(dormido).toContain(`<path fill="#FBF5E6" d="${EXPECTED_CREAM}"/>`);
    expect(dormido).toContain(`<path fill="#E88A96" d="${EXPECTED_NOSE}"/>`);

    const contento = renderMichito({ mood: 'contento', petId: 'michito' });
    expect(contento).toContain(`<path fill="#2B1D14" d="${EXPECTED_OUTLINE_DESPIERTO}"/>`);
    expect(contento).toContain(`<path fill="#9A7350" d="${EXPECTED_FUR_DESPIERTO}"/>`);
    expect(contento).toContain(
      `<path fill="#2B1D14" d="${EXPECTED_OPEN_EYES}${EXPECTED_SMILE}"/>`,
    );
    expect(contento).toContain(`<path fill="#F2B5BC" d="${EXPECTED_CHEEKS}"/>`);

    const preocupado = renderMichito({ mood: 'preocupado', petId: 'michito' });
    expect(preocupado).toContain(
      `<path fill="#2B1D14" d="${EXPECTED_OPEN_EYES}${EXPECTED_FROWN}"/>`,
    );
  });

  it('incluye las 5 variantes nuevas sumadas al gato original y renderiza todas sus expresiones', () => {
    const ids = PETS_CATALOG.map((p) => p.id);
    expect(ids).toEqual(['michito', 'negro', 'blanco', 'gris', 'naranja', 'atigrado']);

    const newIds: PetId[] = ['negro', 'blanco', 'gris', 'naranja', 'atigrado'];
    const moods: MichitoMood[] = ['dormido', 'contento', 'preocupado'];

    for (const id of newIds) {
      const def = PETS_BY_ID[id];
      for (const mood of moods) {
        const svg = renderMichito({ mood, petId: id });
        expect(svg).toContain('viewBox="0 0 16 10"');
        expect(svg).toContain(`data-pet-id="${id}"`);
        expect(svg).toContain(`fill="${def.paleta.contorno}"`);
        expect(svg).toContain(`fill="${def.paleta.cuerpo}"`);
        expect(svg).toContain(`fill="${def.paleta.orejas}"`);
        expect(svg).toContain(`fill="${def.paleta.nariz}"`);
        if (mood === 'contento') {
          expect(svg).toContain(`fill="${def.paleta.mejillas}"`);
        }
      }
    }

    // Naranja conserva hocico crema y Atigrado aplica su capa extra de rayas oscuras
    expect(renderMichito({ mood: 'contento', petId: 'naranja' })).toContain('fill="#FBE8C8"');
    expect(renderMichito({ mood: 'contento', petId: 'atigrado' })).toContain('fill="#6B5844"');
  });

  it('renderiza la mascota como botón táctil con aria-label "Cambiar mascota"', () => {
    setLocale('es');
    const html = renderGloboMichito({ text: 'Hola', mood: 'contento', petId: 'gris' });
    expect(html).toContain('aria-label="Cambiar mascota"');
    expect(html).toContain('data-action="change-pet"');
    expect(html).toContain('data-pet-id="gris"');

    setLocale('en');
    const htmlEn = renderGloboMichito({ text: 'Hello', mood: 'contento', petId: 'gris' });
    expect(htmlEn).toContain('aria-label="Change pet"');
    setLocale('es');

    const nonInteractive = renderGloboMichito({
      text: 'PIN',
      mood: 'dormido',
      petId: 'blanco',
      interactive: false,
    });
    expect(nonInteractive).not.toContain('data-action="change-pet"');
    expect(nonInteractive).toContain('data-pet-id="blanco"');
  });
});
