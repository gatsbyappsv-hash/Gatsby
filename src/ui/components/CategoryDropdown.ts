/**
 * Selector desplegable pixel art de categorías (reemplaza la cuadrícula cortada y <select> nativos).
 * - Muestra icono pixel + etiqueta corta en el campo cerrado.
 * - Al abrir, lista de una columna con filas >= 48 px, icono + etiqueta + detalle secundario opcional,
 *   scroll interno y sin desbordamiento horizontal.
 * - Accesible: role="listbox", navegación por teclado, cierra con Escape, clic fuera y gesto Atrás.
 */

import { appBackStack } from '../../domain/backStack';
import type { Category } from '../../domain/types';
import { getCategoryDisplayName, tr } from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import { escapeHtml } from '../dom';
import { getCategoryIconName, renderPixelIcon, type PixelIconName } from '../icons';

export interface CategoryDropdownOption {
  value: string;
  primary: string;
  secondary: string | null;
  icon: PixelIconName;
}

export interface CategoryDropdownProps {
  id: string;
  categories: readonly Category[];
  selectedValue: string;
  placeholder?: string;
  /** Opciones adicionales al inicio (ej. "Todas", "Sin categoría"). */
  extraOptions?: readonly CategoryDropdownOption[];
  ariaLabel?: string;
}

/**
 * Divide nombres largos con paréntesis (ej. "Servicios (agua, luz, internet, teléfono)")
 * en etiqueta corta ("Servicios") y texto secundario ("agua, luz, internet, teléfono").
 */
export function splitCategoryLabel(fullName: string): { primary: string; secondary: string | null } {
  const trimmed = fullName.trim();
  const match = /^([^(]+?)\s*\(([^)]+)\)\s*$/.exec(trimmed);
  if (match && match[1].trim() && match[2].trim()) {
    return {
      primary: match[1].trim(),
      secondary: match[2].trim(),
    };
  }
  return { primary: trimmed, secondary: null };
}

export function buildCategoryDropdownOptions(
  categories: readonly Category[],
  extraOptions: readonly CategoryDropdownOption[] = [],
): CategoryDropdownOption[] {
  const catOptions: CategoryDropdownOption[] = categories.map((cat) => {
    const full = getCategoryDisplayName(cat);
    const { primary, secondary } = splitCategoryLabel(full);
    return {
      value: cat.id,
      primary,
      secondary,
      icon: getCategoryIconName(cat.id),
    };
  });
  return [...extraOptions, ...catOptions];
}

export function renderCategoryDropdown(props: CategoryDropdownProps): string {
  const options = buildCategoryDropdownOptions(props.categories, props.extraOptions);
  const selected = options.find((opt) => opt.value === props.selectedValue) ?? null;
  const triggerPrimary = selected ? selected.primary : props.placeholder ?? tr('txForm.chooseCategory');
  const triggerSecondary = selected?.secondary ?? null;
  const triggerIcon: PixelIconName = selected ? selected.icon : 'folder';
  const listboxId = `${props.id}-listbox`;
  const ariaLabel = props.ariaLabel ?? tr('txForm.categoryLabel');

  return `
    <div class="ra-cat-dropdown" data-cat-dropdown="${escapeHtml(props.id)}">
      <button
        type="button"
        id="${escapeHtml(props.id)}"
        class="ra-cat-dropdown-trigger${selected ? '' : ' is-placeholder'}"
        aria-haspopup="listbox"
        aria-expanded="false"
        aria-controls="${escapeHtml(listboxId)}"
        aria-label="${escapeHtml(ariaLabel)}: ${escapeHtml(triggerPrimary)}"
        data-cat-trigger
      >
        <span class="ra-cat-dropdown-trigger-main">
          <span class="ra-cat-dropdown-icon">${renderPixelIcon(triggerIcon, 20)}</span>
          <span class="ra-cat-dropdown-text">
            <span class="ra-cat-dropdown-primary">${escapeHtml(triggerPrimary)}</span>
            ${
              triggerSecondary
                ? `<span class="ra-cat-dropdown-secondary">${escapeHtml(triggerSecondary)}</span>`
                : ''
            }
          </span>
        </span>
        <span class="ra-cat-dropdown-chevron" aria-hidden="true">${renderPixelIcon('chevron-down', 16)}</span>
      </button>

      <div
        id="${escapeHtml(listboxId)}"
        class="ra-cat-dropdown-panel"
        role="listbox"
        tabindex="-1"
        aria-label="${escapeHtml(ariaLabel)}"
        data-cat-listbox
        hidden
      >
        ${options
          .map((opt, idx) => {
            const isSel = opt.value === props.selectedValue;
            return `
              <button
                type="button"
                role="option"
                id="${escapeHtml(props.id)}-opt-${idx}"
                class="ra-cat-dropdown-option${isSel ? ' is-selected' : ''}"
                aria-selected="${isSel ? 'true' : 'false'}"
                data-cat-option="${escapeHtml(opt.value)}"
                data-cat-opt-idx="${idx}"
              >
                <span class="ra-cat-dropdown-icon">${renderPixelIcon(opt.icon, 20)}</span>
                <span class="ra-cat-dropdown-text">
                  <span class="ra-cat-dropdown-primary">${escapeHtml(opt.primary)}</span>
                  ${
                    opt.secondary
                      ? `<span class="ra-cat-dropdown-secondary">${escapeHtml(opt.secondary)}</span>`
                      : ''
                  }
                </span>
              </button>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

let activeCloseDropdown: (() => void) | null = null;

export function closeAnyOpenCategoryDropdown(): void {
  if (activeCloseDropdown) {
    const fn = activeCloseDropdown;
    activeCloseDropdown = null;
    fn();
  }
}

/**
 * Conecta interactividad accesible (teclado, clic fuera, Escape, capa de retroceso)
 * para un CategoryDropdown renderizado dentro de `container`.
 */
export function wireCategoryDropdown(
  container: HTMLElement,
  id: string,
  onChange: (value: string) => void,
): void {
  const root = container.querySelector<HTMLElement>(`[data-cat-dropdown="${id}"]`);
  if (!root) return;
  const trigger = root.querySelector<HTMLButtonElement>('[data-cat-trigger]');
  const panel = root.querySelector<HTMLElement>('[data-cat-listbox]');
  const options = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-cat-option]'));
  if (!trigger || !panel || options.length === 0) return;

  let isOpen = false;
  let focusedIndex = Math.max(
    0,
    options.findIndex((o) => o.getAttribute('aria-selected') === 'true'),
  );
  let removeBackLayer: (() => void) | null = null;
  const layerId = `cat-dropdown-${id}`;

  const onOutsidePointer = (e: Event) => {
    const target = e.target as Node | null;
    if (target && root.contains(target)) return;
    close(false);
  };

  const onDocKeyDown = (e: KeyboardEvent) => {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusOption((focusedIndex + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusOption((focusedIndex - 1 + options.length) % options.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusOption(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusOption(options.length - 1);
    }
  };

  const focusOption = (idx: number) => {
    focusedIndex = Math.max(0, Math.min(options.length - 1, idx));
    const el = options[focusedIndex];
    el.focus();
    el.scrollIntoView?.({ block: 'nearest' });
  };

  const close = (restoreFocus: boolean) => {
    if (!isOpen) return;
    isOpen = false;
    panel.hidden = true;
    root.classList.remove('is-open');
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onOutsidePointer, true);
    document.removeEventListener('keydown', onDocKeyDown);
    if (removeBackLayer) {
      removeBackLayer();
      removeBackLayer = null;
    }
    if (activeCloseDropdown === closeFromOutside) {
      activeCloseDropdown = null;
    }
    if (restoreFocus) {
      trigger.focus();
    }
  };

  const closeFromOutside = () => close(false);

  const open = () => {
    if (isOpen) return;
    closeAnyOpenCategoryDropdown();
    isOpen = true;
    panel.hidden = false;
    root.classList.add('is-open');
    trigger.setAttribute('aria-expanded', 'true');
    activeCloseDropdown = closeFromOutside;
    removeBackLayer = appBackStack.push({
      id: layerId,
      kind: 'dropdown',
      onBack: () => close(true),
    });
    document.addEventListener('pointerdown', onOutsidePointer, true);
    document.addEventListener('keydown', onDocKeyDown);

    const selIdx = options.findIndex((o) => o.getAttribute('aria-selected') === 'true');
    focusOption(selIdx >= 0 ? selIdx : 0);
  };

  trigger.addEventListener('click', () => {
    soundService.playClick();
    if (isOpen) {
      close(false);
    } else {
      open();
    }
  });

  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      if (!isOpen) {
        e.preventDefault();
        soundService.playClick();
        open();
      }
    }
  });

  options.forEach((optEl, idx) => {
    optEl.addEventListener('click', () => {
      soundService.playClick();
      const val = optEl.dataset.catOption ?? '';
      close(false);
      onChange(val);
    });
    optEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        soundService.playClick();
        const val = optEl.dataset.catOption ?? '';
        close(true);
        onChange(val);
      }
    });
    optEl.addEventListener('focus', () => {
      focusedIndex = idx;
    });
  });
}
