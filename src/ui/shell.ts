import { APP_CONFIG } from '../config/appConfig';
import { appBackStack } from '../domain/backStack';
import { getConnectedGmailAccounts } from '../domain/gmailAccounts';
import { evaluateOnboardingEntry, hasConfiguredPin } from '../domain/onboarding';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import { resolvePetId, type PetId } from '../domain/pets';
import { appSessionLock } from '../domain/sessionLock';
import { initLocaleFromSettings, tr } from '../i18n/i18n';
import type { MessageKey } from '../i18n/messages';
import type { IFinanceStore } from '../repositories/interfaces';
import {
  minimizeAppSafely,
  subscribeAppStateChanges,
  subscribeNativeBackButton,
} from '../services/appLifecycle';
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
  closeAnyOpenCategoryDropdown,
  maybeShowFirstTimePetHint,
  openPetPickerSheet,
  renderBoton,
  renderNavInferior,
  setActivePetId,
  type BottomNavTab,
} from './components/index';
import { escapeHtml } from './dom';
import { renderPixelIcon } from './icons';
import { InactivityWarningOverlay } from './inactivityScreen';
import { isPinLockScreenOpen, showPinLockScreen } from './lockScreen';
import { showOnboardingGuide } from './onboardingView';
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
  private backToastEl: HTMLElement | null = null;
  private backToastTimer: number | null = null;
  private inactivityOverlay = new InactivityWarningOverlay();
  private inactivityPollTimer: number | null = null;
  private ignoreNextPopstate = false;
  private lastTransitionDirection: 'none' | 'back' = 'none';
  private lockPromise: Promise<void> | null = null;

  constructor(root: HTMLElement, store: IFinanceStore) {
    this.root = root;
    this.store = store;
  }

  async start(): Promise<void> {
    document.title = APP_CONFIG.APP_NAME;
    await this.store.init();
    await this.loadSnapshot();
    initLocaleFromSettings(this.snapshot.settings.language);

    let devPreviewOverlay: 'none' | 'inactivity' | 'lock' | 'guide' = 'none';
    let devGuideStep = 0;
    let devSkipColdStartLock = false;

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
        const previewRes = await mod.applyDevPreviewParams(this.store);
        await this.loadSnapshot();
        initLocaleFromSettings(this.snapshot.settings.language);
        if (previewRes) {
          if (previewRes.screen) {
            this.navStack = ROOT_TABS.has(previewRes.screen)
              ? [previewRes.screen]
              : ['menu', previewRes.screen];
          }
          devPreviewOverlay = previewRes.overlay ?? 'none';
          devGuideStep = previewRes.guideStep ?? 0;
          devSkipColdStartLock = window.location.search.includes('devPreview=change_pin');
        }
      }
    }

    soundService.setEnabled(this.snapshot.settings.soundsEnabled);
    await applyHideInRecents(this.snapshot.settings.hideInRecents);
    this.setupWebPrivacyCurtain();
    this.setupOnlineListeners();
    this.setupPetPickerDelegation();
    this.setupBackNavigation();
    this.setupSessionSecurityListeners();

    const onboardingEntry = evaluateOnboardingEntry(this.snapshot);
    const hasPin = hasConfiguredPin(this.snapshot.settings);
    appSessionLock.setLockEnabled(hasPin);

    // En modo devPreview específico podemos abrir directo la pantalla solicitada para capturas
    if (devPreviewOverlay === 'inactivity') {
      this.render();
      this.showInactivityWarningForPreview();
      return;
    }
    if (devPreviewOverlay === 'lock') {
      this.render();
      void this.triggerLockScreen();
      return;
    }
    if (devPreviewOverlay === 'guide') {
      this.render();
      this.openOnboardingGuide({ initialStep: devGuideStep, isReplay: false });
      return;
    }

    // Arranque en frío: si el usuario tiene PIN y no está en guía inicial obligatoria, pedir PIN/huella ANTES de mostrar datos
    if (
      !devSkipColdStartLock &&
      appSessionLock.shouldRequireColdStartLock({
        hasPin,
        onboardingActive: onboardingEntry.mode === 'mandatory_flow',
      })
    ) {
      await this.triggerLockScreen();
    }

    this.render();

    // Instalación nueva sin PIN ni datos: iniciar guía de bienvenida con Michito explorador
    if (onboardingEntry.mode === 'mandatory_flow') {
      this.openOnboardingGuide({
        initialStep: onboardingEntry.resumeStep,
        isReplay: false,
      });
    }

    // Sincronización silenciosa al abrir la app (sin bloquear el arranque ni abrir pantallas)
    void this.runStartupBackgroundTasks();
  }

  private showInactivityWarningForPreview(): void {
    const deadline = Date.now() + APP_CONFIG.INACTIVITY_COUNTDOWN_MS;
    this.inactivityOverlay.show({
      getRemainingSeconds: () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000)),
      onExtend: () => {
        appSessionLock.extendSession();
      },
      onLockAndMinimize: () => {
        void this.lockAndMinimize();
      },
    });
  }

  private setupBackNavigation(): void {
    if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
      try {
        // Estado base + centinela para capturar el botón atrás del navegador/WebView
        window.history.replaceState({ gatsbyRoot: true, depth: 0 }, '');
        window.history.pushState({ gatsbyGuard: true, depth: 1 }, '');
      } catch {
        // Entornos restringidos
      }

      window.addEventListener('popstate', () => {
        if (this.ignoreNextPopstate) {
          this.ignoreNextPopstate = false;
          return;
        }
        this.handleBackAction();
        // Reponer el centinela si seguimos dentro de la app
        try {
          window.history.pushState(
            { gatsbyGuard: true, depth: this.navStack.length },
            '',
          );
        } catch {
          // Ignorar
        }
      });
    }

    subscribeNativeBackButton(() => {
      this.handleBackAction();
    });
  }

  private pushBrowserHistoryEntry(screen: WindowId): void {
    if (typeof window === 'undefined' || typeof window.history?.pushState !== 'function') return;
    try {
      window.history.pushState({ gatsbyScreen: screen, depth: this.navStack.length }, '');
    } catch {
      // Ignorar
    }
  }

  private showExitHintToast(): void {
    if (this.backToastTimer !== null) {
      window.clearTimeout(this.backToastTimer);
      this.backToastTimer = null;
    }
    if (!this.backToastEl) {
      this.backToastEl = document.createElement('div');
      this.backToastEl.className = 'ra-back-toast';
      this.backToastEl.setAttribute('role', 'status');
      this.backToastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(this.backToastEl);
    }
    this.backToastEl.textContent = tr('nav.backAgainToExit');
    this.backToastEl.classList.add('is-visible');
    this.backToastTimer = window.setTimeout(() => {
      if (this.backToastEl) {
        this.backToastEl.classList.remove('is-visible');
      }
      this.backToastTimer = null;
    }, APP_CONFIG.BACK_EXIT_CONFIRM_MS);
  }

  private handleBackAction(): void {
    const current = this.getCurrentScreen();
    const outcome = appBackStack.handleBack({
      stackDepth: this.navStack.length,
      isAtPrimaryRoot: current === 'resumen',
    });

    switch (outcome.action) {
      case 'noop':
      case 'closed_layer':
        return;
      case 'pop_screen':
        soundService.playClick();
        this.lastTransitionDirection = 'back';
        this.popCurrentScreen();
        return;
      case 'go_root':
        soundService.playClick();
        this.lastTransitionDirection = 'back';
        this.navStack = ['resumen'];
        this.render();
        return;
      case 'warn_exit':
        this.showExitHintToast();
        return;
      case 'minimize':
        void minimizeAppSafely();
        return;
    }
  }

  private setupSessionSecurityListeners(): void {
    // 1. Segundo plano >30 s (o reloj hacia atrás) -> exigir PIN/huella al volver
    subscribeAppStateChanges((isActive) => {
      if (!this.snapshot) return;
      appSessionLock.setLockEnabled(hasConfiguredPin(this.snapshot.settings));

      if (!isActive) {
        appSessionLock.onEnterBackground();
      } else {
        const res = appSessionLock.onReturnForeground();
        if (res.shouldLock) {
          this.inactivityOverlay.hide();
          void this.triggerLockScreen();
        }
      }
    });

    // 2. Actividad del usuario (reinicia el contador de 30 s)
    const onUserActivity = () => {
      appSessionLock.recordActivity();
    };
    const activityEvents = ['pointerdown', 'touchstart', 'scroll', 'keydown'] as const;
    for (const evt of activityEvents) {
      window.addEventListener(evt, onUserActivity, { passive: true, capture: true });
    }

    // 3. Evaluación periódica de inactividad (cuenta regresiva siempre basada en deadline)
    if (this.inactivityPollTimer !== null) {
      window.clearInterval(this.inactivityPollTimer);
    }
    this.inactivityPollTimer = window.setInterval(() => {
      if (!this.snapshot) return;
      appSessionLock.setLockEnabled(hasConfiguredPin(this.snapshot.settings));
      const tick = appSessionLock.evaluateInactivity();
      if (tick.phase === 'warning' && !this.inactivityOverlay.isOpen()) {
        this.inactivityOverlay.show({
          getRemainingSeconds: () => {
            const deadline = appSessionLock.getWarningDeadlineMs();
            if (deadline === null) return 0;
            return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
          },
          onExtend: () => {
            appSessionLock.extendSession();
          },
          onLockAndMinimize: () => {
            void this.lockAndMinimize();
          },
        });
      } else if (tick.shouldLockAndMinimize) {
        this.inactivityOverlay.hide();
        void this.lockAndMinimize();
      }
    }, 1000);
  }

  private async lockAndMinimize(): Promise<void> {
    this.inactivityOverlay.hide();
    const lockTask = this.triggerLockScreen();
    await minimizeAppSafely();
    await lockTask;
  }

  private async triggerLockScreen(): Promise<void> {
    if (!this.snapshot || !hasConfiguredPin(this.snapshot.settings)) {
      appSessionLock.markUnlocked();
      return;
    }
    if (this.lockPromise || isPinLockScreenOpen()) {
      return this.lockPromise ?? Promise.resolve();
    }

    closeAnyOpenCategoryDropdown();
    appSessionLock.markLocked();

    const freshSettings = await this.store.getSettings();
    this.lockPromise = showPinLockScreen(freshSettings, {
      store: this.store,
      appRoot: this.root,
    }).finally(() => {
      this.lockPromise = null;
      appSessionLock.markUnlocked();
    });

    await this.lockPromise;
    await this.loadSnapshot();
  }

  openOnboardingGuide(options?: { initialStep?: number; isReplay?: boolean }): void {
    showOnboardingGuide({
      app: this,
      initialStep: options?.initialStep ?? 0,
      isReplay: options?.isReplay ?? false,
      onComplete: async () => {
        await this.loadSnapshot();
        appSessionLock.setLockEnabled(hasConfiguredPin(this.snapshot.settings));
        this.navStack = ['resumen'];
        this.render();
      },
    });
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
    appSessionLock.setLockEnabled(hasConfiguredPin(settings));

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
    closeAnyOpenCategoryDropdown();
    appBackStack.resetRootBackConfirm();
    if (this.getCurrentScreen() === 'nuevo_movimiento') {
      this.editingTxId = null;
      resetTransactionFormDraft();
    }
    this.navStack = [tab];
    this.pushBrowserHistoryEntry(tab);
    this.render();
  }

  openWindow(id: WindowId): void {
    if (id === 'descubrir_remitentes' && !(import.meta.env.DEV || import.meta.env.MODE === 'debug')) {
      return;
    }
    if (this.getCurrentScreen() === id) return;
    closeAnyOpenCategoryDropdown();
    appBackStack.resetRootBackConfirm();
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
    this.pushBrowserHistoryEntry(id);
    this.render();
  }

  private popCurrentScreen(): void {
    const current = this.getCurrentScreen();
    closeAnyOpenCategoryDropdown();
    if (current === 'nuevo_movimiento') {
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

  closeWindow(id: WindowId): void {
    closeAnyOpenCategoryDropdown();
    if (id === 'nuevo_movimiento') {
      this.editingTxId = null;
      resetTransactionFormDraft();
    }
    this.lastTransitionDirection = 'back';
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
    const isBackTransition = this.lastTransitionDirection === 'back';
    this.lastTransitionDirection = 'none';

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

        <main class="ra-main${showFab ? ' has-fab' : ''}${isBackTransition ? ' ra-screen-back-enter' : ''}" data-screen-body></main>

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
      // La flecha ← de la barra superior ejecuta exactamente el mismo flujo que el gesto atrás
      this.handleBackAction();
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
