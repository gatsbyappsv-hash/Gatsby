export interface PanelHundidoProps {
  content: string;
  white?: boolean;
  className?: string;
  attrs?: string;
}

export function renderPanelHundido(props: PanelHundidoProps): string {
  const { content, white = false, className = '', attrs = '' } = props;
  const cls = ['ra-sunken', white ? 'ra-sunken-white' : '', className].filter(Boolean).join(' ');
  return `<div class="${cls}" ${attrs}>${content}</div>`;
}
