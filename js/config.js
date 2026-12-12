/* Implantatas — настройки подключения к Supabase.
   Вставьте значения из панели Supabase → Settings → API.

   Пока url пустой — сайт работает в демо-режиме на localStorage:
   всё открывается, но данные хранятся только в этом браузере.

   anonKey можно держать в открытом коде — доступ ограничивают
   политики RLS из supabase/migrations/001_init.sql.
   service_role key сюда класть НЕЛЬЗЯ ни при каких условиях. */

window.SUPABASE = {
  url: 'https://lpphcqlpvwgeqxtivehm.supabase.co',        // например: 'https://lpphcqlpvwgeqxtivehm.supabase.co'
  anonKey: 'sb_publishable_OOFk-8byEmoz7_dMTwAHbQ_3XfRsf36'     // например: 'sb_publishable_OOFk-8byEmoz7_dMTwAHbQ_3XfRsf36'
};
