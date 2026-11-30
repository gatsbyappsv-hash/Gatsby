import {
  redactSensitiveNotice,
  validateFeedbackMessage,
} from '../../domain/feedbackRedaction';
import type { FeedbackType } from '../../domain/types';
import { tr } from '../../i18n/i18n';
import type { MessageKey } from '../../i18n/messages';
import { submitUserFeedback } from '../../services/feedbackService';
import { soundService } from '../../services/soundService';
import {
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderTarjeta,
} from '../components/index';
import { escapeHtml } from '../dom';
import type { AppController } from '../types';

const TYPE_OPTIONS: Array<{ id: FeedbackType; labelKey: MessageKey }> = [
  { id: 'error', labelKey: 'feedback.typeError' },
  { id: 'idea', labelKey: 'feedback.typeIdea' },
  { id: 'falta_banco', labelKey: 'feedback.typeBank' },
  { id: 'otro', labelKey: 'feedback.typeOther' },
];

let selectedType: FeedbackType = 'idea';
let messageDraft = '';
let ratingDraft: number | null = null;
let rawNoticeDraft = '';
let noticeConfirmed = false;
let errorMsg = '';
let isSubmitting = false;
let submittedMode: 'sent' | 'queued' | 'shared' | 'copied' | null = null;

export function resetFeedbackForm(): void {
  selectedType = 'idea';
  messageDraft = '';
  ratingDraft = null;
  rawNoticeDraft = '';
  noticeConfirmed = false;
  errorMsg = '';
  isSubmitting = false;
  submittedMode = null;
}

export function renderFeedbackView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();

  if (submittedMode !== null) {
    const detail =
      submittedMode === 'queued' ? tr('feedback.queuedMsg') : tr('feedback.sentMsg');

    container.innerHTML = `
      ${renderGloboMichito({
        mood: 'contento',
        text: tr('feedback.sentMsg'),
      })}
      ${renderTarjeta({
        title: tr('feedback.sentTitle'),
        content: `
          <div class="ra-muted">${escapeHtml(detail)}</div>
          ${renderBoton({
            label: tr('common.back'),
            variant: 'primary',
            fullWidth: true,
            attrs: 'data-action="feedback-home"',
          })}
        `,
      })}
    `;

    container.querySelector('[data-action="feedback-home"]')?.addEventListener('click', () => {
      soundService.playClick();
      resetFeedbackForm();
      app.openWindow('resumen');
    });
    return;
  }

  const showNoticeField = selectedType === 'falta_banco' || selectedType === 'error';
  const hasNoticeText = showNoticeField && rawNoticeDraft.trim().length > 0;
  const redactedPreview = hasNoticeText ? redactSensitiveNotice(rawNoticeDraft.trim()) : '';

  container.innerHTML = `
    ${
      snap.pendingFeedbackCount > 0
        ? `<div class="ra-banner"><span>${escapeHtml(tr('feedback.queuedMsg'))} (${snap.pendingFeedbackCount})</span></div>`
        : ''
    }

    ${renderTarjeta({
      eyebrow: tr('feedback.typeLabel'),
      content: `
        <div class="ra-grid-2">
          ${TYPE_OPTIONS.map(
            (opt) => `
            <button
              type="button"
              class="ra-tab${selectedType === opt.id ? ' is-active' : ''}"
              data-fb-type="${opt.id}"
            >${escapeHtml(tr(opt.labelKey))}</button>
          `,
          ).join('')}
        </div>

        <div class="ra-field">
          <label class="ra-label" for="fb-message">${escapeHtml(tr('feedback.messageLabel'))}</label>
          <textarea
            id="fb-message"
            class="ra-textarea"
            rows="4"
            data-fb="message"
          >${escapeHtml(messageDraft)}</textarea>
        </div>

        <details class="ra-disclosure"${ratingDraft !== null || hasNoticeText ? ' open' : ''}>
          <summary>${escapeHtml(tr('common.moreOptions'))}</summary>
          <div class="ra-disclosure-body">
            <div class="ra-field">
              <span class="ra-label">${escapeHtml(tr('feedback.ratingLabel'))}</span>
              <div class="ra-row" style="justify-content:space-between">
                ${[1, 2, 3, 4, 5]
                  .map(
                    (n) => `
                  <button
                    type="button"
                    class="ra-tab${ratingDraft === n ? ' is-active' : ''}"
                    style="flex:1"
                    data-fb-rating="${n}"
                    aria-label="${n}/5"
                  >${n}</button>
                `,
                  )
                  .join('')}
              </div>
            </div>

            ${
              showNoticeField
                ? `
              <div class="ra-field">
                <label class="ra-label" for="fb-notice">${escapeHtml(tr('common.email'))}</label>
                <textarea
                  id="fb-notice"
                  class="ra-textarea"
                  rows="4"
                  data-fb="notice"
                >${escapeHtml(rawNoticeDraft)}</textarea>
              </div>

              ${
                hasNoticeText
                  ? `
                <div class="ra-field">
                  ${renderPanelHundido({
                    white: true,
                    content: `<div style="white-space:pre-wrap;word-break:break-word;font-size:13px">${escapeHtml(redactedPreview)}</div>`,
                  })}
                  <label class="ra-checkbox-row">
                    <input type="checkbox" data-fb="confirm-notice" ${noticeConfirmed ? 'checked' : ''} />
                    <span>${escapeHtml(tr('common.yes'))}</span>
                  </label>
                </div>
              `
                  : ''
              }
            `
                : ''
            }
          </div>
        </details>

        ${errorMsg ? `<div class="ra-banner"><span>${escapeHtml(errorMsg)}</span></div>` : ''}

        ${renderBoton({
          label: isSubmitting ? tr('common.loading') : tr('feedback.sendBtn'),
          variant: 'primary',
          fullWidth: true,
          disabled: isSubmitting,
          attrs: 'data-action="submit-feedback"',
        })}
      `,
    })}
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-fb-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      selectedType = btn.dataset.fbType as FeedbackType;
      errorMsg = '';
      renderFeedbackView(container, app);
    });
  });

  container.querySelector<HTMLTextAreaElement>('[data-fb="message"]')?.addEventListener('input', (e) => {
    messageDraft = (e.target as HTMLTextAreaElement).value;
    if (errorMsg) errorMsg = '';
  });

  container.querySelectorAll<HTMLButtonElement>('[data-fb-rating]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      const val = Number(btn.dataset.fbRating);
      ratingDraft = ratingDraft === val ? null : val;
      renderFeedbackView(container, app);
    });
  });

  container.querySelector<HTMLTextAreaElement>('[data-fb="notice"]')?.addEventListener('input', (e) => {
    rawNoticeDraft = (e.target as HTMLTextAreaElement).value;
    noticeConfirmed = false;
    if (errorMsg) errorMsg = '';
    renderFeedbackView(container, app);
    const nextEl = container.querySelector<HTMLTextAreaElement>('[data-fb="notice"]');
    if (nextEl) {
      nextEl.focus();
      nextEl.setSelectionRange(nextEl.value.length, nextEl.value.length);
    }
  });

  container
    .querySelector<HTMLInputElement>('[data-fb="confirm-notice"]')
    ?.addEventListener('change', (e) => {
      noticeConfirmed = (e.target as HTMLInputElement).checked;
      if (errorMsg) errorMsg = '';
    });

  container.querySelector('[data-action="submit-feedback"]')?.addEventListener('click', async () => {
    const check = validateFeedbackMessage(messageDraft);
    if (!check.ok) {
      soundService.playAlert();
      errorMsg = tr('feedback.messageRequired');
      renderFeedbackView(container, app);
      return;
    }

    if (hasNoticeText && !noticeConfirmed) {
      soundService.playAlert();
      errorMsg = tr('feedback.messageRequired');
      renderFeedbackView(container, app);
      return;
    }

    isSubmitting = true;
    errorMsg = '';
    renderFeedbackView(container, app);

    const outcome = await submitUserFeedback(app.store, {
      type: selectedType,
      message: messageDraft,
      rating: ratingDraft,
      redactedNotice: hasNoticeText ? redactedPreview : null,
    });

    isSubmitting = false;
    if (!outcome.ok) {
      soundService.playAlert();
      errorMsg = outcome.errorMessage;
      renderFeedbackView(container, app);
      return;
    }

    submittedMode = outcome.mode;
    soundService.playSave();
    await app.reloadAndRender();
  });
}
