/* Implantatas — настройки подключения к Supabase.
  https://lpphcqlpvwgeqxtivehm.supabase.co

   Пока url пустой — сайт работает в демо-режиме на localStorage:
   всё открывается, но данные хранятся только в этом браузере.

   anonKey можно держать в открытом коде — доступ ограничивают
   политики RLS из supabase/migrations/001_init.sql.
   service_role key сюда класть НЕЛЬЗЯ ни при каких условиях. */

window.SUPABASE = {
  url: '',        // например: 'https://lpphcqlpvwgeqxtivehm.supabase.co/rest/v1/'
  anonKey: ''     // например: 'sb_secret_s-SxPnli_h283rGjVKKkTg_iEazIti8'
};
