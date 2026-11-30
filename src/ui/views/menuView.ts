import { tr } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { soundService } from '../../services/soundService';
import { escapeHtml } from '../dom';
import { renderPixelIcon, type PixelIconName } from '../icons';
import type { AppController, WindowId } from '../types';

const MODULE_ITEMS: Array<{
  id: WindowId;
  titleKey: MessageKey;
  icon: PixelIconName;
}> = [
  { id: 'presupuesto', titleKey: 'screen.presupuesto', icon: 'presupuesto' },
  { id: 'bancos', titleKey: 'screen.bancos', icon: 'bancos' },
  { id: 'dashboard', titleKey: 'screen.dashboard', icon: 'dashboard' },
  { id: 'metas', titleKey: 'screen.metas', icon: 'metas' },
  { id: 'reportes', titleKey: 'screen.reportes', icon: 'reportes' },
  { id: 'revisar', titleKey: 'screen.revisar', icon: 'revisar' },
  { id: 'comentarios', titleKey: 'screen.comentarios', icon: 'comentarios' },
  { id: 'config', titleKey: 'screen.config', icon: 'config' },
];

export function renderMenuView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const pendingCount = snap.transactions.filter(
    (tx) => tx.status === 'por_revisar' || !tx.categoryId || !tx.accountId,
  ).length;

  const items = [...MODULE_ITEMS];
  if (import.meta.env.DEV || import.meta.env.MODE === 'debug') {
    items.push({
      id: 'descubrir_remitentes',
      titleKey: 'screen.descubrir_remitentes',
      icon: 'buscar',
    });
  }

  container.innerHTML = `
    <div class="ra-hairline-list">
      ${items
        .map(
          (item) => `
        <button type="button" class="ra-list-row" data-open="${item.id}">
          <div class="ra-row" style="min-width:0;flex:1">
            ${renderPixelIcon(item.icon, 20)}
            <span style="font-weight:600">${escapeHtml(tr(item.titleKey))}</span>
          </div>
          ${
            item.id === 'revisar' && pendingCount > 0
              ? `<span class="ra-tag">${pendingCount}</span>`
              : '<span class="ra-muted">›</span>'
          }
        </button>
      `,
        )
        .join('')}
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      app.openWindow(btn.dataset.open as WindowId);
    });
  });
}
