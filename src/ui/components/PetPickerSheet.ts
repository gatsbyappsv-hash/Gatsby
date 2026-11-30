import { appBackStack } from '../../domain/backStack';
import { DEFAULT_PET_ID, PETS_CATALOG, resolvePetId, type PetId } from '../../domain/pets';
import { tr } from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import { escapeHtml } from '../dom';
import { renderMichito } from './Michito';

const PET_HINT_STORAGE_KEY = 'budgie_pet_hint_seen';

let currentActivePetId: PetId = DEFAULT_PET_ID;
let activeSheetOverlay: HTMLElement | null = null;
let hintScheduledThisSession = false;

export function getActivePetId(): PetId {
  return currentActivePetId;
}

export function setActivePetId(raw?: string | null): void {
  currentActivePetId = resolvePetId(raw);
}

export function hasSeenPetHint(): boolean {
  try {
    return window.localStorage.getItem(PET_HINT_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markPetHintSeen(): void {
  try {
    window.localStorage.setItem(PET_HINT_STORAGE_KEY, '1');
  } catch {
    // Sin localStorage disponible
  }
}

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Muestra la pista mínima "Toca para cambiar" una sola vez sobre la mascota.
 * Desaparece sola y no vuelve a salir.
 */
export function maybeShowFirstTimePetHint(root: HTMLElement): void {
  if (hintScheduledThisSession || hasSeenPetHint()) return;
  const trigger = root.querySelector<HTMLElement>('[data-action="change-pet"]');
  if (!trigger) return;

  hintScheduledThisSession = true;
  markPetHintSeen();

  const existing = root.querySelector('.ra-pet-hint');
  if (existing) existing.remove();

  const hint = document.createElement('div');
  hint.className = 'ra-pet-hint';
  hint.setAttribute('role', 'note');
  hint.textContent = tr('pet.hintTap');
  trigger.appendChild(hint);

  window.setTimeout(() => {
    if (!hint.isConnected) return;
    if (prefersReducedMotion()) {
      hint.remove();
      return;
    }
    hint.classList.add('is-hiding');
    window.setTimeout(() => hint.remove(), 220);
  }, 3800);
}

export function closePetPickerSheet(): void {
  appBackStack.remove('pet-picker-sheet');
  if (!activeSheetOverlay) return;
  activeSheetOverlay.remove();
  activeSheetOverlay = null;
}

export interface OpenPetPickerOptions {
  currentPetId: PetId;
  onSelect: (petId: PetId) => void | Promise<void>;
}

/**
 * Abre un panel pequeño desde abajo con las mascotas en una fila en pixel art.
 * El gato original siempre aparece primero. Al tocar uno se aplica al instante y se cierra.
 */
export function openPetPickerSheet(options: OpenPetPickerOptions): void {
  closePetPickerSheet();
  markPetHintSeen();

  // Quita cualquier pista visible al tocar
  document.querySelectorAll('.ra-pet-hint').forEach((el) => el.remove());

  const currentId = resolvePetId(options.currentPetId);
  const overlay = document.createElement('div');
  overlay.className = 'ra-pet-sheet-backdrop';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', tr('pet.changeAria'));

  overlay.innerHTML = `
    <div class="ra-pet-sheet" data-pet-sheet>
      <div class="ra-pet-row" role="radiogroup" aria-label="Mascotas">
        ${PETS_CATALOG.map((pet) => {
          const isSelected = pet.id === currentId;
          return `
            <button
              type="button"
              role="radio"
              aria-checked="${isSelected ? 'true' : 'false'}"
              aria-label="${escapeHtml(pet.nombre)}"
              class="ra-pet-option${isSelected ? ' is-selected' : ''}"
              data-pick-pet="${escapeHtml(pet.id)}"
            >
              ${renderMichito({ mood: 'contento', petId: pet.id, width: 48, height: 30 })}
            </button>
          `;
        }).join('')}
      </div>
    </div>
  `;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      cleanup();
    }
  };

  const cleanup = (): void => {
    document.removeEventListener('keydown', onKeyDown);
    appBackStack.remove('pet-picker-sheet');
    if (activeSheetOverlay === overlay) {
      activeSheetOverlay = null;
    }
    overlay.remove();
  };

  appBackStack.push({
    id: 'pet-picker-sheet',
    kind: 'sheet',
    onBack: () => cleanup(),
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      soundService.playClick();
      cleanup();
    }
  });

  overlay.querySelectorAll<HTMLButtonElement>('[data-pick-pet]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosen = resolvePetId(btn.dataset.pickPet);
      soundService.playClick();
      cleanup();
      void options.onSelect(chosen);
    });
  });

  document.addEventListener('keydown', onKeyDown);
  document.body.appendChild(overlay);
  activeSheetOverlay = overlay;
}
