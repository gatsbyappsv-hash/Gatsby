export interface BarraProps {
  percent: number;
  exceeded?: boolean;
}

export function renderBarra(props: BarraProps): string {
  const clamped = Math.max(0, Math.min(100, Math.round(props.percent)));
  const exceeded = Boolean(props.exceeded);

  return `
    <div
      class="ra-bar"
      role="progressbar"
      aria-valuenow="${clamped}"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <div class="ra-bar-fill${exceeded ? ' is-exceeded' : ''}" style="width:${clamped}%"></div>
    </div>
  `;
}
