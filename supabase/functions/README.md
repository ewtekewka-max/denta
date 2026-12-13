# Подключение Telegram: бот и напоминания

Пошагово, от создания бота до первого уведомления.
Всё бесплатно, кроме времени.

---

## 1. Создать бота

1. Откройте Telegram, найдите **@BotFather**.
2. Отправьте `/newbot`.
3. Имя для людей, например: `Implantatas`
4. Адрес бота, должен заканчиваться на `bot`: `ImplantatasBot`
5. BotFather выдаст строку вида:

```
7123456789:AAH4kQ9xLmN2pR8sT1uV3wX5yZ7aB9cD0e
```

Это токен. Никому не пересылайте: с ним можно писать от имени бота.

6. Сразу настройте:
   - `/setdescription` — «Подтверждение записи и напоминания о приёмах»
   - `/setcommands` — вставьте две строки:
     ```
     start - Подтвердить номер или подключить уведомления
     stop - Отключить уведомления
     ```

---

## 2. Прописать имя бота на сайте

Файл `js/config.js`:

```js
window.TELEGRAM = {
  bot: 'ImplantatasBot',   // без @
  enabled: true
};
```

Если `enabled: false` — подтверждения номера не будет, запись пойдёт как раньше.
Так удобно на время отладки.

---

## 3. Деплой функций в Supabase

Нужен Supabase CLI на компьютере:

```bash
npm install -g supabase
supabase login
supabase link --project-ref lpphcqlpvwgeqxtivehm
```

Затем из папки проекта:

```bash
supabase functions deploy telegram-bot --no-verify-jwt
supabase functions deploy reminders
```

`--no-verify-jwt` для бота обязателен: Telegram не умеет присылать ключ Supabase.

Секреты:

```bash
supabase secrets set TELEGRAM_BOT_TOKEN=7123456789:AAH4kQ9x...
supabase secrets set PUBLIC_SITE_URL=https://denta-seven.vercel.app
```

`SUPABASE_URL` и `SUPABASE_SERVICE_ROLE_KEY` Supabase подставляет сам.

---

## 4. Привязать webhook

Telegram должен знать, куда отправлять сообщения:

```
https://api.telegram.org/bot<ТОКЕН>/setWebhook?url=https://lpphcqlpvwgeqxtivehm.supabase.co/functions/v1/telegram-bot
```

Вставьте в адресную строку браузера, заменив `<ТОКЕН>`.
Ответ должен быть `{"ok":true,"result":true,"description":"Webhook was set"}`.

Проверка: `https://api.telegram.org/bot<ТОКЕН>/getWebhookInfo`

---

## 5. Расписание напоминаний

Supabase → **Edge Functions → reminders → Schedules → Add schedule**:

```
*/5 * * * *
```

Это «каждые 5 минут». Функция сама решит, что пора отправить:
уведомление о новой записи уходит сразу, за день и за час — по расписанию из базы.

Альтернатива через pg_cron, если Schedules недоступны:

```sql
select cron.schedule('implantatas-reminders', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://lpphcqlpvwgeqxtivehm.supabase.co/functions/v1/reminders',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ВАШ_SERVICE_ROLE_KEY',
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb
  );
$$);
```

---

## 6. Подключить врача к уведомлениям

1. Войдите в кабинет: `cabinet.html`
2. Вкладка **График**
3. Кнопка **Подключить Telegram** — появится код и ссылка
4. Нажмите ссылку, в боте нажмите **Старт**

Чат привяжется, врачу начнут приходить уведомления.
Отключить: `/stop` в боте.

---

## 7. Как пациент подтверждает номер

1. Заполняет форму, выбирает время.
2. Нажимает «Отправить заявку».
3. Сайт создаёт код и показывает кнопку **Открыть Telegram**.
4. Пациент открывает бота, жмёт **Поделиться номером**.
5. Бот сверяет номер с тем, что указан при записи.
6. Сайт сам замечает подтверждение (опрос раз в 3 секунды) и создаёт запись.

Пароля нет, SMS нет, денег нет. Номер подтверждает сам Telegram —
подделать чужой номер нельзя, бот принимает только контакт отправителя.

---

## Что приходит врачу

| Когда | Текст |
|---|---|
| Сразу | `Новая запись: Айгуль К., 15.12.2026 в 10:30 · Имплантация · тел. +996…` |
| За день | `Завтра приём: Айгуль К., 15.12.2026 в 10:30 · Имплантация` |
| За час | `Через час: Айгуль К., 15.12.2026 в 10:30 · Имплантация` |

Пациенту — подтверждение сразу после записи и напоминание за день.

Если запись отменили — все ожидающие напоминания помечаются `skipped`
и не отправляются.

---

## Проверка, что всё работает

```sql
-- что стоит в очереди
select kind, status, scheduled_at, text
from public.notifications
order by created_at desc
limit 10;

-- что уже ушло
select kind, count(*) from public.notifications
where status = 'sent' group by kind;
```

Если в очереди пусто при новой записи — не сработал триггер:
проверьте, что миграция `003_telegram.sql` выполнена без ошибок,
и что у врача заполнен `telegram_chat_id`:

```sql
select u.email, s.role, s.telegram_chat_id
from public.staff s join auth.users u on u.id = s.user_id;
```

Если `telegram_chat_id` пустой — врач не нажал «Старт» в боте,
либо ссылка из кабинета открыта не тем человеком.

---

## Частые ошибки

**`{"ok":false,"description":"Unauthorized"}` при отправке**
Токен неверный или содержит лишний пробел. Перевыпустите через `/revoke` у BotFather.

**Бот молчит после `/start`**
Webhook не установлен. Проверьте `getWebhookInfo`, поле `last_error_message`.

**`chat not found`**
Человек ни разу не писал боту. Telegram запрещает писать первым.

**`403 Forbidden: bot was blocked by the user`**
Человек заблокировал бота. Функция помечает уведомление `failed` и не повторяет.

**`relation "phone_verifications" does not exist`**
Не выполнена миграция `003_telegram.sql`.
