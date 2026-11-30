export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function renderBlockProgress(
  percent: number,
  alertLevel: 'ok' | 'warning_80' | 'exceeded_100' = 'ok',
): string {
  const clamped = Math.max(0, Math.min(100, percent));
  const filledBlocks = Math.round((clamped / 100) * 20);
  const cls =
    alertLevel === 'exceeded_100'
      ? 'w98-progress is-danger'
      : alertLevel === 'warning_80'
        ? 'w98-progress is-warn'
        : 'w98-progress';

  let blocks = '';
  for (let i = 0; i < 20; i++) {
    blocks += `<div class="w98-progress-block${i < filledBlocks ? ' is-filled' : ''}"></div>`;
  }
  return `<div class="${cls}" role="progressbar" aria-valuenow="${clamped}" aria-valuemin="0" aria-valuemax="100">${blocks}</div>`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
