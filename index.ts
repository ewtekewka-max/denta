// ============================================================
//  Implantatas — Telegram-бот подтверждения номера
//  Supabase Edge Function (Deno)
//
//  Что делает:
//   • /start <код>  — пациент подтверждает номер через «Поделиться номером»
//   • /start <код>  — сотрудник привязывает чат для уведомлений
//   • /stop         — отключает уведомления
//
//  Секреты (Supabase → Edge Functions → Secrets):
//    TELEGRAM_BOT_TOKEN         — токен из @BotFather
//    SUPABASE_URL               — есть по умолчанию
//    SUPABASE_SERVICE_ROLE_KEY  — есть по умолчанию
// ============================================================

const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') || '9141697698:AAFXsifOlpSU8_8jCXu901dW98UjpKKQYWQ';
const SUPA = Deno.env.get('SUPABASE_URL') || 'https://lpphcqlpvwgeqxtivehm.supabase.co';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || 'sb_publishable_OOFk-8byEmoz7_dMTwAHbQ_3XfRsf36';

const TG = `https://api.telegram.org/bot${TOKEN}`;

/* ---------- вспомогательное ---------- */

async function tg(method: string, body: unknown) {
  const res = await fetch(`${TG}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return await res.json();
}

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

const digits = (s: string) => String(s || '').replace(/\D/g, '');
const tail9 = (s: string) => digits(s).slice(-9);

function normalizePhone(raw: string) {
  let d = digits(raw);
  if (d.length === 9) d = '996' + d;
  if (d.startsWith('0') && d.length === 10) d = '996' + d.slice(1);
  return d;
}

async function say(chatId: number, text: string, extra: Record<string, unknown> = {}) {
  return tg('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra
  });
}

/* ---------- обработка /start ---------- */

async function handleStart(chatId: number, payload: string, from: any) {
  const code = payload.trim().toUpperCase();

  if (!code) {
    await say(chatId,
      '<b>Implantatas</b>\n\n' +
      'Этот бот подтверждает номер телефона при записи на приём ' +
      'и присылает напоминания.\n\n' +
      'Чтобы подтвердить номер, запишитесь на сайте — бот пришлёт ссылку.');
    return;
  }

  /* сотрудник привязывает чат для уведомлений */
  const staffRes = await db(`staff_tg_links?code=eq.${encodeURIComponent(code)}&select=*`);
  const staffRows = await staffRes.json();

  if (Array.isArray(staffRows) && staffRows.length && !staffRows[0].used_at) {
    await db(`staff_tg_links?code=eq.${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify({ used_at: new Date().toISOString() })
    });
    await db(`staff?user_id=eq.${staffRows[0].staff_user}`, {
      method: 'PATCH',
      body: JSON.stringify({ telegram_chat_id: chatId })
    });

    await say(chatId,
      '✅ <b>Готово.</b> Уведомления подключены к этому чату.\n\n' +
      'Вы будете получать:\n' +
      '• новую запись — сразу;\n' +
      '• напоминание за день до приёма;\n' +
      '• напоминание за час.\n\n' +
      'Отключить: /stop');
    return;
  }

  /* пациент подтверждает номер */
  const verRes = await db(`phone_verifications?code=eq.${encodeURIComponent(code)}&select=*`);
  const verRows = await verRes.json();

  if (!Array.isArray(verRows) || !verRows.length) {
    await say(chatId, 'Код не найден. Вернитесь на сайт и начните запись заново.');
    return;
  }

  const v = verRows[0];

  if (v.status === 'verified') {
    await say(chatId, '✅ Этот номер уже подтверждён. Можно возвращаться на сайт.');
    return;
  }

  if (new Date(v.expires_at).getTime() < Date.now()) {
    await say(chatId, 'Срок кода истёк. Начните запись на сайте заново.');
    return;
  }

  await tg('sendMessage', {
    chat_id: chatId,
    text: 'Подтвердите номер <b>' + v.phone + '</b>.\n\n' +
          'Нажмите кнопку ниже — Telegram передаст номер, ничего вводить не нужно.',
    parse_mode: 'HTML',
    reply_markup: {
      keyboard: [[{ text: '📱 Поделиться номером', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true
    }
  });
}

/* ---------- получение контакта ---------- */

async function handleContact(chatId: number, contact: any, from: any) {
  // защита: принимаем только собственный контакт отправителя
  if (contact.user_id && from.id && contact.user_id !== from.id) {
    await say(chatId, 'Можно отправить только свой номер. Нажмите кнопку ещё раз.');
    return;
  }

  const incoming = tail9(contact.phone_number);

  const res = await db(
    `phone_verifications?status=eq.pending&order=created_at.desc&select=*`
  );
  const rows = await res.json();

  const match = (Array.isArray(rows) ? rows : []).find(
    (r: any) => tail9(r.phone) === incoming
  );

  if (!match) {
    await say(chatId,
      'Этот номер не совпадает с тем, что указан при записи.\n\n' +
      'Вернитесь на сайт и проверьте номер, либо начните запись заново.',
      { reply_markup: { remove_keyboard: true } });
    return;
  }

  if (new Date(match.expires_at).getTime() < Date.now()) {
    await say(chatId, 'Срок проверки истёк. Начните запись на сайте заново.',
      { reply_markup: { remove_keyboard: true } });
    return;
  }

  await db(`phone_verifications?id=eq.${match.id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'verified',
      chat_id: chatId,
      tg_username: from.username || null,
      verified_at: new Date().toISOString()
    })
  });

  await say(chatId,
    '✅ <b>Номер подтверждён.</b>\n\n' +
    'Возвращайтесь на сайт — запись завершится автоматически.\n\n' +
    'Сюда придёт подтверждение записи и напоминание за день до приёма.',
    { reply_markup: { remove_keyboard: true } });
}

/* ---------- /stop ---------- */

async function handleStop(chatId: number) {
  await db(`staff?telegram_chat_id=eq.${chatId}`, {
    method: 'PATCH',
    body: JSON.stringify({ telegram_chat_id: null })
  });
  await say(chatId, 'Уведомления отключены. Включить снова: /start');
}

/* ---------- точка входа ---------- */

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Implantatas bot is running', { status: 200 });
  }

  let update: any;
  try {
    update = await req.json();
  } catch {
    return new Response('bad json', { status: 400 });
  }

  const msg = update.message || update.edited_message;
  if (!msg || !msg.chat) return new Response('ok');

  const chatId = msg.chat.id;
  const from = msg.from || {};

  try {
    if (msg.contact) {
      await handleContact(chatId, msg.contact, from);
    } else if (typeof msg.text === 'string') {
      const text = msg.text.trim();

      if (text.startsWith('/start')) {
        const payload = text.split(/\s+/)[1] || '';
        await handleStart(chatId, payload, from);
      } else if (text.startsWith('/stop')) {
        await handleStop(chatId);
      } else {
        await say(chatId,
          'Я присылаю напоминания о приёмах в клинике Implantatas.\n\n' +
          'Записаться: сайт клиники. Отписаться: /stop');
      }
    }
  } catch (e) {
    console.error('bot error', e);
  }

  // Telegram ждёт 200, иначе повторяет запрос
  return new Response('ok', { status: 200 });
});
