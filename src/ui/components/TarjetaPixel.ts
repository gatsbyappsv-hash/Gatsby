import {
  formatMaskedCardLast4,
  getCardStylePreset,
} from '../../domain/cardPresets';
import type { CardNetwork, CardStyleId } from '../../domain/types';
import { escapeHtml } from '../dom';
import { renderPixelDigitsSvg } from './PixelDigits';

export interface TarjetaPixelProps {
  displayName: string;
  bankLabel: string;
  last4?: string | null;
  network?: CardNetwork | null;
  styleId?: CardStyleId | null;
}

/**
 * Chip EMV en pixel art (15x11 escalado a 34x25, shape-rendering crispEdges).
 */
export function renderPixelChipSvg(): string {
  return `
    <svg width="34" height="25" viewBox="0 0 15 11" shape-rendering="crispEdges" aria-hidden="true" style="display:block;flex-shrink:0">
      <rect x="1" y="0" width="13" height="1" fill="#111111"/>
      <rect x="1" y="10" width="13" height="1" fill="#111111"/>
      <rect x="0" y="1" width="1" height="9" fill="#111111"/>
      <rect x="14" y="1" width="1" height="9" fill="#111111"/>
      <rect x="1" y="1" width="13" height="9" fill="#E5B84B"/>
      <rect x="2" y="2" width="3" height="2" fill="#F7DF8C"/>
      <rect x="5" y="1" width="1" height="9" fill="#8A6212"/>
      <rect x="9" y="1" width="1" height="9" fill="#8A6212"/>
      <rect x="1" y="4" width="4" height="1" fill="#8A6212"/>
      <rect x="10" y="4" width="4" height="1" fill="#8A6212"/>
      <rect x="1" y="7" width="4" height="1" fill="#8A6212"/>
      <rect x="10" y="7" width="4" height="1" fill="#8A6212"/>
      <rect x="6" y="3" width="3" height="5" fill="#F2CE6B"/>
    </svg>
  `.trim();
}

/**
 * Insignia de red en estilo pixel art propio (sin copiar logos reales de marcas).
 * Si el usuario no eligió red (null/undefined), no muestra nada.
 */
export function renderPixelNetworkBadge(
  network: CardNetwork | null | undefined,
  textColor: string,
): string {
  switch (network) {
    case 'mastercard':
      return `
        <span class="ra-pcard-net-mc" role="img" aria-label="Mastercard">
          <svg width="34" height="22" viewBox="0 0 17 11" shape-rendering="crispEdges" aria-hidden="true" style="display:block">
            <rect x="3" y="0" width="4" height="1" fill="#111111"/>
            <rect x="10" y="0" width="4" height="1" fill="#111111"/>
            <rect x="2" y="1" width="1" height="1" fill="#111111"/>
            <rect x="7" y="1" width="3" height="1" fill="#111111"/>
            <rect x="14" y="1" width="1" height="1" fill="#111111"/>
            <rect x="1" y="2" width="1" height="7" fill="#111111"/>
            <rect x="15" y="2" width="1" height="7" fill="#111111"/>
            <rect x="2" y="9" width="1" height="1" fill="#111111"/>
            <rect x="7" y="9" width="3" height="1" fill="#111111"/>
            <rect x="14" y="9" width="1" height="1" fill="#111111"/>
            <rect x="3" y="10" width="4" height="1" fill="#111111"/>
            <rect x="10" y="10" width="4" height="1" fill="#111111"/>
            <rect x="3" y="1" width="4" height="9" fill="#D93829"/>
            <rect x="2" y="2" width="6" height="7" fill="#D93829"/>
            <rect x="10" y="1" width="4" height="9" fill="#F2A922"/>
            <rect x="9" y="2" width="6" height="7" fill="#F2A922"/>
            <rect x="7" y="2" width="3" height="7" fill="#E86F24"/>
            <rect x="8" y="3" width="1" height="5" fill="#F08024"/>
          </svg>
        </span>
      `.trim();

    case 'visa':
      return `<span class="ra-pcard-net-visa" style="color:${escapeHtml(textColor)}">VISA</span>`;

    case 'amex':
      return `<span class="ra-pcard-net-amex">AMEX</span>`;

    default:
      return '';
  }
}

/**
 * Tarjeta de crédito/débito en estilo pixel art con proporción real (85.6 × 54 ≈ 1.586:1).
 * Muestra ÚNICAMENTE: banco (arriba izquierda), red si se eligió (arriba derecha),
 * chip pixel dorado, últimos 4 dígitos (•••• 1234) y nombre de la tarjeta.
 * Nunca muestra saldo, vencimiento, titular completo ni etiqueta de tipo.
 */
export function renderTarjetaPixel(props: TarjetaPixelProps): string {
  const preset = getCardStylePreset(props.styleId);
  const bankText = props.bankLabel.trim() || 'Banco';
  const nameText = props.displayName.trim() || 'Mi tarjeta';
  const maskedNumber = formatMaskedCardLast4(props.last4);
  const networkBadge = renderPixelNetworkBadge(props.network, preset.textColor);

  return `
    <div
      class="ra-pcard"
      data-card-style="${escapeHtml(preset.id)}"
      style="background-color:${escapeHtml(preset.bg)};color:${escapeHtml(preset.textColor)}"
    >
      <div class="ra-pcard-header">
        <span class="ra-pcard-bank">${escapeHtml(bankText)}</span>
        ${networkBadge ? `<div class="ra-pcard-network">${networkBadge}</div>` : ''}
      </div>

      <div class="ra-pcard-chip-row">
        ${renderPixelChipSvg()}
      </div>

      <div class="ra-pcard-footer">
        <div class="ra-pcard-number" style="color:${escapeHtml(preset.textColor)}">
          ${renderPixelDigitsSvg(maskedNumber, {
            height: 18,
            color: preset.textColor,
            letterSpacingPx: 1,
            ariaLabel: maskedNumber,
          })}
        </div>
        <div class="ra-pcard-name" style="color:${escapeHtml(preset.mutedColor)}">
          ${escapeHtml(nameText)}
        </div>
      </div>
    </div>
  `.trim();
}
