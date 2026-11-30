# Gatsby — Finanzas Personales 100 % Locales / 100% Local Personal Finance

[Español](#español) · [English](#english) · [Sitio oficial / Official Website](https://gatsbyappsv-hash.github.io/Gatsby/)

---

## Español

**Gatsby** es una aplicación personal de finanzas para Android con estética pixel art **Retro azul**. Todo el almacenamiento y el procesamiento ocurren **100 % localmente** en tu teléfono (IndexedDB / Dexie): tus movimientos, tarjetas, cuentas, presupuesto, metas, plantillas y correos bancarios **nunca salen de tu dispositivo**.

### Características principales
- **Lectura local de correos bancarios (solo lectura):** conecta hasta 3 cuentas de Gmail con permiso `gmail.readonly`. Sin límite de tarjetas ni de bancos.
- **Modo Enséñame y reglas de ignorado:** aprende formatos nuevos de bancos en tu teléfono y oculta promociones o avisos de inicio de sesión solo dentro de Gatsby (nunca borra ni modifica nada en tu Gmail).
- **Periodos configurables:** Quincenal (días de inicio editables, con longitud real de febrero de 28/29 días y meses de 30/31 días) o Mensual.
- **Dashboard pixel art deslizable:** carrusel horizontal nativo de 6 gráficas (gasto diario, categorías, ingresos/gastos/ahorro, tendencia, top 5 comercios y gasto por tarjeta).
- **Idiomas:** Español, English y Automático (idioma del teléfono), con cambio instantáneo.
- **Privacidad y actualizaciones:** sin servidores propios ni IA externa; las actualizaciones consultan el manifiesto público HTTPS en el sitio oficial con verificación SHA-256 sin enviar datos personales.

### Comandos
```bash
npm install
npm run dev        # Vista previa local en http://127.0.0.1:5173
npm test           # Pruebas automáticas (Vitest)
npm run icons      # Regenera todos los íconos pixel art (Android, web y docs/)
npm run cap:sync   # Build web + sync Android
npm run release    # Genera APK firmado en docs/, actualiza version.json y sitio ES/EN
npm run check:push # Verifica que no haya secretos ni rutas personales antes de hacer push
```

### Sitio oficial y contacto
- Sitio oficial y descarga: https://gatsbyappsv-hash.github.io/Gatsby/
- Política de privacidad: https://gatsbyappsv-hash.github.io/Gatsby/privacidad.html
- Contacto: gatsby.app.sv@gmail.com

### Arte de mascotas
La mascota **Michito** (gato original y sus variantes de color) es arte pixel art 100 % original dibujado en código SVG (`src/ui/components/Michito.ts` y `src/domain/pets.ts`), sin recursos externos con derechos de terceros.

---

## English

**Gatsby** is a personal finance app for Android with a **Retro Blue** pixel-art aesthetic. All storage and processing happen **100% locally** on your phone (IndexedDB / Dexie): your transactions, cards, accounts, budget, goals, learned templates, and bank emails **never leave your device**.

### Key features
- **100% local bank email parsing (read-only):** connect up to 3 Gmail accounts with `gmail.readonly`. Unlimited cards and banks.
- **Teach Me mode & ignore rules:** teach Gatsby new bank formats locally and hide promos or sign-in alerts inside Gatsby only (never deletes or modifies anything in Gmail).
- **Configurable periods:** Biweekly (custom start days, handling real month lengths including 28/29-day February and 30/31-day months) or Monthly.
- **Swipeable pixel-art Dashboard:** native horizontal 6-chart carousel (daily spend, categories, income/expenses/savings, multi-period trend, top 5 merchants, and spend by card).
- **Bilingual UI:** Spanish, English, and Automatic (device language) with instant switching.
- **Privacy & updates:** zero custom servers or external AI; update checks read the public HTTPS manifest on the official website with SHA-256 verification and send no personal data.

### Commands
```bash
npm install
npm run dev        # Local preview at http://127.0.0.1:5173
npm test           # Run automated tests (Vitest)
npm run icons      # Regenerate all pixel-art icons (Android, web & docs/)
npm run cap:sync   # Web build + Android sync
npm run release    # Build signed APK into docs/, update version.json & ES/EN site
npm run check:push # Verify no secrets or personal paths exist before pushing
```

### Official website & contact
- Official website & download: https://gatsbyappsv-hash.github.io/Gatsby/en/
- Privacy policy: https://gatsbyappsv-hash.github.io/Gatsby/en/privacidad.html
- Contact: gatsby.app.sv@gmail.com
