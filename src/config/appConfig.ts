const SITE_URL = 'https://gatsbyappsv-hash.github.io/Gatsby/';

export const APP_CONFIG = {
  APP_NAME: 'Gatsby',
  APP_ID: 'sv.personal.nombreapp',
  APP_VERSION: '1.2.0',
  APP_VERSION_CODE: 7,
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
} as const;
