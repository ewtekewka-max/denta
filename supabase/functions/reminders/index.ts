// ============================================================
//  Implantatas — рассылка напоминаний
//  Supabase Edge Function (Deno)
//
//  Вызывать по расписанию, например каждые 5 минут:
//    Supabase → Edge Functions → reminders → Schedules → */5 * * * *
//
//  Или из pg_cron:
//    select cron.schedule('reminders', '*/5 * * * *', $$
//      select net.http_post(
//        url := 'https://<project>.supabase.co/functions/v1/reminders',
//        headers := jsonb_build_object(
//          'Authorization', 'Bearer <service_role_key>',
//          'Content-Type', 'application/json'),
//        body := '{}'::jsonb);
//    $$);
// ============================================================

const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
const SUPA = Deno.env.get('SUPABASE_URL') || '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const TG = `https://api.telegram.org/bot${TOKEN}`;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function db(path: string, init: RequestInit = {}) {
  return fetch(`${SUPA}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE,
      Authorization: `Bearer ${SERVICE}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(init.headers || {})
    }
  });
}

async function sendMessage(chatId: number, text: string, extra: Record<string, unknown> = {}) {
  const res = await fetch(`${TG}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...extra
    })
  });
  return await res.json();
}

/* кнопка «Управлять записью» со ссылкой на my.html */
function manageKeyboard(token: string | null) {
  if (!token) return undefined;
  const site = Deno.env.get('PUBLIC_SITE_URL') || '';
  if (!site) return undefined;
  return {
    inline_keyboard: [[
      { text: 'Открыть запись', url: `${site}/my.html?t=${token}` }
    ]]
  };
}

async function mark(id: string, status: string, error: string | null = null) {
  await db(`notifications?id=eq.${id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status,
      error,
      sent_at: status === 'sent' ? new Date().toISOString() : null
    })
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  // запуск вручную из браузера админа — только с ключом сервиса
  const auth = req.headers.get('Authorization') || '';
  if (!auth.includes(SERVICE.slice(0, 20))) {
    return new Response(JSON.stringify({ error: 'forbidden' }), {
      status: 403, headers: { 'Content-Type': 'application/json', ...CORS }
    });
  }

  let processed = 0, sent = 0, failed = 0;

  try {
    const res = await db('rpc/due_notifications', {
      method: 'POST',
      body: JSON.stringify({ p_limit: 40 })
    });
    const list = await res.json();

    if (!Array.isArray(list)) {
      return new Response(JSON.stringify({ error: 'rpc failed', list }), {
        status: 500, headers: { 'Content-Type': 'application/json', ...CORS }
      });
    }

    for (const n of list) {
      processed++;

      // приём отменён — не беспокоим
      if (n.appointment_id) {
        const ar = await db(`appointments?id=eq.${n.appointment_id}&select=status,public_token,date`);
        const appt = (await ar.json())?.[0];
        if (appt && (appt.status === 'cancel' || new Date(appt.date) < new Date(Date.now() - 86400000))) {
          await mark(n.id, 'skipped');
          continue;
        }
      }

      try {
        const r = await sendMessage(n.recipient_tg, n.text, {
          reply_markup: n.kind === 'patient_new' ? manageKeyboard(null) : undefined
        });

        if (r && r.ok) {
          await mark(n.id, 'sent');
          sent++;
        } else {
          // 403 — человек заблокировал бота, повторять бессмысленно
          const desc = r?.description || 'unknown';
          await mark(n.id, desc.includes('blocked') || desc.includes('chat not found') ? 'failed' : 'pending',
                     desc);
          failed++;
        }
      } catch (e) {
        await mark(n.id, 'pending', String(e));
        failed++;
      }

      // мягкий лимит Telegram — 30 сообщений в секунду
      await new Promise(r => setTimeout(r, 60));
    }
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { 'Content-Type': 'application/json', ...CORS }
    });
  }

  return new Response(
    JSON.stringify({ ok: true, processed, sent, failed }),
    { headers: { 'Content-Type': 'application/json', ...CORS } }
  );
});
