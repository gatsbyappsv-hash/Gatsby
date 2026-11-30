import { APP_CONFIG } from '../config/appConfig';
import {
  getManifestNotesForLocale,
  type RemoteVersionManifest,
  type UpdateRequirement,
} from '../domain/appUpdate';
import { appBackStack } from '../domain/backStack';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import { appSessionLock } from '../domain/sessionLock';
import { getLocale, tr } from '../i18n/i18n';
import type { IFinanceStore } from '../repositories/interfaces';
import {
  downloadAndInstallApkUpdate,
  launchInstallerForFile,
  openInstallPermissionSettings,
} from '../services/appUpdateService';
import { exportJsonBackupFromStore } from '../services/backupService';
import { soundService } from '../services/soundService';
import { renderBarra, renderBoton } from './components/index';
import { downloadTextFile, escapeHtml } from './dom';

let activeUpdateOverlay: HTMLElement | null = null;

export function showAppUpdatePrompt(params: {
  manifest: RemoteVersionManifest;
  requirement: Exclude<UpdateRequirement, 'up_to_date'>;
  store: IFinanceStore;
}): void {
  if (activeUpdateOverlay) {
    activeUpdateOverlay.remove();
    activeUpdateOverlay = null;
  }

  const { manifest, requirement, store } = params;
  const isMandatory = requirement === 'mandatory';

  let phase: 'prompt' | 'downloading' | 'permission' | 'done' | 'error' = 'prompt';
  let downloadPercent = 0;
  let errorMessage = '';
  let downloadedFilePath: string | null = null;
  let backupNotice = '';

  const overlay = document.createElement('div');
  overlay.className = isMandatory ? 'ra-lockscreen' : 'ra-modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute(
    'aria-label',
    isMandatory ? tr('update.mandatoryTitle') : tr('update.optionalTitle'),
  );

  let releaseLockSuppression: (() => void) | null = null;
  const setSuppression = (reason: string | null) => {
    if (releaseLockSuppression) {
      releaseLockSuppression();
      releaseLockSuppression = null;
    }
    if (reason) {
      releaseLockSuppression = appSessionLock.suppressLock(reason);
    }
  };

  const close = (): void => {
    if (isMandatory) return;
    setSuppression(null);
    appBackStack.remove('app-update-modal');
    overlay.remove();
    if (activeUpdateOverlay === overlay) {
      activeUpdateOverlay = null;
    }
  };

  appBackStack.push({
    id: 'app-update-modal',
    kind: 'modal',
    onBack: () => {
      if (!isMandatory && phase !== 'downloading') {
        close();
      } else {
        // Si es obligatoria o está descargando, volver a registrar la capa para no descartarla
        appBackStack.push({ id: 'app-update-modal', kind: 'modal', onBack: () => {} });
      }
    },
  });

  const render = (): void => {
    const localizedNotes = getManifestNotesForLocale(manifest, getLocale());
    const notesHtml =
      localizedNotes.length > 0
        ? `
          <ul style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:13px">
            ${localizedNotes.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}
          </ul>
        `
        : '';

    let contentHtml = '';
    if (phase === 'downloading') {
      contentHtml = `
        <div class="ra-muted">${escapeHtml(
          tr('update.downloading', { version: manifest.versionName, percent: downloadPercent }),
        )}</div>
        ${renderBarra({ percent: downloadPercent })}
        <div class="ra-muted">${escapeHtml(tr('update.verifyHint'))}</div>
      `;
    } else if (phase === 'permission') {
      contentHtml = `
        <div style="font-weight:600">${escapeHtml(
          tr('update.permTitle', { app: APP_CONFIG.APP_NAME }),
        )}</div>
        <div class="ra-muted">${escapeHtml(tr('update.permHint'))}</div>
        ${renderBoton({
          label: tr('update.openPerm'),
          variant: 'primary',
          fullWidth: true,
          attrs: 'data-upd="open-perm"',
        })}
        ${renderBoton({
          label: tr('update.retryInstall'),
          variant: 'secondary',
          fullWidth: true,
          attrs: 'data-upd="retry-install"',
        })}
      `;
    } else if (phase === 'done') {
      contentHtml = `
        <div class="ra-muted">${escapeHtml(tr('update.doneHint'))}</div>
        ${
          !isMandatory
            ? renderBoton({
                label: tr('common.close'),
                variant: 'secondary',
                fullWidth: true,
                attrs: 'data-upd="later"',
              })
            : ''
        }
      `;
    } else if (phase === 'error') {
      contentHtml = `
        <div class="ra-banner"><span>${escapeHtml(errorMessage)}</span></div>
        ${renderBoton({
          label: tr('common.retry'),
          variant: 'primary',
          fullWidth: true,
          attrs: 'data-upd="start"',
        })}
        ${
          !isMandatory
            ? `<button type="button" class="ra-btn-ghost" data-upd="later">${escapeHtml(tr('common.later'))}</button>`
            : ''
        }
      `;
    } else {
      contentHtml = `
        ${notesHtml}
        <div class="ra-muted">${escapeHtml(tr('update.confirmHint'))}</div>
        ${renderBoton({
          label: tr('update.updateBtn'),
          variant: 'primary',
          fullWidth: true,
          attrs: 'data-upd="start"',
        })}
        ${
          !isMandatory
            ? `<button type="button" class="ra-btn-ghost" data-upd="later">${escapeHtml(tr('common.later'))}</button>`
            : ''
        }
      `;
    }

    const mandatoryBackupHtml = isMandatory
      ? `
        ${backupNotice ? `<div class="ra-muted">${escapeHtml(backupNotice)}</div>` : ''}
        <button type="button" class="ra-btn-ghost" style="width:100%" data-upd="export-backup">
          ${escapeHtml(tr('settings.exportBackup'))}
        </button>
      `
      : '';

    overlay.innerHTML = `
      <div class="ra-modal">
        <div class="ra-row-between">
          <h2 class="ra-card-title">${escapeHtml(
            isMandatory ? tr('update.mandatoryTitle') : tr('update.optionalTitle'),
          )}</h2>
          <span class="ra-tag">v${escapeHtml(manifest.versionName)}</span>
        </div>
        ${contentHtml}
        ${mandatoryBackupHtml}
      </div>
    `;

    overlay.querySelector('[data-upd="later"]')?.addEventListener('click', () => {
      soundService.playClick();
      close();
    });

    overlay.querySelector('[data-upd="start"]')?.addEventListener('click', async () => {
      soundService.playClick();
      phase = 'downloading';
      downloadPercent = 5;
      errorMessage = '';
      setSuppression('update_download');
      render();

      const res = await downloadAndInstallApkUpdate({
        manifest,
        onProgress: (prog) => {
          downloadPercent = Math.max(0, Math.min(100, prog.percent));
          render();
        },
      });

      if (res.ok) {
        setSuppression('apk_installer');
        phase = 'done';
        render();
        return;
      }

      if (res.code === 'PERMISSION_REQUIRED' && res.filePath) {
        setSuppression('apk_permission');
        downloadedFilePath = res.filePath;
        phase = 'permission';
        render();
        return;
      }

      setSuppression(null);
      soundService.playAlert();
      errorMessage = res.message;
      phase = 'error';
      render();
    });

    overlay.querySelector('[data-upd="open-perm"]')?.addEventListener('click', async () => {
      soundService.playClick();
      setSuppression('apk_permission');
      await openInstallPermissionSettings();
    });

    overlay.querySelector('[data-upd="retry-install"]')?.addEventListener('click', async () => {
      if (!downloadedFilePath) return;
      soundService.playClick();
      setSuppression('apk_installer');
      const res = await launchInstallerForFile(downloadedFilePath);
      if (res.ok) {
        phase = 'done';
        render();
      } else if (res.code === 'PERMISSION_REQUIRED') {
        setSuppression('apk_permission');
        errorMessage = res.message;
        render();
      } else {
        setSuppression(null);
        soundService.playAlert();
        errorMessage = res.message;
        phase = 'error';
        render();
      }
    });

    overlay.querySelector('[data-upd="export-backup"]')?.addEventListener('click', async () => {
      soundService.playClick();
      try {
        const json = await exportJsonBackupFromStore(store);
        const stamp = getNowIsoElSalvador().slice(0, 10);
        downloadTextFile(
          `respaldo-${APP_CONFIG.APP_NAME.toLowerCase()}-${stamp}.json`,
          json,
          'application/json;charset=utf-8',
        );
        soundService.playSave();
        backupNotice = tr('budget.savedTitle');
      } catch {
        soundService.playAlert();
        backupNotice = tr('settings.updateCheckError');
      }
      render();
    });
  };

  overlay.addEventListener('click', (e) => {
    if (!isMandatory && e.target === overlay && phase !== 'downloading') {
      close();
    }
  });

  document.body.appendChild(overlay);
  activeUpdateOverlay = overlay;
  render();
}
