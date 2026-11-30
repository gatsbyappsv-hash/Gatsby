const SITE_URL = 'https://gatsbyappsv-hash.github.io/Gatsby/';

export const APP_CONFIG = {
  APP_NAME: 'Gatsby',
  APP_ID: 'sv.personal.nombreapp',
  APP_VERSION: '1.3.0',
  APP_VERSION_CODE: 8,
  CONTACT_EMAIL: 'gatsby.app.sv@gmail.com',
  /**
   * URL base única del sitio oficial en GitHub Pages.
   * Todas las demás URLs públicas se derivan de esta constante.
   */
  SITE_URL,
  DOWNLOAD_PAGE_URL: SITE_URL,
  PRIVACY_URL: `${SITE_URL}privacidad.html`,
  UPDATE_MANIFEST_URL: `${SITE_URL}version.json`,
  UPDATE_CHECK_INTERVAL_MS: 6 * 60 * 60 * 1000, // 6 horas
  // Dejar vacío hasta configurar el servidor de comentarios; si está vacío usa compartir como respaldo
  FEEDBACK_ENDPOINT: '',
  SYNC_INTERVAL_MINUTES: 20,
  DEFAULT_CURRENCY: 'USD' as const,
  DEFAULT_DATE_FORMAT: 'DD/MM/AAAA' as const,
  DEFAULT_TIMEZONE: 'America/El_Salvador' as const,
  DEFAULT_PAYDAY_START_1: 1,
  DEFAULT_PAYDAY_START_2: 16,
  MAX_EMAIL_ACCOUNTS: 3,
  BACKUP_REMINDER_DAYS: 7,
  SCHEMA_VERSION: 3,
  /** Tiempo en segundo plano antes de exigir PIN/huella al volver (30 s). */
  BACKGROUND_LOCK_TIMEOUT_MS: 30_000,
  /** Tiempo sin interacción con la app abierta antes del aviso de expiración (30 s). */
  INACTIVITY_TIMEOUT_MS: 30_000,
  /** Duración de la cuenta regresiva en el aviso de inactividad (30 s). */
  INACTIVITY_COUNTDOWN_MS: 30_000,
  /** Ventana para confirmar salida con un segundo gesto atrás en la raíz (2 s). */
  BACK_EXIT_CONFIRM_MS: 2_000,
} as const;
