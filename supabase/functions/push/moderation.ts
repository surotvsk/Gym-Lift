// ============================================================================
// GymQuest — moderator notification text (migration 0023), dependency-free.
// ----------------------------------------------------------------------------
// The `reminders` function sends one notification per moderator per minute tick when new posts or
// reports wait for moderation. The text is a COUNT ONLY (never a username, caption, comment or
// message excerpt), in the language of the device. The wording is count-neutral ("To moderate: 3"),
// so no plural rules are needed in any of the six languages. Imported directly by Node tests
// (tests/social/push-moderation.js), like webpush.ts.
// ============================================================================

export const MOD_TEXT: Record<string, string> = {
  sk: 'Na moderovanie čaká: {n}',
  en: 'To moderate: {n}',
  es: 'Por moderar: {n}',
  'pt-BR': 'Para moderar: {n}',
  fr: 'À modérer : {n}',
  ar: 'بانتظار الإشراف: {n}',
};

export const MOD_TAG = 'gq-moderation';
const TITLE = 'Gym-Lift';

/* Unknown language → English. n is clamped to a non-negative integer. */
export function moderationBody(lang: string, n: number): string {
  const count = Number.isFinite(Number(n)) ? Math.max(0, Math.floor(Number(n))) : 0;
  return (MOD_TEXT[lang] || MOD_TEXT.en).replace('{n}', String(count));
}

/* Web Push payload (the service worker shows title/body under the fixed tag, which replaces the previous one). */
export function moderationPayload(lang: string, n: number) {
  return { type: 'moderation', title: TITLE, body: moderationBody(lang, n), tag: MOD_TAG };
}

/* Android (FCM) message fields for deliverFcmMessages(): data values are strings, one notification is kept per phone. */
export function moderationFcmMessage(lang: string, n: number) {
  return {
    title: TITLE,
    body: moderationBody(lang, n),
    data: { type: 'moderation' },
    collapse_key: MOD_TAG,
    tag: MOD_TAG,
    channel_id: 'moderation',
    ttl: '3600s',
    icon: 'ic_stat_gq',
  };
}
