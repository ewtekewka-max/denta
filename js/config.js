/* Implantatas — подключение к Supabase.

   Заполнять нужно ДВЕ строки ниже, значения — между кавычками:

     url      — Project URL проекта
     anonKey  — публичный ключ publishable

   Где взять: Supabase → Project Settings → API Keys.
   В разделе «Publishable key» нажмите иконку копирования
   и вставьте строку целиком, без кавычек внутри.

   Публичный ключ безопасно держать в открытом коде:
   доступ к данным ограничивают политики RLS
   из supabase/migrations/001_init.sql.

   Секретный ключ (secret key) сюда не вставлять никогда —
   он обходит все правила доступа, а этот файл отдаётся браузеру.

   Пока anonKey пустой — сайт работает в демо-режиме
   на localStorage этого браузера. */

/* Telegram-бот: имя из @BotFather, без @.
   Нужно для подтверждения номера при записи. */
window.TELEGRAM = {
  bot: 'implantatas_caller_bot',
  enabled: true
};

window.SUPABASE = {
  url: 'https://lpphcqlpvwgeqxtivehm.supabase.co',
  anonKey: 'sb_publishable_OOFk-8byEmoz7_dMTwAHbQ_3XfRsf36'   // ← сюда ключ sb_publishable_...
};
