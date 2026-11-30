import type { PetId } from '../../domain/pets';
import { tr } from '../../i18n/i18n';
import { escapeHtml } from '../dom';
import { renderMichito, type MichitoMood } from './Michito';
import { renderPanelHundido } from './PanelHundido';
import { getActivePetId } from './PetPickerSheet';

export interface GloboMichitoProps {
  text: string;
  mood?: MichitoMood;
  petId?: PetId | string | null;
  /** Solo true cuando el presupuesto quincenal ha sido excedido (rojo #E81123). */
  alert?: boolean;
  /** Permite tocar la mascota para abrir el selector (true por defecto). */
  interactive?: boolean;
}

export function renderGloboMichito(props: GloboMichitoProps): string {
  const { text, mood = 'dormido', petId, alert = false, interactive = true } = props;
  const resolvedPetId = petId ?? getActivePetId();
  const catSvg = renderMichito({ mood, petId: resolvedPetId, width: 48, height: 30 });

  const mascotBoxHtml = interactive
    ? `
      <button
        type="button"
        class="ra-sunken ra-sunken-white ra-michito-box ra-michito-trigger"
        data-action="change-pet"
        aria-label="${escapeHtml(tr('pet.changeAria'))}"
      >
        ${catSvg}
      </button>
    `
    : renderPanelHundido({
        white: true,
        className: 'ra-michito-box',
        content: catSvg,
      });

  return `
    <div class="ra-michito-row">
      ${mascotBoxHtml}
      <div class="ra-michito-bubble${alert ? ' is-alert' : ''}" role="status">
        ${escapeHtml(text)}
      </div>
    </div>
  `;
}
