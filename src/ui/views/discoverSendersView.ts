import { getNowIsoElSalvador } from '../../domain/payPeriod';
import type { BankCatalogEntry } from '../../domain/types';
import {
  discoverBankSendersLast30Days,
  type DiscoveredSenderSummary,
} from '../../services/gmailSyncService';
import { soundService } from '../../services/soundService';
import { renderBoton, renderPanelHundido, renderTarjeta } from '../components/index';
import { showAlertDialog } from '../dialogs';
import { escapeHtml, generateId } from '../dom';
import type { AppController } from '../types';

/**
 * Pantalla EXCLUSIVA DE DEPURACIÓN para descubrir remitentes reales de bancos
 * en los últimos 30 días usando únicamente encabezados From y Subject (nunca el cuerpo).
 * Se excluye por completo de los builds de lanzamiento (release).
 */

let isScanning = false;
let scanError = '';
let discovered: DiscoveredSenderSummary[] = [];
const selectedAddresses = new Set<string>();
const bankNamesByAddress = new Map<string, string>();

export function renderDiscoverSendersView(container: HTMLElement, app: AppController): void {
  container.innerHTML = `
    ${renderTarjeta({
      eyebrow: 'HERRAMIENTA DE DEPURACIÓN',
      content: `
        <div class="ra-muted">
          Busca correos de los últimos 30 días usando palabras clave bancarias y lee únicamente los encabezados Remitente y Asunto (nunca el contenido del correo).
        </div>
        ${scanError ? `<div class="ra-banner"><span>${escapeHtml(scanError)}</span></div>` : ''}
        ${renderBoton({
          label: isScanning ? 'Buscando remitentes...' : 'Buscar remitentes (últimos 30 días)',
          variant: 'primary',
          fullWidth: true,
          disabled: isScanning,
          attrs: 'data-action="scan-senders"',
        })}
      `,
    })}

    ${
      discovered.length > 0
        ? renderTarjeta({
            eyebrow: `REMITENTES ENCONTRADOS (${discovered.length})`,
            content: `
              ${renderPanelHundido({
                white: true,
                content: `
                  <div class="ra-list">
                    ${discovered
                      .map((item) => {
                        const checked = selectedAddresses.has(item.address);
                        const draftName = bankNamesByAddress.get(item.address) ?? '';
                        return `
                          <div class="ra-list-row" style="flex-direction:column;align-items:stretch;gap:8px;cursor:default">
                            <label class="ra-checkbox-row" style="align-items:flex-start;padding:2px 0">
                              <input
                                type="checkbox"
                                data-select-sender="${escapeHtml(item.address)}"
                                ${checked ? 'checked' : ''}
                                style="margin-top:2px"
                              />
                              <div style="min-width:0;flex:1">
                                <div style="font-weight:600;word-break:break-word">${escapeHtml(item.address)}</div>
                                <div class="ra-muted">Correos encontrados: ${item.count}</div>
                                <div class="ra-muted" style="word-break:break-word">Último asunto: ${escapeHtml(item.latestSubject)}</div>
                              </div>
                            </label>
                            ${
                              checked
                                ? `
                              <div class="ra-field">
                                <label class="ra-label">Nombre del banco</label>
                                <input
                                  type="text"
                                  class="ra-input"
                                  value="${escapeHtml(draftName)}"
                                  data-sender-bank-name="${escapeHtml(item.address)}"
                                />
                              </div>
                            `
                                : ''
                            }
                          </div>
                        `;
                      })
                      .join('')}
                  </div>
                `,
              })}
              ${renderBoton({
                label: 'Guardar seleccionados en catálogo',
                variant: 'primary',
                fullWidth: true,
                disabled: selectedAddresses.size === 0,
                attrs: 'data-action="save-discovered"',
              })}
            `,
          })
        : ''
    }
  `;

  container.querySelector('[data-action="scan-senders"]')?.addEventListener('click', async () => {
    soundService.playClick();
    isScanning = true;
    scanError = '';
    renderDiscoverSendersView(container, app);

    const res = await discoverBankSendersLast30Days();
    isScanning = false;
    if (!res.ok) {
      soundService.playAlert();
      scanError = res.errorMessage;
      renderDiscoverSendersView(container, app);
      return;
    }

    discovered = res.senders;
    if (discovered.length === 0) {
      scanError = 'No se encontraron correos con palabras clave bancarias en los últimos 30 días.';
    }
    soundService.playSave();
    renderDiscoverSendersView(container, app);
  });

  container.querySelectorAll<HTMLInputElement>('[data-select-sender]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const addr = chk.dataset.selectSender ?? '';
      if (chk.checked) {
        selectedAddresses.add(addr);
      } else {
        selectedAddresses.delete(addr);
      }
      renderDiscoverSendersView(container, app);
    });
  });

  container.querySelectorAll<HTMLInputElement>('[data-sender-bank-name]').forEach((input) => {
    input.addEventListener('input', () => {
      const addr = input.dataset.senderBankName ?? '';
      bankNamesByAddress.set(addr, input.value);
    });
  });

  container.querySelector('[data-action="save-discovered"]')?.addEventListener('click', async () => {
    if (selectedAddresses.size === 0) return;

    const existing = await app.store.listBankCatalog();
    const byName = new Map<string, BankCatalogEntry>(
      existing.map((b) => [b.name.trim().toLowerCase(), { ...b, senders: [...b.senders] }]),
    );

    for (const addr of selectedAddresses) {
      const rawName = (bankNamesByAddress.get(addr) ?? '').trim();
      const bankName = rawName || addr;
      const key = bankName.toLowerCase();
      const found = byName.get(key);
      const nowIso = getNowIsoElSalvador();
      if (found) {
        if (!found.senders.includes(addr)) {
          found.senders.push(addr);
        }
        found.enabled = true;
        found.updatedAt = nowIso;
        await app.store.saveBankCatalogEntry(found);
      } else {
        const entry: BankCatalogEntry = {
          id: generateId('bank'),
          name: bankName,
          senders: [addr],
          enabled: true,
          isCustom: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        byName.set(key, entry);
        await app.store.saveBankCatalogEntry(entry);
      }
    }

    selectedAddresses.clear();
    bankNamesByAddress.clear();
    soundService.playSave();
    await app.reloadAndRender();
    await showAlertDialog({
      title: 'Catálogo actualizado',
      message: 'Los remitentes seleccionados se guardaron en Tus bancos.',
      icon: 'info',
    });
  });
}
