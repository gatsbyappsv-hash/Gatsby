import { defineConfig, type Plugin } from 'vite';
import { APP_CONFIG } from './src/config/appConfig';

/**
 * Inyecta APP_CONFIG.APP_NAME en index.html y genera manifest.webmanifest
 * desde el único archivo de configuración (src/config/appConfig.ts).
 */
function appBrandingPlugin(): Plugin {
  const manifestJson = JSON.stringify(
    {
      name: APP_CONFIG.APP_NAME,
      short_name: APP_CONFIG.APP_NAME,
      start_url: './',
      display: 'standalone',
      background_color: '#F0F0F0',
      theme_color: '#2F5BEA',
      icons: [
        { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: './icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    },
    null,
    2,
  );

  return {
    name: 'app-branding-plugin',
    transformIndexHtml(html) {
      return html.replace(/%APP_NAME%/g, APP_CONFIG.APP_NAME);
    },
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_req, res) => {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.end(manifestJson);
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: manifestJson,
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [appBrandingPlugin()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    target: 'es2022',
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
