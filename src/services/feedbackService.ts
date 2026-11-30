import { APP_CONFIG } from '../config/appConfig';
import { getNowIsoElSalvador } from '../domain/payPeriod';
import type { FeedbackType, PendingFeedbackRecord } from '../domain/types';
import type { IFinanceStore } from '../repositories/interfaces';
import { getDeviceTechnicalInfo } from './gmailAuthService';

export interface FeedbackSubmitInput {
  type: FeedbackType;
  message: string;
  rating: number | null;
  redactedNotice: string | null;
}

export type FeedbackSubmitOutcome =
  | { ok: true; mode: 'sent' | 'queued' | 'shared' | 'copied' }
  | { ok: false; errorMessage: string };

const FEEDBACK_TYPE_LABELS: Record<FeedbackType, string> = {
  error: 'Error',
  idea: 'Idea',
  falta_banco: 'Falta mi banco',
  otro: 'Otro',
};

function buildShareableText(record: PendingFeedbackRecord): string {
  const lines = [
    `Comentarios ${APP_CONFIG.APP_NAME}`,
    `Tipo: ${FEEDBACK_TYPE_LABELS[record.type]}`,
    `Mensaje: ${record.message}`,
  ];
  if (record.rating !== null) {
    lines.push(`Calificación: ${record.rating}/5`);
  }
  if (record.redactedSample) {
    lines.push(`Aviso redactado:\n${record.redactedSample}`);
  }
  lines.push(
    `Dispositivo: ${record.deviceModel} | Android ${record.androidVersion} | App ${record.appVersion} | Idioma ${record.language}`,
  );
  return lines.join('\n');
}

async function postFeedbackRecord(
  endpoint: string,
  record: PendingFeedbackRecord,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: record.type,
        message: record.message,
        rating: record.rating,
        redactedSample: record.redactedSample,
        appVersion: record.appVersion,
        androidVersion: record.androidVersion,
        deviceModel: record.deviceModel,
        language: record.language,
        createdAt: record.createdAt,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/**
 * Envía comentarios al endpoint configurado en APP_CONFIG.FEEDBACK_ENDPOINT.
 * - Solo incluye lo escrito por el usuario y metadatos técnicos del dispositivo.
 * - Si no hay internet, guarda en cola local y reintenta al volver la conexión.
 * - Si el endpoint aún no está configurado, abre el menú de compartir del dispositivo.
 */
export async function submitUserFeedback(
  store: IFinanceStore,
  input: FeedbackSubmitInput,
  fetchFn: typeof fetch = fetch,
): Promise<FeedbackSubmitOutcome> {
  const device = await getDeviceTechnicalInfo();
  const record: PendingFeedbackRecord = {
    id: `fb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    type: input.type,
    message: input.message.trim(),
    rating: input.rating,
    redactedSample: input.redactedNotice?.trim() || null,
    appVersion: device.appVersion,
    androidVersion: device.androidVersion,
    deviceModel: device.deviceModel,
    language: typeof navigator !== 'undefined' ? navigator.language || 'es' : 'es',
    createdAt: getNowIsoElSalvador(),
  };

  const endpoint = APP_CONFIG.FEEDBACK_ENDPOINT.trim();

  if (endpoint) {
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (online) {
      const sent = await postFeedbackRecord(endpoint, record, fetchFn);
      if (sent) {
        return { ok: true, mode: 'sent' };
      }
    }
    await store.savePendingFeedback(record);
    return { ok: true, mode: 'queued' };
  }

  // Fallback cuando FEEDBACK_ENDPOINT todavía no está configurado: menú de compartir
  const text = buildShareableText(record);
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `Comentarios ${APP_CONFIG.APP_NAME}`,
        text,
      });
      return { ok: true, mode: 'shared' };
    } catch {
      // Si el usuario cancela compartir o falla, intentar portapapeles
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, mode: 'copied' };
    } catch {
      // Continuar
    }
  }

  // Último respaldo local en cola
  await store.savePendingFeedback(record);
  return { ok: true, mode: 'queued' };
}

/**
 * Reintenta automáticamente el envío de comentarios guardados en cola local
 * cuando hay conexión y el endpoint está configurado.
 */
export async function flushPendingFeedback(
  store: IFinanceStore,
  fetchFn: typeof fetch = fetch,
): Promise<number> {
  const endpoint = APP_CONFIG.FEEDBACK_ENDPOINT.trim();
  if (!endpoint) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;

  const pending = await store.listPendingFeedback();
  let sentCount = 0;

  for (const item of pending) {
    const ok = await postFeedbackRecord(endpoint, item, fetchFn);
    if (ok) {
      await store.deletePendingFeedback(item.id);
      sentCount++;
    }
  }
  return sentCount;
}
