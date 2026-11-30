import { escapeHtml } from '../dom';
import { renderPixelIcon, type PixelIconName } from '../icons';

export interface BotonProps {
  label: string;
  variant?: 'primary' | 'secondary' | 'fab';
  fullWidth?: boolean;
  icon?: PixelIconName;
  disabled?: boolean;
  attrs?: string;
  ariaLabel?: string;
}

export function renderBoton(props: BotonProps): string {
  const {
    label,
    variant = 'primary',
    fullWidth = false,
    icon,
    disabled = false,
    attrs = '',
    ariaLabel,
  } = props;

  const classes = [
    'ra-btn',
    variant === 'fab' ? 'ra-fab' : variant === 'primary' ? 'ra-btn-primary' : 'ra-btn-secondary',
    fullWidth ? 'ra-btn-block' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `
    <button
      type="button"
      class="${classes}"
      ${disabled ? 'disabled' : ''}
      ${ariaLabel ? `aria-label="${escapeHtml(ariaLabel)}"` : ''}
      ${attrs}
    >
      ${icon ? renderPixelIcon(icon, 16) : ''}
      <span>${escapeHtml(label)}</span>
    </button>
  `;
}
