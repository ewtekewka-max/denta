/* Implantatas — подключение к Supabase.

   ЭТОТ ФАЙЛ КЛАДЁТСЯ В ПАПКУ js/ ВМЕСТО СТАРОГО (js/config.js).

   Что заполнить — одна строка:
     anonKey — публичный ключ publishable из Supabase.

   Где взять: Supabase → Project Settings → API Keys → раздел «Publishable key»,
   иконка копирования. Строка начинается на sb_publishable_...
   Вставить ЦЕЛИКОМ между апострофами, без кавычек внутри и без пробелов.

   Публичный ключ безопасно держать в открытом коде: доступ к данным
   ограничивают политики RLS из supabase/migrations/001_init.sql.

   СЕКРЕТНЫЙ ключ (sb_secret_...) сюда не вставлять никогда —
   он обходит все правила доступа, а этот файл отдаётся браузеру.

   Пока anonKey пустой — сайт работает в демо-режиме на localStorage. */

window.SUPABASE = {
  url: 'https://lpphcqlpvwgeqxtivehm.supabase.co',
  anonKey: 'sb_publishable_OOFk-8byEmoz7_dMTwAHbQ_3XfRsf36'   /* ← сюда ключ sb_publishable_... */
};


/* Telegram-бот: имя из @BotFather, без @.

   enabled остаётся false, ПОКА не сделано всё это:
     1. функция telegram-bot задеплоена в Supabase;
     2. секрет TELEGRAM_BOT_TOKEN прописан;
     3. webhook указывает на функцию.

   Если включить раньше — пациент нажмёт «Открыть Telegram»,
   бот промолчит, и панель проверки провисит 5 минут до таймаута. */

window.TELEGRAM = {
  bot: 'implantatas_caller_bot',
  enabled: false   /* ← true только после деплоя и webhook */
};
