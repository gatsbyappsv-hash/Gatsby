import { normalizeMerchant } from '../../domain/merchantRules';
import { formatCentsToUsd } from '../../domain/money';
import {
  extractTimeHmFromIso,
  getNowIsoElSalvador,
} from '../../domain/payPeriod';
import {
  formatDateForLocale,
  getTxTypeLabel,
  tr,
} from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import {
  renderBoton,
  renderCategoryDropdown,
  renderGloboMichito,
  renderTarjeta,
  wireCategoryDropdown,
} from '../components/index';
import { showAlertDialog } from '../dialogs';
import { escapeHtml, generateId } from '../dom';
import type { AppController } from '../types';

const reviewCategoryDrafts = new Map<string, string>();

export function renderReviewView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();
  const pending = snap.transactions.filter(
    (tx) => tx.status === 'por_revisar' || !tx.categoryId || !tx.accountId,
  );

  if (pending.length === 0) {
    container.innerHTML = renderGloboMichito({
      mood: 'dormido',
      text: `${tr('review.emptyTitle')}. ${tr('review.emptyMsg')}`,
    });
    return;
  }

  container.innerHTML = `
    <div class="ra-banner">
      <span><strong>${escapeHtml(tr('review.pendingCount', { count: pending.length }))}</strong></span>
    </div>

    ${pending
      .map((tx) => {
        const missingParts: string[] = [];
        if (!tx.categoryId) missingParts.push(tr('review.missingCategory'));
        if (!tx.accountId) missingParts.push(tr('review.missingAccount'));
        return renderTarjeta({
          eyebrow: `${formatDateForLocale(tx.occurredAt)} ${extractTimeHmFromIso(tx.occurredAt)}`,
          attrs: `data-review-card="${escapeHtml(tx.id)}"`,
          content: `
            <div class="ra-row-between">
              <strong class="ra-truncate">${escapeHtml(tx.merchant || tr('common.noMerchant'))}</strong>
              <strong class="ra-nowrap">${formatCentsToUsd(tx.amountCents)}</strong>
            </div>
            <div class="ra-muted">
              ${escapeHtml(getTxTypeLabel(tx.type))} · ${escapeHtml(tx.source === 'manual' ? tr('common.manual') : tr('common.email'))}
              ${missingParts.length ? ` · ${escapeHtml(missingParts.join(', '))}` : ''}
            </div>

            <div class="ra-field">
              <label class="ra-label" for="rev-cat-${escapeHtml(tx.id)}">${escapeHtml(tr('txForm.categoryLabel'))}</label>
              ${renderCategoryDropdown({
                id: `rev-cat-${tx.id}`,
                categories: snap.categories,
                selectedValue: reviewCategoryDrafts.get(tx.id) ?? tx.categoryId ?? '',
                placeholder: tr('txForm.chooseCategory'),
                extraOptions: [
                  {
                    value: '',
                    primary: tr('txForm.noCategoryOption'),
                    secondary: null,
                    icon: 'folder',
                  },
                ],
                ariaLabel: tr('txForm.categoryLabel'),
              })}
            </div>

            <div class="ra-field">
              <label class="ra-label">${escapeHtml(tr('txForm.account'))}</label>
              <select class="ra-select" data-rev-acc>
                <option value="">${escapeHtml(tr('txForm.noAccountOption'))}</option>
                ${snap.accounts
                  .map(
                    (a) =>
                      `<option value="${escapeHtml(a.id)}"${tx.accountId === a.id ? ' selected' : ''}>${escapeHtml(a.nickname?.trim() || a.name)}</option>`,
                  )
                  .join('')}
              </select>
            </div>

            ${
              tx.merchant.trim()
                ? `
              <label class="ra-checkbox-row">
                <input type="checkbox" data-rev-rule />
                <span>${escapeHtml(tr('review.rememberFor', { merchant: tx.merchant.trim() }))}</span>
              </label>
            `
                : ''
            }

            <div class="ra-row">
              <div style="flex:1">
                ${renderBoton({ label: tr('review.confirmBtn'), variant: 'primary', fullWidth: true, attrs: 'data-rev-confirm' })}
              </div>
              ${renderBoton({ label: tr('common.edit'), variant: 'secondary', attrs: 'data-rev-edit' })}
            </div>
          `,
        });
      })
      .join('')}
  `;

  container.querySelectorAll<HTMLElement>('[data-review-card]').forEach((card) => {
    const txId = card.dataset.reviewCard!;
    const tx = pending.find((item) => item.id === txId);
    if (!tx) return;

    wireCategoryDropdown(card, `rev-cat-${tx.id}`, (val) => {
      reviewCategoryDrafts.set(tx.id, val);
      renderReviewView(container, app);
    });

    card.querySelector('[data-rev-edit]')?.addEventListener('click', () => {
      soundService.playClick();
      app.openTransactionForm(tx.id);
    });

    card.querySelector('[data-rev-confirm]')?.addEventListener('click', async () => {
      const catId = (reviewCategoryDrafts.get(tx.id) ?? tx.categoryId ?? '') || null;
      const accId = card.querySelector<HTMLSelectElement>('[data-rev-acc]')?.value || null;
      const remember = card.querySelector<HTMLInputElement>('[data-rev-rule]')?.checked ?? false;

      if (!catId || !accId) {
        soundService.playAlert();
        await showAlertDialog({
          title: tr('review.missingFieldsTitle'),
          message: tr('review.missingFieldsMsg'),
          icon: 'warning',
        });
        return;
      }

      const nowIso = getNowIsoElSalvador();
      await app.store.saveTransaction({
        ...tx,
        categoryId: catId,
        accountId: accId,
        status: 'confirmado',
        updatedAt: nowIso,
      });

      if (remember && tx.merchant.trim()) {
        await app.store.saveMerchantRule({
          id: generateId('rule'),
          merchantNormalized: normalizeMerchant(tx.merchant),
          merchantDisplay: tx.merchant.trim(),
          categoryId: catId,
          accountId: accId,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      soundService.playSave();
      await app.reloadAndRender();
    });
  });
}
