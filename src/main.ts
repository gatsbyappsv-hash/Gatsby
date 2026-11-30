import '@fontsource/pixelify-sans/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-600.css';
import './styles/tokens.css';
import './styles/retroAzul.css';
import { DexieFinanceStore } from './repositories/dexie/DexieFinanceStore';
import { RetroAzulApp } from './ui/shell';

async function bootstrap(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) {
    return;
  }

  if (import.meta.env.DEV && window.location.search.includes('digitsPreview=1')) {
    const { renderPixelDigitsSvg, renderTarjetaPixel } = await import('./ui/components/index');
    root.innerHTML = `
      <div class="ra-app">
        <header class="ra-topbar">
          <div class="ra-topbar-left">
            <h1 class="ra-topbar-title">Prueba dígitos 5x7</h1>
          </div>
          <span class="ra-topbar-brand">GATSBY</span>
        </header>
        <main class="ra-main">
          <div class="ra-card">
            <div class="ra-section-label">0123456789 (18 px · 1 px espacio)</div>
            <div>${renderPixelDigitsSvg('0123456789', { height: 18, color: '#111111' })}</div>
            <div class="ra-section-label">5885 8558 (18 px · 5 vs 8)</div>
            <div>${renderPixelDigitsSvg('5885 8558', { height: 18, color: '#111111' })}</div>
            <div class="ra-section-label">Mínimo 14 px · $1,250.58</div>
            <div>${renderPixelDigitsSvg('$1,250.58', { height: 14, color: '#0070D2' })}</div>
          </div>
          ${renderTarjetaPixel({
            displayName: 'Ejemplo 5885',
            bankLabel: 'BAC Credomatic',
            last4: '5885',
            network: 'mastercard',
            styleId: 'azul',
          })}
          ${renderTarjetaPixel({
            displayName: 'Ejemplo 8558',
            bankLabel: 'Banco Cuscatlán',
            last4: '8558',
            network: 'visa',
            styleId: 'negro',
          })}
        </main>
      </div>
    `;
    return;
  }

  const store = new DexieFinanceStore();
  const app = new RetroAzulApp(root, store);
  await app.start();
}

void bootstrap();
