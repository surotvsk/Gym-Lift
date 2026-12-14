// ============================================================================
// GymQuest — Edge Function: reminders
// ----------------------------------------------------------------------------
// Sends the water / meal / workout reminders (migration 0012) and the own reminders (0019, text from the member). Called ONLY by the
// database: pg_cron runs reminders_dispatch() every 5 minutes, which POSTs here
// with the header x-gq-reminder: <REMINDER_SECRET>. There is no user JWT, so the
// function is deployed with JWT verification off and checks the shared secret
// itself (constant-time). reminders_due() (service_role only) decides who is due
// and marks it as sent in the same call, so a reminder is never sent twice.
// Notifications are encrypted per device and signed with VAPID like `push`
// (same webpush.ts module, same push-service allow list).
//
// Secrets (function secrets, never in the repo): REMINDER_SECRET (≥ 32 chars; the same
// value is stored in Vault as gq_reminders_secret), VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT (shared with `push`).
//
// Moderator notifications (migration 0023): pg_cron runs mod_dispatch() every minute, which POSTs the
// SAME URL with the SAME secret and the JSON body {"action":"moderation"}. mod_notify_due() (service_role
// only) claims the new pending posts / open reports and returns, per moderator, only COUNTS and the
// devices; this function sends "To moderate: N" (count only, never any content, language per device;
// text in ../push/moderation.ts) over Web Push and, when FCM_SERVICE_ACCOUNT is set, FCM. An empty or
// unknown body keeps the reminders behaviour, so the 5-minute reminders cron is unaffected.
// Deploy: supabase functions deploy reminders --no-verify-jwt
//   (the deploy bundles ../push/webpush.ts, fcm.ts and moderation.ts; `push` itself is not redeployed)
// ============================================================================

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { sendPush, type Vapid } from '../push/webpush.ts';
import { deliverFcmMessages, fcmConfig } from '../push/fcm.ts';
import { moderationFcmMessage, moderationPayload } from '../push/moderation.ts';

const TEXT: Record<string, Record<string, string>> = {
  water: {
    sk: '💧 Čas napiť sa vody', en: '💧 Time to drink some water', es: '💧 Hora de beber agua',
    'pt-BR': '💧 Hora de beber água', fr: '💧 C’est le moment de boire de l’eau', ar: '💧 حان وقت شرب الماء',
  },
  meal: {
    sk: '🍽️ Čas na jedlo', en: '🍽️ Time to eat', es: '🍽️ Hora de comer',
    'pt-BR': '🍽️ Hora de comer', fr: '🍽️ C’est l’heure de manger', ar: '🍽️ حان وقت الأكل',
  },
  workout: {
    sk: '🏋️ Dnes je tréningový deň – poď na to!', en: '🏋️ It’s workout time – let’s go!', es: '🏋️ ¡Hora de entrenar, vamos!',
    'pt-BR': '🏋️ Hora de treinar – bora!', fr: '🏋️ C’est l’heure de l’entraînement – on y va !', ar: '🏋️ حان وقت التمرين – هيا بنا!',
  },
};

// Own reminder text is user content: plain text only (the notification shows it as text, never as HTML),
// control characters removed, at most 60 characters. Never logged.
function cleanText(v: unknown): string {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function allowedEndpoint(endpoint: string): boolean {
  const testPrefix = Deno.env.get('PUSH_TEST_ENDPOINT_PREFIX');
  if (testPrefix && endpoint.startsWith(testPrefix)) return true;
  let u: URL;
  try { u = new URL(endpoint); } catch (_e) { return false; }
  if (u.protocol !== 'https:' || u.port !== '') return false;
  const h = u.hostname.toLowerCase();
  return h === 'fcm.googleapis.com' || h === 'android.googleapis.com'
    || h === 'push.apple.com' || h.endsWith('.push.apple.com')
    || h === 'push.services.mozilla.com' || h.endsWith('.push.services.mozilla.com')
    || h.endsWith('.notify.windows.com');
}

function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const secret = Deno.env.get('REMINDER_SECRET') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const vapid: Vapid = {
    publicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    privateKey: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
    subject: Deno.env.get('VAPID_SUBJECT') ?? '',
  };
  if (secret.length < 32 || !serviceKey || !vapid.publicKey || !vapid.privateKey || !vapid.subject) return json({ error: 'server_not_configured' }, 500);
  if (!sameSecret(req.headers.get('x-gq-reminder') ?? '', secret)) return json({ error: 'unauthorized' }, 401);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);
  const body = await req.json().catch(() => ({}));
  if (body && body.action === 'moderation') return await runModeration(admin, vapid);
  const { data, error } = await admin.rpc('reminders_due');
  if (error) return json({ error: 'db_error' }, 500);
  const targets = Array.isArray(data) ? data.slice(0, 5000) : [];
  let sent = 0, gone = 0, failed = 0, skipped = 0;
  const jobs: Promise<void>[] = [];
  for (const t of targets) {
    const kinds: string[] = Array.isArray(t.kinds) ? t.kinds.filter((k: string) => TEXT[k]) : [];
    const custom: { id: string; text: string }[] = (Array.isArray(t.custom) ? t.custom : []).slice(0, 10)
      .map((c: { id?: unknown; text?: unknown }) => ({ id: String(c?.id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40), text: cleanText(c?.text) }))
      .filter((c: { id: string; text: string }) => c.id && c.text);
    const subs = (Array.isArray(t.subs) ? t.subs : []).slice(0, 10);
    for (const s of subs) {
      if (!allowedEndpoint(s.endpoint)) { skipped++; continue; }
      for (const c of custom) {
        jobs.push((async () => {
          const payload = { type: 'reminder', kind: 'custom', title: 'Gym-Lift', body: c.text, tag: 'gq-reminder-custom-' + c.id };
          try {
            const status = await sendPush(s, payload, vapid, { ttl: 1800, urgency: 'normal', topic: ('remc' + c.id).slice(0, 32) });
            if (status >= 200 && status < 300) sent++;
            else if (status === 404 || status === 410) { gone++; await admin.rpc('push_gone', { p_endpoint: s.endpoint }); }
            else failed++;
          } catch (_e) { failed++; }
        })());
      }
      for (const kind of kinds) {
        jobs.push((async () => {
          const payload = { type: 'reminder', kind, title: 'Gym-Lift', body: (TEXT[kind][s.lang] || TEXT[kind].en), tag: 'gq-reminder-' + kind };
          try {
            const status = await sendPush(s, payload, vapid, { ttl: 1800, urgency: 'normal', topic: 'reminder' + kind });
            if (status >= 200 && status < 300) sent++;
            else if (status === 404 || status === 410) { gone++; await admin.rpc('push_gone', { p_endpoint: s.endpoint }); }
            else failed++;
          } catch (_e) { failed++; }
        })());
      }
    }
  }
  await Promise.all(jobs);
  return json({ users: targets.length, sent, gone, failed, skipped });
});

/* Moderator alert: one count-only notification per moderator device. No content is read or logged. */
async function runModeration(admin: SupabaseClient, vapid: Vapid): Promise<Response> {
  const { data, error } = await admin.rpc('mod_notify_due');
  if (error) return json({ error: 'db_error' }, 500);
  const targets = Array.isArray(data) ? data.slice(0, 50) : [];
  const fcm = fcmConfig((k) => Deno.env.get(k), Deno.env.get('SUPABASE_URL') ?? '');
  let sent = 0, gone = 0, failed = 0, skipped = 0;
  const jobs: Promise<void>[] = [];
  for (const t of targets) {
    const n = Math.floor(Number(t.n) || (Number(t.posts) || 0) + (Number(t.reports) || 0));
    const subs = (Array.isArray(t.subs) ? t.subs : []).slice(0, 10);
    const tokens = (Array.isArray(t.fcm) ? t.fcm : []).slice(0, 10);
    if (!(n > 0)) { skipped += subs.length + tokens.length; continue; }
    for (const s of subs) {
      if (!allowedEndpoint(s.endpoint)) { skipped++; continue; }
      jobs.push((async () => {
        try {
          const status = await sendPush(s, moderationPayload(s.lang, n), vapid, { ttl: 3600, urgency: 'normal', topic: 'gqmod' });
          if (status >= 200 && status < 300) sent++;
          else if (status === 404 || status === 410) { gone++; await admin.rpc('push_gone', { p_endpoint: s.endpoint }); }
          else failed++;
        } catch (_e) { failed++; }
      })());
    }
    if (!tokens.length) continue;
    if (!fcm) { skipped += tokens.length; continue; }
    jobs.push((async () => {
      const r = await deliverFcmMessages(tokens, (lang) => moderationFcmMessage(lang, n), fcm,
        (token) => admin.rpc('push_fcm_gone', { p_token: token }));
      sent += r.sent; gone += r.gone; failed += r.failed;
    })());
  }
  await Promise.all(jobs);
  return json({ moderators: targets.length, sent, gone, failed, skipped });
}

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
}
