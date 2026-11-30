import { APP_CONFIG } from '../config/appConfig';
import { getConnectedGmailAccounts } from '../domain/gmailAccounts';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import { resolvePetId, type PetId } from '../domain/pets';
import { initLocaleFromSettings, tr } from '../i18n/i18n';
import type { MessageKey } from '../i18n/messages';
import type { IFinanceStore } from '../repositories/interfaces';
import { checkForAppUpdate } from '../services/appUpdateService';
import { flushPendingFeedback } from '../services/feedbackService';
import { ensureBackgroundSyncScheduled } from '../services/gmailAuthService';
import {
  syncBankEmailsFromGmail,
  type TeachModeEmailSample,
} from '../services/gmailSyncService';
import { applyHideInRecents } from '../services/nativeBridge';
import { soundService } from '../services/soundService';
import {
  maybeShowFirstTimePetHint,
  openPetPickerSheet,
  renderBoton,
  renderNavInferior,
  setActivePetId,
  type BottomNavTab,
} from './components/index';
import { escapeHtml } from './dom';
import { renderPixelIcon } from './icons';
import { showPinLockScreen } from './lockScreen';
import { showAppUpdatePrompt } from './updateModal';
import {
  type AppController,
  type AppSnapshot,
  type WindowId,
} from './types';
import { renderAccountsView } from './views/accountsView';
import { openTeachModeWithSamplesForDev, renderBanksView } from './views/banksView';
import { renderBudgetView } from './views/budgetView';
import { renderDashboardView } from './views/dashboardView';
import { renderFeedbackView, resetFeedbackForm } from './views/feedbackView';
import { renderGoalsView } from './views/goalsView';
import { renderMenuView } from './views/menuView';
import { renderReportsView, resetReportsPeriod } from './views/reportsView';
import { renderReviewView } from './views/reviewView';
import { renderSettingsView } from './views/settingsView';
import { renderSummaryView } from './views/summaryView';
import {
  renderTransactionFormView,
  resetTransactionFormDraft,
} from './views/transactionFormView';
import { renderTransactionsView } from './views/transactionsView';

const ROOT_TABS: ReadonlySet<WindowId> = new Set(['resumen', 'movimientos', 'cuentas', 'menu']);

export class RetroAzulApp implements AppController {
  readonly store: IFinanceStore;
  private readonly root: HTMLElement;
  private snapshot!: AppSnapshot;

  private navStack: WindowId[] = ['resumen'];
  private editingTxId: string | null = null;
  private privacyCurtainEl: HTMLElement | null = null;

  constructor(root: HTMLElement, store: IFinanceStore) {
    this.root = root;
    this.store = store;
  }

  async start(): Promise<void> {
    document.title = APP_CONFIG.APP_NAME;
    await this.store.init();
    await this.loadSnapshot();
    initLocaleFromSettings(this.snapshot.settings.language);

    if (import.meta.env.DEV && typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__gatsbyDev = {
        app: this,
        openTeachDemo: (
          bankId: string,
          samples: TeachModeEmailSample[],
          options?: { selectionMode?: boolean; selectedSampleId?: string | null; spamOpen?: boolean },
        ) => {
          openTeachModeWithSamplesForDev(bankId, samples, options);
          this.navStack = ['menu', 'bancos'];
          this.render();
        },
      };
      if (window.location.search.includes('devPreview=')) {
        const mod = await import('./devPreviewHelper');
        const targetScreen = await mod.applyDevPreviewParams(this.store);
        await this.loadSnapshot();
        initLocaleFromSettings(this.snapshot.settings.language);
        if (targetScreen) {
          this.navStack = ROOT_TABS.has(targetScreen) ? [targetScreen] : ['menu', targetScreen];
        }
      }
    }

    soundService.setEnabled(this.snapshot.settings.soundsEnabled);
    await applyHideInRecents(this.snapshot.settings.hideInRecents);
    this.setupWebPrivacyCurtain();
    this.setupOnlineListeners();
    this.setupPetPickerDelegation();

    if (this.snapshot.settings.pinEnabled && this.snapshot.settings.pinHash) {
      await showPinLockScreen(this.snapshot.settings);
    }

    this.render();

    // Sincronización silenciosa al abrir la app (sin bloquear el arranque ni abrir pantallas)
    void this.runStartupBackgroundTasks();
  }

  private async runStartupBackgroundTasks(): Promise<void> {
    const flushed = await flushPendingFeedback(this.store);
    let needsRefresh = flushed > 0;

    if (getConnectedGmailAccounts(this.snapshot.settings).length > 0) {
      await ensureBackgroundSyncScheduled();
      const syncRes = await syncBankEmailsFromGmail(this.store);
      if (
        syncRes.addedTransactions > 0 ||
        syncRes.updatedStatements > 0 ||
        syncRes.accountsNeedingReconnect.length > 0
      ) {
        needsRefresh = true;
      }
    }

    if (needsRefresh) {
      await this.reloadAndRender();
    }

    // Verificación remota de versión (máx. 1 vez cada 6 h, omite en silencio sin red ni mezclarse con Gmail)
    try {
      const updateOutcome = await checkForAppUpdate({ force: false });
      if (updateOutcome.status === 'update_available') {
        showAppUpdatePrompt({
          manifest: updateOutcome.manifest,
          requirement: updateOutcome.requirement,
          store: this.store,
        });
      }
    } catch {
      // Silencioso en arranque
    }
  }

  private setupOnlineListeners(): void {
    window.addEventListener('online', () => {
      void (async () => {
        const flushed = await flushPendingFeedback(this.store);
        if (flushed > 0) {
          await this.reloadAndRender();
        }
      })();
    });
  }

  private setupPetPickerDelegation(): void {
    this.root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        '[data-action="change-pet"]',
      );
      if (!target) return;
      soundService.playClick();
      const currentPet = resolvePetId(this.snapshot.settings.petId);
      openPetPickerSheet({
        currentPetId: currentPet,
        onSelect: async (chosenPet: PetId) => {
          setActivePetId(chosenPet);
          const freshSettings = await this.store.getSettings();
          await this.store.saveSettings({
            ...freshSettings,
            petId: chosenPet,
            updatedAt: getNowIsoElSalvador(),
          });
          await this.reloadAndRender();
        },
      });
    });
  }

  private setupWebPrivacyCurtain(): void {
    document.addEventListener('visibilitychange', () => {
      const hide = this.snapshot?.settings.hideInRecents ?? false;
      if (document.hidden && hide) {
        if (!this.privacyCurtainEl) {
          this.privacyCurtainEl = document.createElement('div');
          this.privacyCurtainEl.className = 'ra-privacy-curtain';
          this.privacyCurtainEl.textContent = APP_CONFIG.APP_NAME;
          document.body.appendChild(this.privacyCurtainEl);
        }
      } else if (this.privacyCurtainEl) {
        this.privacyCurtainEl.remove();
        this.privacyCurtainEl = null;
      }
    });
  }

  private async loadSnapshot(): Promise<void> {
    const [
      transactions,
      accounts,
      categories,
      merchantRules,
      budget,
      savingsGoals,
      savingsContributions,
      emailAccounts,
      bankCatalog,
      unreadableEmails,
      ignoreRules,
      pendingFeedback,
      settings,
    ] = await Promise.all([
      this.store.listTransactions(),
      this.store.listAccounts(),
      this.store.listCategories(),
      this.store.listMerchantRules(),
      this.store.getBudget('default'),
      this.store.listSavingsGoals(),
      this.store.listSavingsContributions(),
      this.store.listEmailAccounts(),
      this.store.listBankCatalog(),
      this.store.listUnreadableEmails(),
      this.store.listIgnoreRules(),
      this.store.listPendingFeedback(),
      this.store.getSettings(),
    ]);

    setActivePetId(settings.petId);
    initLocaleFromSettings(settings.language);

    this.snapshot = {
      transactions,
      accounts,
      categories,
      merchantRules,
      budget,
      savingsGoals,
      savingsContributions,
      emailAccounts,
      bankCatalog,
      unreadableEmails,
      ignoreRules,
      pendingFeedbackCount: pendingFeedback.length,
      settings,
    };
  }

  getSnapshot(): AppSnapshot {
    return this.snapshot;
  }

  async reloadAndRender(): Promise<void> {
    await this.loadSnapshot();
    this.render();
  }

  private getCurrentScreen(): WindowId {
    return this.navStack[this.navStack.length - 1] ?? 'resumen';
  }

  private switchTab(tab: BottomNavTab): void {
    if (this.getCurrentScreen() === 'nuevo_movimiento') {
      this.editingTxId = null;
      resetTransactionFormDraft();
    }
    this.navStack = [tab];
    this.render();
  }

  openWindow(id: WindowId): void {
    if (id === 'descubrir_remitentes' && !(import.meta.env.DEV || import.meta.env.MODE === 'debug')) {
      return;
    }
    if (this.getCurrentScreen() === id) return;
    if (id === 'comentarios') {
      resetFeedbackForm();
    }
    if (id === 'reportes') {
      resetReportsPeriod();
    }
    if (ROOT_TABS.has(id)) {
      this.navStack = [id];
    } else {
      this.navStack.push(id);
    }
    this.render();
  }

  closeWindow(id: WindowId): void {
    if (id === 'nuevo_movimiento') {
      this.editingTxId = null;
      resetTransactionFormDraft();
    }
    if (this.navStack.length > 1) {
      this.navStack.pop();
    } else {
      this.navStack = ['resumen'];
    }
    this.render();
  }

  openTransactionForm(txId: string | null = null): void {
    this.editingTxId = txId;
    resetTransactionFormDraft();
    this.openWindow('nuevo_movimiento');
  }

  getEditingTransactionId(): string | null {
    return this.editingTxId;
  }

  clearEditingTransaction(): void {
    this.editingTxId = null;
  }

  private getActiveBottomTab(screen: WindowId): BottomNavTab {
    if (screen === 'movimientos') return 'movimientos';
    if (screen === 'cuentas') return 'cuentas';
    if (screen === 'menu' || !ROOT_TABS.has(screen)) {
      return screen === 'nuevo_movimiento' ? 'resumen' : 'menu';
    }
    return 'resumen';
  }

  private render(): void {
    const current = this.getCurrentScreen();
    const showBack = !ROOT_TABS.has(current);
    const titleKey: MessageKey =
      current === 'nuevo_movimiento' && this.editingTxId
        ? 'screen.editar_movimiento'
        : (`screen.${current}` as MessageKey);
    const title = tr(titleKey);
    const showFab = current === 'resumen' || current === 'movimientos';

    this.root.innerHTML = `
      <div class="ra-app">
        <header class="ra-topbar">
          <div class="ra-topbar-left">
            ${
              showBack
                ? `<button type="button" class="ra-back-btn" data-action="go-back" aria-label="${escapeHtml(tr('common.back'))}">${renderPixelIcon('back', 20)}</button>`
                : ''
            }
            <h1 class="ra-topbar-title">${escapeHtml(title)}</h1>
          </div>
          <button
            type="button"
            class="ra-topbar-brand"
            data-action="open-menu"
            aria-label="${escapeHtml(APP_CONFIG.APP_NAME)}"
          >${escapeHtml(APP_CONFIG.APP_NAME.toUpperCase())}</button>
        </header>

        <main class="ra-main${showFab ? ' has-fab' : ''}" data-screen-body></main>

        ${
          showFab
            ? renderBoton({
                label: tr('summary.addExpense'),
                variant: 'fab',
                attrs: 'data-action="fab-add"',
              })
            : ''
        }

        ${renderNavInferior({ activeTab: this.getActiveBottomTab(current) })}
      </div>
    `;

    const bodyEl = this.root.querySelector<HTMLElement>('[data-screen-body]');
    if (bodyEl) {
      this.renderScreenBody(bodyEl, current);
      bodyEl.scrollTop = 0;
    }

    this.wireChromeEvents(current);
    maybeShowFirstTimePetHint(this.root);
  }

  private renderScreenBody(bodyEl: HTMLElement, id: WindowId): void {
    switch (id) {
      case 'resumen':
        renderSummaryView(bodyEl, this);
        break;
      case 'movimientos':
        renderTransactionsView(bodyEl, this);
        break;
      case 'nuevo_movimiento':
        renderTransactionFormView(bodyEl, this);
        break;
      case 'cuentas':
        renderAccountsView(bodyEl, this);
        break;
      case 'presupuesto':
        renderBudgetView(bodyEl, this);
        break;
      case 'metas':
        renderGoalsView(bodyEl, this);
        break;
      case 'reportes':
        renderReportsView(bodyEl, this);
        break;
      case 'dashboard':
        renderDashboardView(bodyEl, this);
        break;
      case 'revisar':
        renderReviewView(bodyEl, this);
        break;
      case 'bancos':
        renderBanksView(bodyEl, this);
        break;
      case 'comentarios':
        renderFeedbackView(bodyEl, this);
        break;
      case 'descubrir_remitentes':
        if (import.meta.env.DEV || import.meta.env.MODE === 'debug') {
          void import('./views/discoverSendersView').then((mod) => {
            if (this.getCurrentScreen() === 'descubrir_remitentes') {
              mod.renderDiscoverSendersView(bodyEl, this);
            }
          });
        }
        break;
      case 'config':
        renderSettingsView(bodyEl, this);
        break;
      case 'menu':
        renderMenuView(bodyEl, this);
        break;
    }
  }

  private wireChromeEvents(current: WindowId): void {
    this.root.querySelector('[data-action="go-back"]')?.addEventListener('click', () => {
      soundService.playClick();
      this.closeWindow(current);
    });

    this.root.querySelector('[data-action="open-menu"]')?.addEventListener('click', () => {
      soundService.playClick();
      if (current === 'menu') {
        this.closeWindow('menu');
      } else {
        this.openWindow('menu');
      }
    });

    this.root.querySelector('[data-action="fab-add"]')?.addEventListener('click', () => {
      soundService.playClick();
      this.openTransactionForm(null);
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-nav-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundService.playClick();
        this.switchTab(btn.dataset.navTab as BottomNavTab);
      });
    });
  }
}
