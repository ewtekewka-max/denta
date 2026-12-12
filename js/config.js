/* Implantatas — настройки подключения к Supabase.
   Вставьте значения из панели Supabase → Settings → API.

   Пока url пустой — сайт работает в демо-режиме на localStorage:
   всё открывается, но данные хранятся только в этом браузере.

   anonKey можно держать в открытом коде — доступ ограничивают
   политики RLS из supabase/migrations/001_init.sql.
   service_role key сюда класть НЕЛЬЗЯ ни при каких условиях. */

window.SUPABASE = {
  url: '',        // например: 'https://abcdefghijkl.supabase.co'
  anonKey: ''     // например: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
};
