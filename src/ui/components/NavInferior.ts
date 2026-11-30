import { tr } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { escapeHtml } from '../dom';
import { renderPixelIcon, type PixelIconName } from '../icons';

export type BottomNavTab = 'resumen' | 'movimientos' | 'cuentas' | 'menu';

const NAV_ITEMS: Array<{ id: BottomNavTab; labelKey: MessageKey; icon: PixelIconName }> = [
  { id: 'resumen', labelKey: 'nav.summary', icon: 'resumen' },
  { id: 'movimientos', labelKey: 'nav.transactions', icon: 'movimientos' },
  { id: 'cuentas', labelKey: 'nav.cards', icon: 'cuentas' },
  { id: 'menu', labelKey: 'nav.more', icon: 'menu' },
];

export interface NavInferiorProps {
  activeTab: BottomNavTab;
}

export function renderNavInferior(props: NavInferiorProps): string {
  return `
    <nav class="ra-nav" aria-label="${escapeHtml(tr('nav.mainAria'))}">
      ${NAV_ITEMS.map((item) => {
        const active = props.activeTab === item.id;
        return `
          <button
            type="button"
            class="ra-nav-item${active ? ' is-active' : ''}"
            data-nav-tab="${item.id}"
            aria-current="${active ? 'page' : 'false'}"
          >
            ${renderPixelIcon(item.icon, 20)}
            <span class="ra-nav-label">${escapeHtml(tr(item.labelKey))}</span>
          </button>
        `;
      }).join('')}
    </nav>
  `;
}
