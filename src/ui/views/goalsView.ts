import {
  calculatePercent,
  formatCentsToPlainDecimal,
  formatCentsToUsd,
  parseUsdToCents,
  sumCents,
} from '../../domain/money';
import {
  buildElSalvadorIso,
  getNowIsoElSalvador,
} from '../../domain/payPeriod';
import type { SavingsGoal } from '../../domain/types';
import { formatDateForLocale, tr } from '../../i18n/i18n';
import { soundService } from '../../services/soundService';
import {
  renderBarra,
  renderBoton,
  renderGloboMichito,
  renderPanelHundido,
  renderTarjeta,
} from '../components/index';
import { showAlertDialog, showConfirmDialog } from '../dialogs';
import { escapeHtml, generateId } from '../dom';
import type { AppController } from '../types';

let goalFormOpen = false;
let editingGoalId: string | null = null;
let goalNameDraft = '';
let goalTargetDraft = '';

let contributingGoalId: string | null = null;
let contribAmountDraft = '';
let contribDateDraft = '';
let contribNoteDraft = '';

export function renderGoalsView(container: HTMLElement, app: AppController): void {
  const snap = app.getSnapshot();

  container.innerHTML = `
    <div class="ra-row-between">
      <h2 class="ra-display-title">${escapeHtml(tr('screen.metas'))} (${snap.savingsGoals.length})</h2>
      ${renderBoton({ label: tr('goals.newBtn'), variant: 'primary', attrs: 'data-action="new-goal"' })}
    </div>

    ${
      goalFormOpen
        ? renderTarjeta({
            eyebrow: editingGoalId ? tr('goals.editTitle') : tr('goals.newTitle'),
            content: `
              <div class="ra-field">
                <label class="ra-label" for="g-name">${escapeHtml(tr('goals.nameLabel'))}</label>
                <input id="g-name" type="text" class="ra-input" value="${escapeHtml(goalNameDraft)}" data-goal="name" />
              </div>
              <div class="ra-field">
                <label class="ra-label" for="g-target">${escapeHtml(tr('goals.targetLabel'))}</label>
                <div class="ra-money-wrap">
                  <span class="ra-money-prefix">$</span>
                  <input id="g-target" type="text" inputmode="decimal" class="ra-input" value="${escapeHtml(goalTargetDraft)}" data-goal="target" />
                </div>
              </div>
              <div class="ra-row">
                <div style="flex:1">
                  ${renderBoton({ label: tr('common.save'), variant: 'primary', fullWidth: true, attrs: 'data-action="save-goal"' })}
                </div>
                ${renderBoton({ label: tr('common.cancel'), variant: 'secondary', attrs: 'data-action="cancel-goal"' })}
                ${
                  editingGoalId
                    ? renderBoton({ label: tr('common.delete'), variant: 'secondary', attrs: 'data-action="delete-goal"' })
                    : ''
                }
              </div>
            `,
          })
        : ''
    }

    ${
      contributingGoalId
        ? renderContributionFormHtml(
            snap.savingsGoals.find((g) => g.id === contributingGoalId) ?? null,
          )
        : ''
    }

    ${
      snap.savingsGoals.length === 0
        ? renderGloboMichito({
            mood: 'dormido',
            text: `${tr('goals.emptyTitle')} ${tr('goals.emptyHint')}`,
          })
        : snap.savingsGoals
            .map((goal) => {
              const contribs = snap.savingsContributions.filter((c) => c.goalId === goal.id);
              const savedCents = sumCents(contribs.map((c) => c.amountCents));
              const percent = calculatePercent(savedCents, goal.targetCents);
              return renderTarjeta({
                title: goal.name,
                content: `
                  <div class="ra-row-baseline">
                    <span class="ra-kpi-figure">${formatCentsToUsd(savedCents)}</span>
                    <span class="ra-muted">${escapeHtml(tr('summary.ofBudget', { total: formatCentsToUsd(goal.targetCents), percent }))}</span>
                  </div>
                  ${renderBarra({ percent })}
                  <div class="ra-row">
                    <div style="flex:1">
                      ${renderBoton({
                        label: tr('goals.addContribution'),
                        variant: 'primary',
                        fullWidth: true,
                        attrs: `data-add-contrib="${escapeHtml(goal.id)}"`,
                      })}
                    </div>
                    ${renderBoton({
                      label: tr('common.edit'),
                      variant: 'secondary',
                      attrs: `data-edit-goal="${escapeHtml(goal.id)}"`,
                    })}
                  </div>
                  ${
                    contribs.length > 0
                      ? renderPanelHundido({
                          white: true,
                          content: `
                            <div class="ra-list">
                              ${contribs
                                .slice(0, 5)
                                .map(
                                  (c) => `
                                <div class="ra-list-row" style="cursor:default">
                                  <div>
                                    <strong>+${formatCentsToUsd(c.amountCents)}</strong>
                                    <div class="ra-muted">${escapeHtml(formatDateForLocale(c.occurredAt))}${c.note ? ` · ${escapeHtml(c.note)}` : ''}</div>
                                  </div>
                                  ${renderBoton({
                                    label: tr('common.delete'),
                                    variant: 'secondary',
                                    attrs: `data-del-contrib="${escapeHtml(c.id)}"`,
                                  })}
                                </div>
                              `,
                                )
                                .join('')}
                            </div>
                          `,
                        })
                      : `<div class="ra-muted">${escapeHtml(tr('goals.noContributions'))}</div>`
                  }
                `,
              });
            })
            .join('')
    }
  `;

  container.querySelectorAll('[data-action="new-goal"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      editingGoalId = null;
      goalNameDraft = '';
      goalTargetDraft = '';
      goalFormOpen = true;
      contributingGoalId = null;
      renderGoalsView(container, app);
    });
  });

  container.querySelector('[data-action="cancel-goal"]')?.addEventListener('click', () => {
    soundService.playClick();
    goalFormOpen = false;
    renderGoalsView(container, app);
  });

  container.querySelector<HTMLInputElement>('[data-goal="name"]')?.addEventListener('input', (e) => {
    goalNameDraft = (e.target as HTMLInputElement).value;
  });
  container
    .querySelector<HTMLInputElement>('[data-goal="target"]')
    ?.addEventListener('input', (e) => {
      goalTargetDraft = (e.target as HTMLInputElement).value;
    });

  container.querySelector('[data-action="save-goal"]')?.addEventListener('click', async () => {
    const targetCents = parseUsdToCents(goalTargetDraft);
    if (!goalNameDraft.trim() || targetCents === null || targetCents <= 0) {
      soundService.playAlert();
      await showAlertDialog({
        title: tr('goals.requiredTitle'),
        message: tr('goals.requiredMsg'),
        icon: 'warning',
      });
      return;
    }

    const nowIso = getNowIsoElSalvador();
    const existing = editingGoalId
      ? snap.savingsGoals.find((g) => g.id === editingGoalId) ?? null
      : null;

    await app.store.saveSavingsGoal({
      id: existing ? existing.id : generateId('goal'),
      name: goalNameDraft.trim(),
      targetCents,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    });

    soundService.playSave();
    goalFormOpen = false;
    await app.reloadAndRender();
  });

  container.querySelector('[data-action="delete-goal"]')?.addEventListener('click', async () => {
    if (!editingGoalId) return;
    const ok = await showConfirmDialog({
      title: tr('goals.deleteTitle'),
      message: tr('goals.deleteMsg'),
      confirmLabel: tr('common.delete'),
      icon: 'warning',
    });
    if (!ok) return;
    await app.store.deleteSavingsGoal(editingGoalId);
    soundService.playClick();
    goalFormOpen = false;
    await app.reloadAndRender();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-edit-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const goal = snap.savingsGoals.find((g) => g.id === btn.dataset.editGoal);
      if (!goal) return;
      soundService.playClick();
      editingGoalId = goal.id;
      goalNameDraft = goal.name;
      goalTargetDraft = formatCentsToPlainDecimal(goal.targetCents);
      goalFormOpen = true;
      contributingGoalId = null;
      renderGoalsView(container, app);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-add-contrib]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soundService.playClick();
      contributingGoalId = btn.dataset.addContrib ?? null;
      contribAmountDraft = '';
      contribDateDraft = getNowIsoElSalvador().slice(0, 10);
      contribNoteDraft = '';
      goalFormOpen = false;
      renderGoalsView(container, app);
    });
  });

  container.querySelector('[data-action="cancel-contrib"]')?.addEventListener('click', () => {
    soundService.playClick();
    contributingGoalId = null;
    renderGoalsView(container, app);
  });

  container
    .querySelector<HTMLInputElement>('[data-contrib="amount"]')
    ?.addEventListener('input', (e) => {
      contribAmountDraft = (e.target as HTMLInputElement).value;
    });
  container
    .querySelector<HTMLInputElement>('[data-contrib="date"]')
    ?.addEventListener('change', (e) => {
      contribDateDraft = (e.target as HTMLInputElement).value;
    });
  container
    .querySelector<HTMLInputElement>('[data-contrib="note"]')
    ?.addEventListener('input', (e) => {
      contribNoteDraft = (e.target as HTMLInputElement).value;
    });

  container.querySelector('[data-action="save-contrib"]')?.addEventListener('click', async () => {
    if (!contributingGoalId) return;
    const amountCents = parseUsdToCents(contribAmountDraft);
    if (amountCents === null || amountCents <= 0) {
      soundService.playAlert();
      await showAlertDialog({
        title: tr('txForm.amountRequiredTitle'),
        message: tr('txForm.amountRequiredMsg'),
        icon: 'warning',
      });
      return;
    }

    const nowIso = getNowIsoElSalvador();
    await app.store.addSavingsContribution({
      id: generateId('contrib'),
      goalId: contributingGoalId,
      amountCents,
      occurredAt: buildElSalvadorIso(contribDateDraft || nowIso.slice(0, 10), '12:00'),
      note: contribNoteDraft.trim(),
      createdAt: nowIso,
    });

    soundService.playSave();
    contributingGoalId = null;
    await app.reloadAndRender();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-del-contrib]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await showConfirmDialog({
        title: tr('goals.deleteContribTitle'),
        message: tr('goals.deleteContribMsg'),
        confirmLabel: tr('common.delete'),
        icon: 'question',
      });
      if (!ok) return;
      await app.store.deleteSavingsContribution(btn.dataset.delContrib!);
      soundService.playClick();
      await app.reloadAndRender();
    });
  });
}

function renderContributionFormHtml(goal: SavingsGoal | null): string {
  if (!goal) return '';
  return renderTarjeta({
    eyebrow: `${tr('goals.contributionTitle')} · ${goal.name}`,
    content: `
      <div class="ra-grid-2">
        <div class="ra-field">
          <label class="ra-label" for="c-amount">${escapeHtml(tr('goals.amountLabel'))}</label>
          <div class="ra-money-wrap">
            <span class="ra-money-prefix">$</span>
            <input id="c-amount" type="text" inputmode="decimal" class="ra-input" value="${escapeHtml(contribAmountDraft)}" data-contrib="amount" />
          </div>
        </div>
        <div class="ra-field">
          <label class="ra-label" for="c-date">${escapeHtml(tr('goals.dateLabel'))}</label>
          <input id="c-date" type="date" class="ra-input" value="${escapeHtml(contribDateDraft)}" data-contrib="date" />
        </div>
      </div>
      <div class="ra-field">
        <label class="ra-label" for="c-note">${escapeHtml(tr('goals.noteLabel'))}</label>
        <input id="c-note" type="text" class="ra-input" value="${escapeHtml(contribNoteDraft)}" data-contrib="note" />
      </div>
      <div class="ra-row">
        <div style="flex:1">
          ${renderBoton({ label: tr('goals.saveContribution'), variant: 'primary', fullWidth: true, attrs: 'data-action="save-contrib"' })}
        </div>
        ${renderBoton({ label: tr('common.cancel'), variant: 'secondary', attrs: 'data-action="cancel-contrib"' })}
      </div>
    `,
  });
}
