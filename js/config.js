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

   ВЫКЛЮЧЕНО, пока бот не создан и не задеплоен.
   Пока enabled: false — запись на сайте работает сразу,
   без подтверждения номера.

   Включать в таком порядке:
     1. создать бота у @BotFather (3 минуты);
     2. задеплоить функцию telegram-bot в Supabase;
     3. вписать токен в секреты Supabase;
     4. прописать webhook;
     5. только потом поставить enabled: true и имя бота.

   Если включить раньше — пациент упрётся в кнопку
   «Открыть Telegram», которая ведёт на несуществующего бота,
   и запись не завершится. */
window.TELEGRAM = {
  bot: 'implantatas_caller_bot',
  enabled: false
};

window.SUPABASE = {
  url: 'https://lpphcqlpvwgeqxtivehm.supabase.co',
  anonKey: 'sb_publishable_OOFk-8byEmoz7_dMTwAHbQ_3XfRsf36'   // ← сюда ключ sb_publishable_...
};
