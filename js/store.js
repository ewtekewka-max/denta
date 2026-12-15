/* Implantatas — слой данных.
   Два режима:
   • cloud  — если в js/config.js указаны url и anonKey (Supabase);
   • local  — иначе, данные в localStorage браузера (демо).
   Интерфейс одинаковый, страницы про режим ничего не знают. */
const AKTISH = (() => {
  const VERSION = '2026-12-12';

  /* Ключи могут прийти с пробелами, кавычками или лишним слэшем — чистим */
  function cleanUrl(v) {
    let s = String(v == null ? '' : v).trim().replace(/^['"]+|['"]+$/g, '').trim();
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    s = s.replace(/\/+$/, '');
    s = s.replace(/\/(rest|auth)\/v1$/i, '');
    return s;
  }
  function cleanKey(v) {
    return String(v == null ? '' : v).trim().replace(/^['"]+|['"]+$/g, '').trim();
  }

  /* Секретный ключ Supabase обходит все правила доступа — в браузер его нельзя.
     Ловим и отказываемся работать, чтобы утечка не превратилась в дыру. */
  function isSecretKey(k) {
    if (!k) return false;
    if (/^sb_secret_/i.test(k)) return true;
    if (/^eyJ/.test(k)) {
      try {
        const part = k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(atob(part));
        if (payload && payload.role === 'service_role') return true;
      } catch (e) {}
    }
    return false;
  }

  const RAW = window.SUPABASE || {};
  const URL_CLEAN = cleanUrl(RAW.url);
  const KEY_CLEAN = cleanKey(RAW.anonKey);
  const SECRET_KEY = isSecretKey(KEY_CLEAN);
  const CLOUD = !!(URL_CLEAN && KEY_CLEAN && KEY_CLEAN.length >= 20 && !SECRET_KEY);
  const API = CLOUD ? URL_CLEAN : '';

  /* Почему не облако — нужно для подсказки на экране входа */
  const CONFIG_REASON = CLOUD ? '' :
    (SECRET_KEY ? 'вставлен СЕКРЕТНЫЙ ключ (secret / service_role) — он обходит защиту; возьмите publishable' :
     !window.SUPABASE ? 'js/config.js не подключён (нет объекта window.SUPABASE)' :
     !URL_CLEAN ? 'в js/config.js не заполнен url (значение должно быть между кавычками)' :
     !KEY_CLEAN ? 'в js/config.js не заполнен anonKey (значение должно быть между кавычками)' :
     'anonKey слишком короткий — похоже, скопирован частично');

  const K = {
    doctors: 'aktish_doctors_v2',
    works: 'aktish_works_v2',
    appts: 'aktish_appointments_v2',
    patients: 'aktish_patients_v2',
    seeded: 'aktish_seeded_v2',
    auth: 'aktish_auth_v2'
  };

  const DEFAULT_DOCTORS = [
    { id: 'aman', name: 'Аман Жергезбаев', role: 'Главный врач · ортопед, имплантолог', desc: 'Стаж 14 лет. Имплантация, протезирование, сложные случаи.', photo: 'assets/doc-aman.svg', pin: '1111', sort: 1 },
    { id: 'aigul', name: 'Айгуль Сыдыкова', role: 'Терапевт · эндодонтист', desc: 'Стаж 9 лет. Лечение каналов, реставрация зубов.', photo: 'assets/doc-aigul.svg', pin: '1111', sort: 2 },
    { id: 'daniyar', name: 'Данияр Осмонов', role: 'Хирург · имплантолог', desc: 'Стаж 11 лет. Удаление, имплантация, костная пластика.', photo: 'assets/doc-daniyar.svg', pin: '1111', sort: 3 },
    { id: 'aizhan', name: 'Айжан Маматова', role: 'Детский стоматолог', desc: 'Стаж 7 лет. Дети с 1 года, лечение без страха.', photo: 'assets/doc-aizhan.svg', pin: '1111', sort: 4 }
  ];

  const DEFAULT_WORKS = [
    { id: 'w1', title: 'Реставрация фронтальных зубов', category: 'Лечение', desc: 'Композитная реставрация, 2 визита', image: 'assets/photos/work-1.jpg', sort: 1 },
    { id: 'w2', title: 'Имплантация + коронка', category: 'Имплантация', desc: 'Имплант Osstem, коронка из циркония', image: 'assets/photos/work-2.jpg', sort: 2 },
    { id: 'w3', title: 'Керамические виниры', category: 'Виниры', desc: '6 виниров, цифровое моделирование улыбки', image: 'assets/photos/work-3.jpg', sort: 3 }
  ];

  const DEFAULT_SERVICES = [
    { id: 's1', name: 'Консультация и осмотр', note: 'бесплатно', from: 0, to: 0, sort: 1 },
    { id: 's2', name: 'Снимок (прицельный)', note: '', from: 300, to: 300, sort: 2 },
    { id: 's3', name: 'Лечение кариеса', note: 'пломба из светового композита', from: 1800, to: 4500, sort: 3 },
    { id: 's4', name: 'Лечение каналов', note: 'за 1 канал', from: 3000, to: 3000, sort: 4 },
    { id: 's5', name: 'Профессиональная чистка', note: 'ультразвук + Air Flow', from: 2500, to: 3500, sort: 5 },
    { id: 's6', name: 'Удаление зуба', note: '', from: 1500, to: 5000, sort: 6 },
    { id: 's7', name: 'Имплант под ключ', note: 'имплант + коронка', from: 28000, to: 45000, sort: 7 },
    { id: 's8', name: 'Коронка', note: 'цирконий / металлокерамика', from: 12000, to: 22000, sort: 8 },
    { id: 's9', name: 'Брекеты, полный курс', note: '', from: 35000, to: 75000, sort: 9 },
    { id: 's10', name: 'Детский приём', note: '', from: 1200, to: 3000, sort: 10 }
  ];

  const DEFAULT_SETTINGS = {
    name: 'Стоматология',
    phone: '+996 770 54 77 97',
    phoneHref: '+996770547797',
    phone2: '+996 (312) 54-79-97',
    phone2Href: '+996312547997',
    whatsapp: '996770547797',
    instagram: '@implantatas',
    instagramUrl: 'https://www.instagram.com/implantatas',
    address: 'ул. Жусупа Абдрахманова, 307',
    addressNote: 'цокольный этаж · Октябрьский район',
    city: 'Бишкек, 720005',
    mapUrl: 'https://2gis.kg/bishkek/search/%D0%90%D0%B1%D0%B4%D1%80%D0%B0%D1%85%D0%BC%D0%B0%D0%BD%D0%BE%D0%B2%D0%B0%20307',
    hoursWeek: 'Пн–Пт: 09:00 – 19:00 · Сб: 10:00 – 18:00',
    hoursSun: 'Воскресенье — выходной'
  };

  const CATEGORIES = ['Лечение', 'Имплантация', 'Протезирование', 'Виниры', 'Ортодонтия', 'Чистка', 'Детское'];

  const SERVICES = [
    'Консультация', 'Лечение кариеса', 'Чистка и профилактика', 'Имплантация',
    'Коронки и протезы', 'Брекеты и элайнеры', 'Детский приём', 'Болит зуб — срочно'
  ];

  const cache = { doctors: [], works: [], services: [], appointments: [], patients: [], patientIndex: {} };
  let memory = {};
  let session = null;
  let me = null;
  let onError = (msg) => { const t = document.getElementById('toast'); if (t) { t.textContent = msg; t.classList.add('is-visible'); setTimeout(() => t.classList.remove('is-visible'), 3000); } else { console.warn(msg); } };

  /* ---------------- локальное хранилище ---------------- */
  function lsRead(key, fallback) {
    try { const raw = localStorage.getItem(key); if (raw) return JSON.parse(raw); }
    catch (e) {}
    return key in memory ? memory[key] : fallback;
  }
  function lsWrite(key, value) {
    memory[key] = value;
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    return value;
  }

  /* ---------------- утилиты ---------------- */
  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }
  /* 0 = воскресенье, 6 = суббота */
  function dayOfWeek(isoDate) {
    if (!isoDate) return null;
    return new Date(String(isoDate).slice(0, 10) + 'T00:00:00').getDay();
  }
  function isClosedDay(isoDate) { return dayOfWeek(isoDate) === 0; }
  /* ближайший день, когда клиника принимает (сегодня или позже) */
  function nextOpenDay(isoDate) {
    let iso = isoDate || todayISO();
    for (let i = 0; i < 8; i++) {
      if (!isClosedDay(iso)) return iso;
      iso = addDaysISO(1, iso);
    }
    return iso;
  }
  function todayISO() {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }
  function addDaysISO(n, base) {
    const d = base ? new Date(base + 'T00:00:00') : new Date();
    d.setDate(d.getDate() + Number(n || 0));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function addDaysISO(days) {
    const d = new Date(); d.setDate(d.getDate() + days);
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }
  const MONTHS = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  function formatDate(iso) {
    if (!iso) return '—';
    const p = String(iso).slice(0, 10).split('-');
    if (p.length < 3) return iso;
    return `${Number(p[2])} ${MONTHS[Number(p[1]) - 1]} ${p[0]}`;
  }
  function humanDay(iso) {
    if (iso === todayISO()) return 'Сегодня';
    if (iso === addDaysISO(1)) return 'Завтра';
    if (iso === addDaysISO(-1)) return 'Вчера';
    return formatDate(iso);
  }
  const normalizePhone = (v) => String(v || '').replace(/[^\d+]/g, '');

  /* ---------------- HTTP к Supabase ---------------- */
  async function http(path, opts) {
    const o = opts || {};
    const token = (session && session.access_token) || KEY_CLEAN;
    const headers = Object.assign({
      apikey: KEY_CLEAN,
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json'
    }, o.headers || {});
    if (o.prefer) headers.Prefer = o.prefer;

    const res = await fetch(API + path, {
      method: o.method || 'GET',
      headers,
      body: o.body ? JSON.stringify(o.body) : undefined
    });
    const text = await res.text();
    if (!res.ok) throw new Error((o.what || 'Запрос') + ': ' + res.status + ' ' + text.slice(0, 200));
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  const rest = (path, o) => http('/rest/v1/' + path, o);
  const rpc = (fn, args) => http('/rest/v1/rpc/' + fn, { method: 'POST', body: args || {}, what: 'RPC ' + fn });
  /* Показывает настоящую причину отказа, а не общую фразу.
     Supabase присылает JSON: code, message, details, hint. */
  function fail(err) {
    console.error(err);
    const raw = String((err && err.message) || err || '');
    let text = '';

    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const j = JSON.parse(m[0]);
        text = j.message || j.details || j.hint || '';
        if (j.code) text += ' [' + j.code + ']';
      } catch (e) { /* не JSON — берём строку как есть */ }
    }
    if (!text) text = raw.replace(/^[^:]*:\s*/, '').slice(0, 200);

    const code = (raw.match(/\[(\w{5})\]/) || [])[1] || '';
    let hint = '';

    if (code === '42501') {
      hint = 'Нет прав. Вы вошли как врач — это действие только для админа, либо у аккаунта нет строки в staff.';
    } else if (code === '23P01' || /conflicting key|exclusion/i.test(raw)) {
      hint = 'Это время уже занято у этого врача. Выберите другое.';
    } else if (code === '23503') {
      hint = 'Запись ссылается на несуществующего врача или пациента. Аккаунт привязан к врачу?';
    } else if (code === '22P02') {
      hint = 'Неверный формат идентификатора. Обновите страницу и попробуйте снова.';
    } else if (/P0001/.test(raw)) {
      hint = 'Правило записи не выполнено.';
    }

    onError((hint || 'Не удалось сохранить на сервере.') + (text ? ' — ' + text : ''));
  }

  /* ---------------- маппинг строк БД → приложение ---------------- */
  const mapDoctor = (r) => ({
    id: r.id, name: r.name || '', role: r.role || '', desc: r.description || '',
    photo: r.photo_url || '', active: r.is_active !== false,
    sort: r.sort_order || 0, createdAt: r.created_at,
    workStart: (r.work_start || '09:00').slice(0, 5),
    workEnd: (r.work_end || '19:00').slice(0, 5),
    lunchStart: r.lunch_start ? String(r.lunch_start).slice(0, 5) : '',
    lunchEnd: r.lunch_end ? String(r.lunch_end).slice(0, 5) : '',
    slotStep: r.slot_step || 60
  });
  const mapWork = (r) => ({
    id: r.id, title: r.title || '', category: r.category || '', desc: r.description || '',
    image: r.image_url || '', imageAfter: r.image_url_after || '',
    active: r.is_active !== false, sort: r.sort_order || 0,
    consent: !!r.patient_consent, createdAt: r.created_at
  });
  const mapService = (r) => ({
    id: r.id, name: r.name || '', note: r.note || '',
    from: r.price_from, to: r.price_to, sort: r.sort_order || 0, active: r.is_active !== false,
    duration: r.duration_min || 60
  });
  const mapVisit = (r) => ({
    id: r.id, date: r.visit_date, doctor: r.doctor_id, tooth: r.tooth || '',
    complaint: r.complaint || '', diagnosis: r.diagnosis || '',
    treatment: r.treatment || '',
    /* в базе число, в карточке — «3 500 сом» */
    sum: r.amount == null ? '' : (Number(r.amount) || 0).toLocaleString('ru-RU') + ' сом',
    sumValue: Number(r.amount) || 0
  });
  const mapPatient = (r) => ({
    id: r.id, name: r.full_name || '', phone: r.phone || '', birth: r.birth || '',
    allergy: r.allergy || '', notes: r.notes || '', doctor: r.doctor_id,
    createdAt: r.created_at,
    visits: (r.visits || []).map(mapVisit).sort((a, b) => String(b.date).localeCompare(String(a.date)))
  });
  const mapAppt = (r) => ({
    id: r.id, name: r.name || '', phone: r.phone || '', doctor: r.doctor_id,
    service: r.service || '', date: r.date, time: r.time, comment: r.comment || '',
    status: r.status || 'new', source: r.source || 'site', createdAt: r.created_at,
    token: r.public_token || '', duration: r.duration_min || 60, patientId: r.patient_id || null,
    /* заявка «любой свободный»: doctor === null до тех пор, пока её не примут */
    autoAssign: !!r.auto_assign, claimedAt: r.claimed_at || null,
    cancelledBy: r.cancelled_by || '', cancelReason: r.cancel_reason || ''
  });
  const mapSettings = (r) => ({
    name: r.name || DEFAULT_SETTINGS.name,
    phone: r.phone || DEFAULT_SETTINGS.phone,
    phoneHref: (r.phone || '').replace(/[^\d+]/g, '') || DEFAULT_SETTINGS.phoneHref,
    phone2: r.phone2 || '',
    phone2Href: (r.phone2 || '').replace(/[^\d+]/g, ''),
    whatsapp: r.whatsapp || DEFAULT_SETTINGS.whatsapp,
    instagram: r.instagram ? '@' + String(r.instagram).replace(/^.*instagram\.com\//, '').replace(/[@/].*$/, '') : '',
    instagramUrl: r.instagram || '',
    address: r.address || DEFAULT_SETTINGS.address,
    addressNote: r.address_note || '',
    city: r.city || '',
    mapUrl: r.map_url || DEFAULT_SETTINGS.mapUrl,
    hoursWeek: r.hours_week || DEFAULT_SETTINGS.hoursWeek,
    hoursSun: r.hours_sun || DEFAULT_SETTINGS.hoursSun
  });

  /* ---------------- загрузка ---------------- */
  async function loadPublic() {
    if (!CLOUD) {
      cache.doctors = lsRead(K.doctors, null) || DEFAULT_DOCTORS.slice();
      cache.works = lsRead(K.works, null) || DEFAULT_WORKS.slice();
      cache.services = DEFAULT_SERVICES.slice();
      return;
    }
    const [docs, works, svcs, sets] = await Promise.all([
      rest('doctors?select=*&order=sort_order.asc'),
      rest('works?select=*&order=sort_order.asc'),
      rest('services?select=*&order=sort_order.asc'),
      rest('settings?select=*&id=eq.1')
    ]);
    cache.doctors = (docs || []).map(mapDoctor);
    cache.works = (works || []).map(mapWork);
    cache.services = (svcs || []).map(mapService);
    cache.settings = sets && sets[0] ? mapSettings(sets[0]) : null;
  }

  async function loadStaffData() {
    if (!CLOUD || !session) return;
    const [appts, pats] = await Promise.all([
      rest('appointments?select=*&order=date.asc,time.asc'),
      rest('patients?select=*,visits(*)&order=created_at.desc')
    ]);
    cache.appointments = (appts || []).map(mapAppt);
    cache.patients = (pats || []).map(mapPatient);
    try { await loadPatientIndex(); } catch (e) { cache.patientIndex = {}; }
    try { await loadBlocks(); } catch (e) { cache.blocks = []; }
    try { await loadBusy(); } catch (e) { cache.busy = []; }
  }

  /* ---------------- авторизация ---------------- */
  function saveSession(data) {
    session = data;
    try { localStorage.setItem(K.auth, JSON.stringify(data)); } catch (e) {}
  }
  function clearSession() {
    session = null; me = null;
    try { localStorage.removeItem(K.auth); } catch (e) {}
  }

  async function loadMe() {
    if (!CLOUD || !session) { me = null; return null; }
    const rows = await rest('staff?select=*,doctors(*)&user_id=eq.' + session.user_id);
    const row = rows && rows[0];
    me = row ? {
      id: row.user_id,
      role: row.role || 'doctor',
      doctorId: row.doctor_id,
      fullName: row.full_name || '',
      doctor: row.doctors ? mapDoctor(row.doctors) : (cache.doctors.find(d => d.id === row.doctor_id) || null)
    } : null;
    return me;
  }

  async function login(email, password) {
    if (!CLOUD) throw new Error('Вход по почте доступен только с настроенным Supabase');
    const res = await fetch(API + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: KEY_CLEAN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const raw = String(data.error_description || data.msg || data.error || '');
      let text = 'Неверная почта или пароль';
      if (/email not confirmed/i.test(raw)) text = 'Почта не подтверждена. Проверьте письмо.';
      else if (/rate limit|too many/i.test(raw)) text = 'Слишком много попыток. Подождите минуту.';
      else if (!/invalid|credentials|grant/i.test(raw) && raw) text = raw;
      throw new Error(text);
    }

    saveSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (data.expires_in || 3600) * 1000,
      user_id: data.user && data.user.id
    });
    await loadMe();
    if (!me) {
      clearSession();
      throw new Error('Аккаунт не привязан к сотруднику. Обратитесь к администратору.');
    }
    await loadStaffData();
    return me;
  }

  async function refreshSession() {
    if (!CLOUD || !session || !session.refresh_token) return false;
    if (session.expires_at && session.expires_at - 60000 > Date.now()) return true;
    const res = await fetch(API + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: KEY_CLEAN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    if (!res.ok) { clearSession(); return false; }
    const data = await res.json();
    saveSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (data.expires_in || 3600) * 1000,
      user_id: data.user && data.user.id
    });
    return true;
  }

  function logout() {
    if (CLOUD && session && session.access_token) {
      fetch(API + '/auth/v1/logout', {
        method: 'POST',
        headers: { apikey: KEY_CLEAN, Authorization: 'Bearer ' + session.access_token }
      }).catch(() => {});
    }
    clearSession();
  }

  /* ---------------- запуск ---------------- */
  async function init() {
    if (SECRET_KEY) {
      console.error(
        '[Implantatas] ОПАСНО: в js/config.js лежит секретный ключ Supabase. ' +
        'Он отдаётся всем посетителям и обходит правила доступа к данным. ' +
        'Отзовите его в Supabase → Project Settings → API и вставьте публичный (publishable / anon).'
      );
    }
    if (!CLOUD) {
      console.warn(
        '[Implantatas] Демо-режим: Supabase не подключён — ' + CONFIG_REASON + '. ' +
        'Данные хранятся только в этом браузере. Проверить: AKTISH.diagnose()'
      );
    }
    if (CLOUD) {
      const stored = lsRead(K.auth, null);
      if (stored && stored.access_token) {
        session = stored;
        try {
          const ok = await refreshSession();
          if (ok) { await loadMe(); if (me) await loadStaffData(); }
        } catch (e) { console.warn(e); }
      }
      await loadPublic();
    } else {
      seed();
      cache.appointments = lsRead(K.appts, []) || [];
      cache.patients = lsRead(K.patients, []) || [];
      await loadPublic();
    }
    return CLOUD ? 'cloud' : 'local';
  }

  async function refresh() {
    if (!CLOUD) {
      cache.appointments = lsRead(K.appts, []) || [];
      cache.patients = lsRead(K.patients, []) || [];
      await loadPublic();
      return;
    }
    await loadPublic();
    if (session) { await refreshSession(); await loadStaffData(); }
  }

  /* ---------------- демо-данные (только local) ---------------- */
  function seed() {
    if (CLOUD) return;
    if (!Array.isArray(lsRead(K.doctors, null))) lsWrite(K.doctors, DEFAULT_DOCTORS.slice());
    if (!Array.isArray(lsRead(K.works, null))) lsWrite(K.works, DEFAULT_WORKS.slice());
    if (lsRead(K.seeded, false)) return;

    const docs = lsRead(K.doctors, DEFAULT_DOCTORS);
    const dId = (i) => (docs[i] || docs[0] || {}).id;

    const patients = [
      {
        id: 'p_demo1', name: 'Айгуль Керимова', phone: '+996 555 120 340', birth: '1992-04-18',
        doctor: dId(1), allergy: 'Лидокаин', notes: 'Боится бормашины, нужна седация.',
        createdAt: new Date().toISOString(),
        visits: [
          { id: 'v1', date: addDaysISO(-40), doctor: dId(1), tooth: '36', complaint: 'Боль при накусывании', diagnosis: 'Хронический пульпит', treatment: 'Пломбирование каналов, 2 визита', sum: '4 200 сом' },
          { id: 'v2', date: addDaysISO(-5), doctor: dId(0), tooth: '—', complaint: 'Профосмотр', diagnosis: 'Здоров', treatment: 'Чистка Air Flow', sum: '2 500 сом' }
        ]
      },
      {
        id: 'p_demo2', name: 'Данияр Асанов', phone: '+996 700 884 512', birth: '1985-11-02',
        doctor: dId(2), allergy: 'нет', notes: 'Имплантация 46 зуба, 2 этап через 3 месяца.',
        createdAt: new Date().toISOString(),
        visits: [{ id: 'v3', date: addDaysISO(-70), doctor: dId(2), tooth: '46', complaint: 'Отсутствует зуб', diagnosis: 'Дефект зубного ряда', treatment: 'Установлен имплант Osstem', sum: '32 000 сом' }]
      },
      {
        id: 'p_demo3', name: 'Айжан Маматова (ребёнок)', phone: '+996 559 442 118', birth: '2018-06-21',
        doctor: dId(3), allergy: 'нет', notes: 'Первый визит прошёл спокойно.',
        createdAt: new Date().toISOString(),
        visits: [{ id: 'v4', date: addDaysISO(-15), doctor: dId(3), tooth: '75', complaint: 'Кариозное пятно', diagnosis: 'Кариес в стадии пятна', treatment: 'Серебрение, фторирование', sum: '1 500 сом' }]
      }
    ];

    const appointments = [
      { id: 'ap_demo1', name: 'Айгуль Керимова', phone: '+996 555 120 340', doctor: dId(1), service: 'Лечение кариеса', date: todayISO(), time: '10:00', comment: 'Продолжение лечения 36 зуба', status: 'confirmed', source: 'cabinet' },
      { id: 'ap_demo2', name: 'Нурлан Сыдыков', phone: '+996 772 330 190', doctor: dId(0), service: 'Имплантация', date: todayISO(), time: '13:00', comment: 'Консультация по импланту', status: 'new', source: 'site' },
      { id: 'ap_demo3', name: 'Гульнара О.', phone: '+996 500 771 224', doctor: dId(0), service: 'Брекеты и элайнеры', date: todayISO(), time: '16:00', comment: 'Хочет узнать стоимость', status: 'confirmed', source: 'site' },
      { id: 'ap_demo4', name: 'Эрмек Токтогулов', phone: '+996 707 208 663', doctor: dId(2), service: 'Болит зуб — срочно', date: addDaysISO(1), time: '11:00', comment: 'Опухла щека слева', status: 'new', source: 'site' },
      { id: 'ap_demo5', name: 'Айжан Маматова (ребёнок)', phone: '+996 559 442 118', doctor: dId(3), service: 'Детский приём', date: addDaysISO(2), time: '15:00', comment: 'Плановый осмотр', status: 'confirmed', source: 'cabinet' }
    ];

    appointments.forEach(a => { if (!a.token) a.token = 'demo-' + a.id; });
    if (!lsRead(K.patients, []).length) lsWrite(K.patients, patients);
    if (!lsRead(K.appts, []).length) lsWrite(K.appts, appointments);
    lsWrite(K.seeded, true);
  }

  /* ---------------- чтение (синхронно из кэша) ---------------- */
  const settings = () => Object.assign({}, DEFAULT_SETTINGS, cache.settings || {});
  const CLINIC = new Proxy({}, { get: (_, prop) => settings()[prop] });

  const getDoctors = () => cache.doctors.slice();
  const publicDoctors = () => cache.doctors.filter(d => d.active !== false);
  const getDoctor = (id) => cache.doctors.find(d => d.id === id) || null;
  const doctorById = (id) => getDoctor(id) || { id: 'any', name: 'Любой свободный', role: '', photo: '' };
  const doctorName = (id) => { const d = getDoctor(id); return d ? d.name : 'Врач удалён'; };

  const getWorks = (onlyActive) => cache.works
    .filter(w => !onlyActive || w.active !== false)
    .slice()
    .sort((a, b) => (a.sort || 0) - (b.sort || 0));

  const getServices = () => cache.services.filter(s => s.active !== false).slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));

  const getAppointments = () => cache.appointments.slice();
  const getPatients = () => cache.patients.slice();
  const getPatient = (id) => cache.patients.find(p => p.id === id) || null;

  /* Один человек — одна карточка. Сравниваем последние 9 цифр номера:
     +996 700 111 222, 0700 111 222 и 700111222 — это один и тот же номер. */
  const phoneKey = (v) => String(v || '').replace(/\D/g, '').slice(-9);
  const findPatientByPhone = (phone) => {
    const k = phoneKey(phone);
    if (k.length < 6) return null;
    return cache.patients.find(p => phoneKey(p.phone) === k) || null;
  };

  /* ---------------- запись ---------------- */
  const rowDoctor = (p) => {
    const r = {};
    if ('name' in p) r.name = p.name;
    if ('role' in p) r.role = p.role;
    if ('desc' in p) r.description = p.desc;
    if ('photo' in p) r.photo_url = p.photo;
    if ('active' in p) r.is_active = p.active;
    if ('sort' in p) r.sort_order = p.sort;
    if ('workStart' in p) r.work_start = p.workStart || '09:00';
    if ('workEnd' in p) r.work_end = p.workEnd || '19:00';
    if ('lunchStart' in p) r.lunch_start = p.lunchStart || null;
    if ('lunchEnd' in p) r.lunch_end = p.lunchEnd || null;
    if ('slotStep' in p) r.slot_step = Number(p.slotStep) || 60;
    return r;
  };
  const rowWork = (p) => {
    const r = {};
    if ('title' in p) r.title = p.title;
    if ('category' in p) r.category = p.category;
    if ('desc' in p) r.description = p.desc;
    if ('image' in p) r.image_url = p.image;
    if ('imageAfter' in p) r.image_url_after = p.imageAfter || null;
    if ('active' in p) r.is_active = p.active;
    if ('sort' in p) r.sort_order = p.sort;
    if ('consent' in p) r.patient_consent = p.consent;
    return r;
  };
  const rowAppt = (p) => {
    const r = {};
    if ('name' in p) r.name = p.name;
    if ('phone' in p) r.phone = p.phone;
    if ('doctor' in p) r.doctor_id = p.doctor || null;
    if ('service' in p) r.service = p.service;
    if ('date' in p) r.date = p.date;
    if ('time' in p) r.time = p.time;
    if ('comment' in p) r.comment = p.comment;
    if ('status' in p) r.status = p.status;
    if ('source' in p) r.source = p.source;
    return r;
  };
  const rowPatient = (p) => {
    const r = {};
    if ('name' in p) r.full_name = p.name;
    if ('phone' in p) r.phone = p.phone;
    if ('birth' in p) r.birth = p.birth || null;
    if ('allergy' in p) r.allergy = p.allergy;
    if ('notes' in p) r.notes = p.notes;
    if ('doctor' in p) r.doctor_id = p.doctor || null;
    return r;
  };
  const rowVisit = (v, patientId) => ({
    id: v.id, patient_id: patientId,
    doctor_id: v.doctor || null,
    visit_date: v.date || todayISO(),
    tooth: v.tooth || null, complaint: v.complaint || null,
    diagnosis: v.diagnosis || null, treatment: v.treatment || null,
    /* amount в базе — numeric(12,2). Принимаем и «3 500 сом», и 3500, и 3500.50 */
    amount: (function () {
      if (v.sum === '' || v.sum == null) return null;
      const n = Number(String(v.sum).replace(/[^\d.,]/g, '').replace(',', '.'));
      return isFinite(n) && n > 0 ? n : null;
    })()
  });

  /* ----- врачи ----- */
  function addDoctor(data) {
    const doc = Object.assign({
      id: uid(), name: '', role: '', desc: '', photo: '', active: true, sort: cache.doctors.length + 1
    }, data);
    cache.doctors.push(doc);
    if (CLOUD) rest('doctors', { method: 'POST', body: rowDoctor(doc), prefer: 'return=minimal', what: 'Врач' }).catch(fail);
    else lsWrite(K.doctors, cache.doctors);
    return doc;
  }
  function updateDoctor(id, patch) {
    const cur = getDoctor(id); if (!cur) return null;
    const next = Object.assign({}, cur, patch);
    cache.doctors = cache.doctors.map(d => d.id === id ? next : d);
    if (CLOUD) rest('doctors?id=eq.' + id, { method: 'PATCH', body: rowDoctor(patch), prefer: 'return=minimal', what: 'Врач' }).catch(fail);
    else lsWrite(K.doctors, cache.doctors);
    return next;
  }
  function deleteDoctor(id) {
    const d = getDoctor(id); if (!d) return;
    cache.doctors = cache.doctors.map(x => x.id === id ? Object.assign({}, x, { active: false }) : x);
    if (CLOUD) {
      // не удаляем строку: на неё ссылаются записи и истории визитов
      rest('doctors?id=eq.' + id, { method: 'PATCH', body: { is_active: false }, prefer: 'return=minimal', what: 'Врач' }).catch(fail);
    } else {
      cache.doctors = cache.doctors.map(x => x.id === id ? Object.assign({}, x, { deleted: true, active: false }) : x);
      lsWrite(K.doctors, cache.doctors);
    }
  }
  function restoreDoctor(id) { return updateDoctor(id, { active: true, deleted: false }); }

  /* ----- работы ----- */
  function addWork(data) {
    const work = Object.assign({
      id: uid(), title: '', category: 'Лечение', desc: '', image: '', active: true, sort: cache.works.length + 1
    }, data);
    cache.works.unshift(work);
    if (CLOUD) rest('works', { method: 'POST', body: rowWork(work), prefer: 'return=minimal', what: 'Работа' }).catch(fail);
    else lsWrite(K.works, cache.works);
    return work;
  }
  function updateWork(id, patch) {
    const cur = cache.works.find(w => w.id === id); if (!cur) return null;
    const next = Object.assign({}, cur, patch);
    cache.works = cache.works.map(w => w.id === id ? next : w);
    if (CLOUD) rest('works?id=eq.' + id, { method: 'PATCH', body: rowWork(patch), prefer: 'return=minimal', what: 'Работа' }).catch(fail);
    else lsWrite(K.works, cache.works);
    return next;
  }
  function deleteWork(id) {
    cache.works = cache.works.filter(w => w.id !== id);
    if (CLOUD) rest('works?id=eq.' + id, { method: 'DELETE', prefer: 'return=minimal', what: 'Работа' }).catch(fail);
    else lsWrite(K.works, cache.works);
  }

  /* ----- записи ----- */
  async function addAppointment(data) {
    const appt = Object.assign({
      id: uid(), status: 'new', source: 'site',
      createdAt: new Date().toISOString(), token: uid()
    }, data);

    appt.autoAssign = !appt.doctor;

    if (!CLOUD) {
      cache.appointments.push(appt);
      lsWrite(K.appts, cache.appointments);
      return appt;
    }

    const body = Object.assign(rowAppt(appt), { id: appt.id });
    if (appt.consent) body.consent_at = new Date().toISOString();
    const svc = cache.services.find(x => x.name === appt.service);
    if (svc && svc.duration) body.duration_min = svc.duration;

    /* Токен генерируем сами и отправляем в теле — тогда ответ строкой не нужен.
       return=representation требует SELECT-политики для роли anon,
       а её нет (appointments_staff_read выдана только authenticated),
       и Postgres отвечал 42501 «new row violates row-level security policy». */
    body.public_token = appt.token;

    await rest('appointments', {
      method: 'POST', body, prefer: 'return=minimal', what: 'Заявка'
    });

    cache.appointments.push(appt);
    return appt;
  }
  /* Раньше статус менялся только на экране: запрос уходил в базу «в фоне»,
     ошибка никуда не выводилась, и после перезагрузки запись возвращалась
     в прежнее состояние. Теперь ждём ответ сервера и при отказе
     возвращаем прежний список — экран показывает то, что реально в базе. */
  async function updateAppointment(id, patch) {
    const prev = cache.appointments.slice();
    cache.appointments = cache.appointments.map(a => a.id === id ? Object.assign({}, a, patch) : a);

    if (!CLOUD) { lsWrite(K.appts, cache.appointments); return cache.appointments; }

    try {
      /* return=representation нужен, чтобы отличить «нет прав» от «сохранилось».
         RLS на UPDATE не бросает ошибку — он просто не находит строк,
         и без этой проверки кабинет показывал успех при нуле изменённых строк. */
      const rows = await rest('appointments?id=eq.' + id, {
        method: 'PATCH', body: rowAppt(patch), prefer: 'return=representation', what: 'Запись'
      });

      if (Array.isArray(rows) && rows.length === 0) {
        throw new Error('Запись не изменилась: нет прав на эту запись (она без врача или закреплена за другим). Примените миграцию 005.');
      }
    } catch (e) {
      cache.appointments = prev;
      fail(e);
      throw e;
    }
    return cache.appointments;
  }
  function removeAppointment(id) {
    cache.appointments = cache.appointments.filter(a => a.id !== id);
    if (CLOUD) rest('appointments?id=eq.' + id, { method: 'DELETE', prefer: 'return=minimal', what: 'Запись' }).catch(fail);
    else lsWrite(K.appts, cache.appointments);
  }

  /* ----- пациенты ----- */
  /* Карточка одна на человека: если номер уже есть — возвращаем её.
     Поэтому двойной клик и два врача одновременно не создают дубликат. */
  async function addPatient(data) {
    const payload = Object.assign({
      name: '', phone: '', birth: '', allergy: '', notes: ''
    }, data);
    const doctor = payload.doctor || (me && me.doctorId) || null;

    const found = findPatientByPhone(payload.phone);
    if (found) return found;

    const p = Object.assign({}, payload, {
      id: uid(), doctor, createdAt: new Date().toISOString(), visits: []
    });

    if (!CLOUD) {
      cache.patients.unshift(p);
      lsWrite(K.patients, cache.patients);
      return p;
    }

    /* ensure_patient ищет и вставляет в одной транзакции: если двое врачей
       нажмут «создать» одновременно, карточка всё равно будет одна.
       Вторую не даст создать и уникальный индекс в базе (012). */
    try {
      const id = await rpc('ensure_patient', {
        p_name: p.name, p_phone: p.phone, p_doctor: doctor
      });
      if (typeof id === 'string' && id) p.id = id;
    } catch (e) {
      if (!/does not exist|schema cache/i.test(String((e && e.message) || ''))) {
        fail(e); throw e;
      }
      await rest('patients', {
        method: 'POST', body: Object.assign(rowPatient(p), { id: p.id }),
        prefer: 'return=minimal', what: 'Пациент'
      });
    }

    const extra = {};
    if (p.birth)   extra.birth   = p.birth;
    if (p.allergy) extra.allergy = p.allergy;
    if (p.notes)   extra.notes   = p.notes;
    if (Object.keys(extra).length) {
      rest('patients?id=eq.' + p.id, {
        method: 'PATCH', body: extra, prefer: 'return=minimal', what: 'Пациент'
      }).catch(fail);
    }

    if (!getPatient(p.id)) cache.patients.unshift(p);
    const pk = phoneKey(p.phone);
    if (pk.length >= 6) cache.patientIndex[pk] = { id: p.id, name: p.name };
    return p;
  }

  /* Карточка по номеру телефона, в том числе заведённая другим врачом.
     обычная карточка → полные данные;
     locked: true     → карточка есть, но открыта другому;
     null             → карточки нет, можно создавать. */
  async function patientCard(phone) {
    if (!CLOUD) {
      const p = findPatientByPhone(phone);
      return p ? Object.assign({}, p, { visible: true }) : null;
    }

    if (phoneKey(phone).length < 6) return null;

    let raw = null;
    try {
      raw = await rpc('patient_card', { p_phone: String(phone || '') });
    } catch (e) {
      if (/does not exist|schema cache/i.test(String((e && e.message) || ''))) {
        const p = findPatientByPhone(phone);
        return p ? Object.assign({}, p, { visible: true }) : null;
      }
      throw e;
    }

    if (!raw) return null;

    if (raw.locked) {
      return { id: raw.id, name: raw.full_name || '', locked: true, visible: false };
    }

    const p = Object.assign(mapPatient(raw), { visible: true });
    const i = cache.patients.findIndex(x => x.id === p.id);
    if (i >= 0) cache.patients[i] = p;
    else cache.patients.unshift(p);
    return p;
  }

  /* «Есть ли карточка у этого номера» — для метки в списке записей.
     Сначала память, потом индекс из базы: он знает и про чужие карточки. */
  function cardFor(phone) {
    const k = phoneKey(phone);
    if (k.length < 6) return null;

    const p = findPatientByPhone(phone);
    if (p) return { id: p.id, name: p.name, loaded: true };

    const hit = (cache.patientIndex || {})[k];
    return hit ? { id: hit.id, name: hit.name, loaded: false } : null;
  }

  async function loadPatientIndex() {
    if (!CLOUD) {
      const idx = {};
      cache.patients.forEach(p => {
        const k = phoneKey(p.phone);
        if (k.length >= 6) idx[k] = { id: p.id, name: p.name };
      });
      cache.patientIndex = idx;
      return idx;
    }

    const rows = await rpc('patient_cards_index', {});
    const idx = {};
    (rows || []).forEach(r => {
      if (r && r.phone_tail) idx[r.phone_tail] = { id: r.patient_id, name: r.full_name };
    });
    cache.patientIndex = idx;
    return idx;
  }

  function updatePatient(id, patch) {
    const cur = getPatient(id); if (!cur) return null;
    const next = Object.assign({}, cur, patch);

    if (CLOUD) {
      // отдельно синхронизируем визиты
      if (Array.isArray(patch.visits)) {
        const oldList = cur.visits || [];
        const oldIds = new Set(oldList.map(v => v.id));
        const newIds = new Set(patch.visits.map(v => v.id));
        patch.visits.filter(v => !oldIds.has(v.id)).forEach(v =>
          rest('visits', { method: 'POST', body: rowVisit(v, id), prefer: 'return=minimal', what: 'Визит' }).catch(fail));
        /* удаление визитов запрещено на уровне базы — не отправляем DELETE,
           чтобы не показывать ложную ошибку сохранения */
        oldList.filter(v => !newIds.has(v.id)).forEach(v =>
          console.info('[Implantatas] визит нельзя удалить, он остаётся в истории:', v.id));
      }
      const body = rowPatient(patch);
      if (Object.keys(body).length) {
        rest('patients?id=eq.' + id, { method: 'PATCH', body, prefer: 'return=minimal', what: 'Пациент' }).catch(fail);
      }
    } else {
      lsWrite(K.patients, cache.patients.map(x => x.id === id ? next : x));
    }

    cache.patients = cache.patients.map(x => x.id === id ? next : x);
    return next;
  }

  /* ---------------- фото ---------------- */
  function readImageFile(file, maxWidth) {
    const limit = maxWidth || 1200;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(reader.result);
        img.onload = () => {
          try {
            const scale = Math.min(1, limit / img.width);
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(img.width * scale);
            canvas.height = Math.round(img.height * scale);
            canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          } catch (e) { resolve(reader.result); }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function compressImage(file, maxWidth) {
    const limit = maxWidth || 1600;
    const canCanvas = typeof HTMLCanvasElement !== 'undefined'
      && HTMLCanvasElement.prototype && typeof HTMLCanvasElement.prototype.toBlob === 'function';

    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || !canCanvas) {
      return Promise.resolve(file);   // нечем сжимать — отправим оригинал
    }

    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось прочитать файл')); };
      img.onload = () => {
        const scale = Math.min(1, limit / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          URL.revokeObjectURL(url);
          blob ? resolve(blob) : reject(new Error('Не удалось сжать фото'));
        }, 'image/jpeg', 0.85);
      };
      img.src = url;
    });
  }

  /* Возвращает ссылку на фото: в облаке — публичный URL Storage, локально — dataURL */
  async function uploadPhoto(file, folder) {
    if (!CLOUD) return readImageFile(file, 1200);
    const blob = await compressImage(file, 1600);
    const name = (folder || 'works') + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.jpg';
    const token = (session && session.access_token) || KEY_CLEAN;
    const res = await fetch(API + '/storage/v1/object/photos/' + name, {
      method: 'POST',
      headers: {
        apikey: KEY_CLEAN,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'image/jpeg',
        'x-upsert': 'true'
      },
      body: blob
    });
    if (!res.ok) throw new Error('Загрузка фото: ' + res.status + ' ' + (await res.text()).slice(0, 160));
    return API + '/storage/v1/object/public/photos/' + name;
  }

  /* ---------------- время приёма ---------------- */

  /* Слоты считает база: free_slots(врач, дата). В демо — локально. */
  async function freeSlots(doctorId, isoDate) {
    /* воскресенье — выходной, спрашивать базу незачем */
    if (isClosedDay(isoDate)) return [];
    if (!CLOUD) return localFreeSlots(doctorId, isoDate);
    if (!doctorId || !isoDate) return [];
    try {
      const rows = await rpc('free_slots', { p_doctor: doctorId, p_date: isoDate });
      return (rows || []).map(r => String(r).slice(0, 5));
    } catch (e) {
      // миграция 002 не применена или база недоступна — показываем сетку по графику
      console.warn('[Implantatas] free_slots недоступна, использую график врача:', e.message);
      return localFreeSlots(doctorId, isoDate);
    }
  }

  function toMin(hhmm) {
    const [h, m] = String(hhmm || '0:0').split(':').map(Number);
    return h * 60 + (m || 0);
  }
  function fromMin(min) {
    return String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
  }

  function localFreeSlots(doctorId, isoDate) {
    const dow = dayOfWeek(isoDate);
    if (dow === 0) return [];                       // воскресенье закрыто

    const d = getDoctor(doctorId) || {};
    const step = d.slotStep || 60;
    let start = toMin(d.workStart || '09:00');
    let end = toMin(d.workEnd || '19:00');

    /* суббота: с 10:00, последняя запись в 17:00, приём до 18:00 */
    const SAT_FROM = 10 * 60, SAT_LAST_START = 17 * 60, SAT_UNTIL = 18 * 60;
    if (dow === 6) {
      start = Math.max(start, SAT_FROM);
      end = Math.min(end, SAT_UNTIL);
    }
    const lunchS = d.lunchStart ? toMin(d.lunchStart) : null;
    const lunchE = d.lunchEnd ? toMin(d.lunchEnd) : null;

    /* занято, если это время занял свой врач ИЛИ заявка «любой» (миграция 014: один слот — одна запись) */
    const busy = cache.appointments
      .filter(a => (a.doctor === doctorId || !a.doctor) && a.date === isoDate && a.status !== 'cancel')
      .map(a => [toMin(a.time), toMin(a.time) + (a.duration || 60)]);

    (cache.blocks || [])
      .filter(b => b.doctor === doctorId && b.date === isoDate)
      .forEach(b => busy.push([toMin(b.start), toMin(b.end)]));

    const now = new Date();
    const isToday = isoDate === todayISO();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const out = [];

    for (let t = start; t + step <= end; t += step) {
      if (dow === 6 && t > SAT_LAST_START) break;
      if (isToday && t <= nowMin) continue;
      if (lunchS !== null && lunchE !== null && t < lunchE && t + step > lunchS) continue;
      const clash = busy.some(([bs, be]) => t < be && t + step > bs);
      if (!clash) out.push(fromMin(t));
    }
    return out;
  }

  /* Все слоты дня с пометкой состояния: free / taken / lunch / past.
     Нужно, чтобы занятое время не исчезало из формы, а было видно как «занято». */
  async function daySlots(doctorId, isoDate) {
    if (isClosedDay(isoDate)) return [];
    if (!CLOUD) return localDaySlots(doctorId, isoDate);
    if (!doctorId || !isoDate) return [];
    try {
      const rows = await rpc('day_slots', { p_doctor: doctorId, p_date: isoDate });
      return (rows || []).map(r => ({
        time: String(r.slot_time).slice(0, 5),
        state: r.slot_state || 'free'
      }));
    } catch (e) {
      // миграция 010 не применена — считаем по графику, занятость из кэша
      return localDaySlots(doctorId, isoDate);
    }
  }

  function localDaySlots(doctorId, isoDate) {
    const dow = dayOfWeek(isoDate);
    if (dow === 0) return [];

    const d = getDoctor(doctorId) || {};
    const step = d.slotStep || 60;
    let start = toMin(d.workStart || '09:00');
    let end = toMin(d.workEnd || '19:00');
    if (dow === 6) { start = Math.max(start, 600); end = Math.min(end, 1080); }

    const lunchS = d.lunchStart ? toMin(d.lunchStart) : null;
    const lunchE = d.lunchEnd ? toMin(d.lunchEnd) : null;

    /* занято, если это время занял свой врач ИЛИ заявка «любой» (миграция 014: один слот — одна запись) */
    const busy = cache.appointments
      .filter(a => (a.doctor === doctorId || !a.doctor) && a.date === isoDate && a.status !== 'cancel')
      .map(a => [toMin(a.time), toMin(a.time) + (a.duration || 60)]);

    (cache.blocks || [])
      .filter(b => b.doctor === doctorId && b.date === isoDate)
      .forEach(b => busy.push([toMin(b.start), toMin(b.end)]));

    const now = new Date();
    const isToday = isoDate === todayISO();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const out = [];

    for (let t = start; t + step <= end; t += step) {
      if (dow === 6 && t > 17 * 60) break;
      const time = fromMin(t);
      if (isToday && t <= nowMin) { out.push({ time, state: 'past' }); continue; }
      if (lunchS !== null && lunchE !== null && t < lunchE && t + step > lunchS) {
        out.push({ time, state: 'lunch' }); continue;
      }
      const clash = busy.some(([bs, be]) => t < be && t + step > bs);
      out.push({ time, state: clash ? 'taken' : 'free' });
    }
    return out;
  }

  async function busySlots(doctorId, isoDate) {
    if (!CLOUD) {
      return cache.appointments
        .filter(a => a.doctor === doctorId && a.date === isoDate && a.status !== 'cancel')
        .map(a => a.time);
    }
    try {
      const rows = await rpc('doctor_busy', { p_doctor: doctorId, p_date: isoDate });
      return (rows || []).map(r => String(r.s || r).slice(0, 5));
    } catch (e) { return []; }
  }

  /* ---------------- занятость коллег (без личных данных) ---------------- */
  /* Врач больше не читает чужие записи целиком — только время из представления
     appointments_busy, где нет имени, телефона и жалоб. */
  async function loadBusy() {
    if (!CLOUD || !session) { cache.busy = []; return; }
    const rows = await rest('appointments_busy?select=doctor_id,date,time,status');
    cache.busy = (rows || []).map(b => ({
      doctor: b.doctor_id, date: b.date,
      time: String(b.time || '').slice(0, 5), status: b.status
    }));
    return cache.busy;
  }

  /* ---------------- блокировки графика ---------------- */
  async function loadBlocks() {
    if (!CLOUD || !session) { cache.blocks = cache.blocks || []; return; }
    const rows = await rest('doctor_blocks?select=*&order=block_date');
    cache.blocks = (rows || []).map(b => ({
      id: b.id, doctor: b.doctor_id, date: b.block_date,
      start: String(b.start_time).slice(0, 5), end: String(b.end_time).slice(0, 5),
      reason: b.reason || ''
    }));
    return cache.blocks;
  }

  function addBlock(data) {
    const b = Object.assign({ id: uid() }, data);
    cache.blocks = cache.blocks || [];
    cache.blocks.push(b);
    if (CLOUD) {
      rest('doctor_blocks', { method: 'POST', prefer: 'return=minimal', what: 'Блокировка', body: {
        doctor_id: b.doctor, block_date: b.date,
        start_time: b.start, end_time: b.end, reason: b.reason || null
      }}).catch(fail);
    }
    return b;
  }

  function removeBlock(id) {
    cache.blocks = (cache.blocks || []).filter(b => b.id !== id);
    if (CLOUD) rest('doctor_blocks?id=eq.' + id, { method: 'DELETE', prefer: 'return=minimal' }).catch(fail);
  }

  /* ---------------- запись пациента по ссылке ---------------- */
  async function appointmentByToken(token) {
    if (!token) return null;
    if (!CLOUD) {
      const a = cache.appointments.find(x => x.token === token);
      if (!a) return null;
      /* у заявки «любой свободный» врач ещё не назначен — не показываем заглушку */
      return { id: a.id, date: a.date, time: a.time, status: a.status, service: a.service,
               doctorName: a.doctor ? doctorName(a.doctor) : '', name: a.name,
               comment: a.comment, duration: a.duration || 60, autoAssign: !a.doctor };
    }
    const rows = await rpc('appointment_by_token', { p_token: token });
    const r = rows && rows[0];
    if (!r) return null;
    return {
      id: r.id, date: r.appt_date, time: r.appt_time, status: r.status,
      service: r.service, doctorName: r.doctor_name || '', name: r.patient_name,
      comment: r.comment, duration: r.duration_min || 60,
      autoAssign: !r.doctor_name
    };
  }

  async function cancelByToken(token) {
    if (!CLOUD) {
      const a = cache.appointments.find(x => x.token === token);
      if (!a) return false;
      a.status = 'cancel';
      lsWrite(K.appts, cache.appointments);
      return true;
    }
    return await rpc('cancel_appointment', { p_token: token });
  }

  /* ---------------- приём заявки врачом ---------------- */

  /* Атомарно: двое нажали «Принять» одновременно — второй получит
     «уже взяли», а запись останется целой. Всё решает база. */
  async function claimAppointment(id, doctorId) {
    if (!CLOUD) {
      const a = cache.appointments.find(x => x.id === id);
      if (!a) return { ok: false, reason: 'not_found' };
      const my = doctorId || (me && me.doctorId) || a.doctor;
      if (a.doctor && a.doctor !== my) return { ok: false, reason: 'taken' };
      const clash = cache.appointments.some(x =>
        x.id !== id && x.date === a.date && x.time === a.time && x.status !== 'cancel');
      if (clash && !a.doctor) return { ok: false, reason: 'busy' };
      a.doctor = my;
      a.status = 'confirmed';
      a.autoAssign = false;
      lsWrite(K.appts, cache.appointments);
      return { ok: true, reason: 'claimed', doctor_id: my };
    }

    const r = await rpc('claim_appointment', { p_id: id });
    if (r && r.ok) {
      const i = cache.appointments.findIndex(x => x.id === id);
      if (i >= 0) {
        cache.appointments[i] = Object.assign({}, cache.appointments[i], {
          doctor: r.doctor_id || (me && me.doctorId),
          status: 'confirmed',
          autoAssign: false,
          claimedAt: new Date().toISOString()
        });
      }
    }
    return r || { ok: false, reason: 'error' };
  }

  /* Админ назначает врача на заявку «любой свободный» */
  async function assignAppointment(id, doctorId) {
    if (!CLOUD) {
      const a = cache.appointments.find(x => x.id === id);
      if (!a) return { ok: false, reason: 'not_found' };
      const busy = cache.appointments.some(x =>
        x.id !== id && x.date === a.date &&
        x.time === a.time && x.status !== 'cancel');
      if (busy) return { ok: false, reason: 'busy' };
      a.doctor = doctorId; a.status = 'confirmed'; a.autoAssign = false;
      lsWrite(K.appts, cache.appointments);
      return { ok: true, reason: 'assigned' };
    }

    const r = await rpc('assign_appointment', { p_id: id, p_doctor: doctorId });
    if (r && r.ok) {
      const i = cache.appointments.findIndex(x => x.id === id);
      if (i >= 0) {
        cache.appointments[i] = Object.assign({}, cache.appointments[i], {
          doctor: doctorId, status: 'confirmed', autoAssign: false
        });
      }
    }
    return r || { ok: false, reason: 'error' };
  }

  /* Отмена сотрудником. Пациент отменяет по своей ссылке — cancelByToken. */
  async function cancelBooking(id, reason) {
    if (!CLOUD) {
      const a = cache.appointments.find(x => x.id === id);
      if (!a) return { ok: false, reason: 'not_found' };
      a.status = 'cancel';
      a.cancelledBy = 'staff';
      a.cancelReason = reason || '';
      lsWrite(K.appts, cache.appointments);
      return { ok: true, reason: 'cancelled' };
    }

    const r = await rpc('cancel_booking', { p_id: id, p_reason: reason || null });
    if (r && r.ok) {
      const i = cache.appointments.findIndex(x => x.id === id);
      if (i >= 0) {
        cache.appointments[i] = Object.assign({}, cache.appointments[i], {
          status: 'cancel', cancelledBy: 'staff', cancelReason: reason || ''
        });
      }
    }
    return r || { ok: false, reason: 'error' };
  }

  /* Кто свободен в это время — по данным базы */
  async function freeDoctors(date, time) {
    if (!CLOUD) {
      return publicDoctors()
        .filter(d => !cache.appointments.some(a =>
          (a.doctor === d.id || !a.doctor) && a.date === date && a.time === time && a.status !== 'cancel'))
        .map(d => ({ id: d.id, name: d.name }));
    }
    const rows = await rpc('free_doctors', { p_date: date, p_time: time });
    return (rows || []).map(r => ({ id: r.doctor_id, name: r.doctor_name }));
  }

  async function rescheduleByToken(token, isoDate, hhmm) {
    if (!CLOUD) {
      const a = cache.appointments.find(x => x.token === token);
      if (!a) return false;
      a.date = isoDate; a.time = hhmm; a.status = 'new';
      lsWrite(K.appts, cache.appts || cache.appointments);
      return true;
    }
    return await rpc('reschedule_appointment', { p_token: token, p_date: isoDate, p_time: hhmm });
  }

  /* ---------------- подтверждение номера ---------------- */

  const digitsOf = (v) => String(v || '').replace(/\D/g, '');
  const tail9 = (v) => digitsOf(v).slice(-9);

  async function startVerification(phone) {
    if (!CLOUD) {
      // демо: номер считается подтверждённым сразу
      return 'VERIFIED';
    }
    return await rpc('start_verification', { p_phone: String(phone || '') });
  }

  async function checkVerification(code) {
    if (!CLOUD) return [{ status: 'verified', phone: String(code || '') }];
    const rows = await rpc('check_verification', { p_code: String(code || '') });
    return rows || [{ status: 'expired', phone: '' }];
  }

  async function bookingQuota(phone) {
    if (!CLOUD) {
      const n = cache.appointments.filter(a =>
        tail9(a.phone) === tail9(phone) &&
        a.status !== 'cancel' &&
        a.date >= todayISO()
      ).length;
      return [{ active: n, allowed: 2, can_book: n < 2 }];
    }
    const rows = await rpc('booking_quota', { p_phone: String(phone || '') });
    return rows && rows[0] ? rows : [{ active: 0, allowed: 2, can_book: true }];
  }

  /* привязка чата сотрудника к уведомлениям */
  async function tgLink() {
    const code = 'S' + Math.random().toString(36).slice(2, 9).toUpperCase();
    if (!CLOUD) return code;
    /* В сессии лежит user_id, а не user: объект user не сохраняется в localStorage,
       поэтому session.user всегда undefined и staff_user уходил null — RLS отклонял вставку. */
    if (!session || !session.user_id) {
      throw new Error('Сессия истекла — войдите в кабинет заново.');
    }
    await rest('staff_tg_links', {
      method: 'POST', prefer: 'return=minimal', what: 'Привязка Telegram',
      body: { code, staff_user: session.user_id }
    });
    return code;
  }

  async function myStaff() {
    if (!CLOUD || !session) return null;
    try {
      const rows = await rest('staff?select=telegram_chat_id,notify_new,notify_day,notify_hour&user_id=eq.' +
        session.user_id);
      return rows && rows[0] ? rows[0] : null;
    } catch (e) { return null; }
  }

  function storageUsage() {
    if (CLOUD) return 0;
    let bytes = 0;
    try {
      for (const k in localStorage) {
        if (Object.prototype.hasOwnProperty.call(localStorage, k) && k.indexOf('aktish_') === 0) {
          bytes += (localStorage.getItem(k) || '').length * 2;
        }
      }
    } catch (e) {}
    return bytes;
  }

  return {
    /* режим */
    get isCloud() { return CLOUD; },
    get mode() { return CLOUD ? 'cloud' : 'local'; },
    get version() { return VERSION; },
    get configReason() { return CONFIG_REASON; },
    diagnose: () => ({
      mode: CLOUD ? 'cloud' : 'local',
      version: VERSION,
      url: URL_CLEAN || '(пусто)',
      keyLength: KEY_CLEAN.length,
      reason: CONFIG_REASON || 'подключено',
      secretKeyDetected: SECRET_KEY,
      hint: CLOUD
        ? 'Данные идут из Supabase. Если списки пустые — проверьте, выполнен ли 001_init.sql.'
        : 'Впишите url и anonKey в js/config.js и задеплойте заново.'
    }),
    init, refresh, seed,
    /* справочники и настройки */
    get CATEGORIES() { return CATEGORIES; },
    get SERVICES() { return SERVICES; },
    get CLINIC() { return settings(); },
    getServices,
    /* врачи */
    get DOCTORS() { return publicDoctors(); },
    getDoctors, publicDoctors, getDoctor, doctorById, doctorName,
    addDoctor, updateDoctor, deleteDoctor, restoreDoctor,
    /* работы */
    getWorks, addWork, updateWork, deleteWork,
    /* записи */
    getAppointments, addAppointment, updateAppointment, removeAppointment,
    /* пациенты */
    getPatients, getPatient, addPatient, updatePatient,
    findPatientByPhone, patientCard, cardFor, loadPatientIndex,
    /* авторизация */
    login, logout, refreshSession,
    get me() { return me; },
    get isAuthed() { return !!me; },
    isAdmin: () => !!(me && me.role === 'admin'),
    /* календарь: воскресенье закрыто */
    dayOfWeek, isClosedDay, nextOpenDay,
    currentDoctor: () => (me && me.doctor) ? me.doctor : null,
    /* время и слоты */
    freeSlots, busySlots, daySlots, loadBlocks, addBlock, removeBlock,
    get BLOCKS() { return (cache.blocks || []).slice(); },
    get BUSY() { return (cache.busy || []).slice(); },
    /* самообслуживание пациента */
    appointmentByToken, cancelByToken, rescheduleByToken,
    claimAppointment, assignAppointment, cancelBooking, freeDoctors,
    /* подтверждение номера и уведомления */
    startVerification, checkVerification, bookingQuota, tgLink, myStaff,
    /* фото и утилиты */
    uploadPhoto, readImageFile, compressImage, storageUsage,
    toMin, fromMin,
    todayISO, addDaysISO, formatDate, humanDay, normalizePhone, uid,
    setErrorHandler: (fn) => { if (typeof fn === 'function') onError = fn; }
  };
})();

/* доступ из консоли браузера для отладки */
window.AKTISH = AKTISH;
