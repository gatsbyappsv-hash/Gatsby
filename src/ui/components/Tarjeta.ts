import { escapeHtml } from '../dom';

export interface TarjetaProps {
  title?: string;
  eyebrow?: string;
  content: string;
  className?: string;
  attrs?: string;
}

export function renderTarjeta(props: TarjetaProps): string {
  const { title, eyebrow, content, className = '', attrs = '' } = props;
  const cls = ['ra-card', className].filter(Boolean).join(' ');

  return `
    <section class="${cls}" ${attrs}>
      ${eyebrow ? `<div class="ra-card-eyebrow">${escapeHtml(eyebrow)}</div>` : ''}
      ${title ? `<h2 class="ra-card-title">${escapeHtml(title)}</h2>` : ''}
      ${content}
    </section>
  `;
}
