/* Implantatas — общий слой данных: врачи, работы, записи, пациенты */
const AKTISH = (() => {
  const KEY_APPTS = 'aktish_appointments_v1';
  const KEY_PATIENTS = 'aktish_patients_v1';
  const KEY_DOCTORS = 'aktish_doctors_v1';
  const KEY_WORKS = 'aktish_works_v1';
  const KEY_SEED = 'aktish_seeded_v1';

  const DEFAULT_DOCTORS = [
    { id: 'aman',    name: 'Аман Жергезбаев', role: 'Главный врач · ортопед, имплантолог', desc: 'Стаж 14 лет. Имплантация, протезирование, сложные случаи.', photo: 'assets/doc-aman.svg',    pin: '1111' },
    { id: 'aigul',   name: 'Айгуль Сыдыкова', role: 'Терапевт · эндодонтист',              desc: 'Стаж 9 лет. Лечение каналов, реставрация зубов.',           photo: 'assets/doc-aigul.svg',   pin: '1111' },
    { id: 'daniyar', name: 'Данияр Осмонов',  role: 'Хирург · имплантолог',                desc: 'Стаж 11 лет. Удаление, имплантация, костная пластика.',     photo: 'assets/doc-daniyar.svg', pin: '1111' },
    { id: 'aizhan',  name: 'Айжан Маматова',  role: 'Детский стоматолог',                  desc: 'Стаж 7 лет. Дети с 1 года, лечение без страха.',            photo: 'assets/doc-aizhan.svg',  pin: '1111' }
  ];

  const DEFAULT_WORKS = [
    { id: 'w1', title: 'Реставрация фронтальных зубов', category: 'Лечение',       desc: 'Композитная реставрация, 2 визита', image: 'assets/photos/work-1.jpg' },
    { id: 'w2', title: 'Имплантация + коронка',          category: 'Имплантация',   desc: 'Имплант Osstem, коронка из циркония', image: 'assets/photos/work-2.jpg' },
    { id: 'w3', title: 'Керамические виниры',            category: 'Виниры',        desc: '6 виниров, цифровое моделирование улыбки', image: 'assets/photos/work-3.jpg' }
  ];

  const CATEGORIES = ['Лечение', 'Имплантация', 'Протезирование', 'Виниры', 'Ортодонтия', 'Чистка', 'Детское'];

  /* Контакты клиники — меняются в одном месте */
  const CLINIC = {
    name: 'Implantatas',
    tagline: 'имплантология · стоматология',
    phone: '+996 770 54 77 97',                 // мобильный, он же WhatsApp
    phoneHref: '+996770547797',
    phone2: '+996 (312) 54-79-97',              // городской
    phone2Href: '+996312547997',
    whatsapp: '996770547797',
    instagram: '@implantatas',
    instagramUrl: 'https://www.instagram.com/implantatas',
    address: 'ул. Жусупа Абдрахманова, 307',
    addressNote: 'цокольный этаж · Октябрьский район',
    city: 'Бишкек, 720005',
    mapUrl: 'https://2gis.kg/bishkek/search/%D0%90%D0%B1%D0%B4%D1%80%D0%B0%D1%85%D0%BC%D0%B0%D0%BD%D0%BE%D0%B2%D0%B0%20307',
    mapUrlGoogle: 'https://www.google.com/maps/search/?api=1&query=Implantatas+%D0%91%D0%B8%D1%88%D0%BA%D0%B5%D0%BA+%D0%90%D0%B1%D0%B4%D1%80%D0%B0%D1%85%D0%BC%D0%B0%D0%BD%D0%BE%D0%B2%D0%B0+307'
  };

  const SERVICES = [
    'Консультация', 'Лечение кариеса', 'Чистка и профилактика', 'Имплантация',
    'Коронки и протезы', 'Брекеты и элайнеры', 'Детский приём', 'Болит зуб — срочно'
  ];

  /* --- хранилище --- */
  let memory = {};
  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) return JSON.parse(raw);
      if (key in memory) return memory[key];
    } catch (e) { /* приватный режим / file:// */ }
    return key in memory ? memory[key] : fallback;
  }
  function write(key, value) {
    memory[key] = value;
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
    return value;
  }

  /* --- утилиты --- */
  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function todayISO() {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }
  function addDaysISO(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }
  const MONTHS = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  function formatDate(iso) {
    if (!iso) return '—';
    const p = String(iso).split('-');
    if (p.length < 3) return iso;
    return `${Number(p[2])} ${MONTHS[Number(p[1]) - 1]} ${p[0]}`;
  }
  function humanDay(iso) {
    if (iso === todayISO()) return 'Сегодня';
    if (iso === addDaysISO(1)) return 'Завтра';
    if (iso === addDaysISO(-1)) return 'Вчера';
    return formatDate(iso);
  }
  function normalizePhone(v) { return String(v || '').replace(/[^\d+]/g, ''); }

  /* --- ВРАЧИ --- */
  function allDoctors() {
    const list = read(KEY_DOCTORS, null);
    if (Array.isArray(list)) return list;   // пустой список — это тоже ответ, демо не подмешиваем
    return DEFAULT_DOCTORS.map(d => Object.assign({ active: true, deleted: false }, d));
  }
  function saveDoctors(list) { return write(KEY_DOCTORS, list); }
  function getDoctors() { return allDoctors().filter(d => !d.deleted); }
  function publicDoctors() { return allDoctors().filter(d => !d.deleted && d.active !== false); }
  function getDoctor(id) { return allDoctors().find(d => d.id === id) || null; }
  function doctorById(id) {
    const d = getDoctor(id);
    return d || { id: 'any', name: 'Любой свободный', role: '', photo: '', pin: '' };
  }
  function doctorName(id) {
    const d = getDoctor(id);
    if (!d) return 'Врач удалён';
    return d.name;
  }
  function addDoctor(data) {
    const list = allDoctors();
    const doctor = Object.assign({
      id: uid('doc'), name: '', role: '', desc: '', photo: '',
      pin: '1111', active: true, deleted: false, createdAt: new Date().toISOString()
    }, data);
    list.push(doctor);
    saveDoctors(list);
    return doctor;
  }
  function updateDoctor(id, patch) {
    const list = allDoctors().map(d => d.id === id ? Object.assign({}, d, patch) : d);
    saveDoctors(list);
    return getDoctor(id);
  }
  function deleteDoctor(id) {
    // помечаем удалённым: имя остаётся в истории записей и визитов
    const list = allDoctors().map(d => d.id === id ? Object.assign({}, d, { deleted: true, active: false }) : d);
    saveDoctors(list);
  }
  function restoreDoctor(id) {
    const list = allDoctors().map(d => d.id === id ? Object.assign({}, d, { deleted: false, active: true }) : d);
    saveDoctors(list);
  }

  /* --- РАБОТЫ (галерея) --- */
  function getWorks(onlyActive) {
    const list = read(KEY_WORKS, null);
    const arr = Array.isArray(list) ? list : DEFAULT_WORKS.map(w => Object.assign({ active: true }, w));
    return (onlyActive ? arr.filter(w => w.active !== false) : arr)
      .slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }
  function saveWorks(list) { return write(KEY_WORKS, list); }
  function addWork(data) {
    const list = getWorks(false);
    const work = Object.assign({
      id: uid('w'), title: '', category: 'Лечение', desc: '', image: '',
      active: true, createdAt: new Date().toISOString()
    }, data);
    list.unshift(work);
    saveWorks(list);
    return work;
  }
  function updateWork(id, patch) {
    const list = getWorks(false).map(w => w.id === id ? Object.assign({}, w, patch) : w);
    saveWorks(list);
    return list.find(w => w.id === id);
  }
  function deleteWork(id) {
    saveWorks(getWorks(false).filter(w => w.id !== id));
  }

  /* --- ЗАПИСИ --- */
  function getAppointments() { return read(KEY_APPTS, []); }
  function saveAppointments(list) { return write(KEY_APPTS, list); }
  function addAppointment(data) {
    const list = getAppointments();
    const appt = Object.assign({
      id: uid('ap'), status: 'new', createdAt: new Date().toISOString(), source: 'site'
    }, data);
    if (appt.doctor && !appt.doctorName) appt.doctorName = doctorName(appt.doctor);
    list.push(appt);
    saveAppointments(list);
    return appt;
  }
  function updateAppointment(id, patch) {
    const list = getAppointments().map(a => a.id === id ? Object.assign({}, a, patch) : a);
    saveAppointments(list);
    return list;
  }
  function removeAppointment(id) {
    saveAppointments(getAppointments().filter(a => a.id !== id));
  }

  /* --- ПАЦИЕНТЫ --- */
  function getPatients() { return read(KEY_PATIENTS, []); }
  function savePatients(list) { return write(KEY_PATIENTS, list); }
  function getPatient(id) { return getPatients().find(p => p.id === id) || null; }
  function addPatient(data) {
    const list = getPatients();
    const patient = Object.assign({
      id: uid('p'), createdAt: new Date().toISOString(), visits: []
    }, data);
    list.unshift(patient);
    savePatients(list);
    return patient;
  }
  function updatePatient(id, patch) {
    const list = getPatients().map(p => p.id === id ? Object.assign({}, p, patch) : p);
    savePatients(list);
    return getPatient(id);
  }

  /* --- изображения --- */
  function readImageFile(file, maxWidth) {
    const limit = maxWidth || 1200;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(reader.result); // не картинка — отдаём как есть
        img.onload = () => {
          try {
            const scale = Math.min(1, limit / img.width);
            const w = Math.round(img.width * scale);
            const h = Math.round(img.height * scale);
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          } catch (e) { resolve(reader.result); }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function storageUsage() {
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

  /* --- демо-данные --- */
  function seed() {
    if (!Array.isArray(read(KEY_DOCTORS, null))) saveDoctors(DEFAULT_DOCTORS.map(d => Object.assign({ active: true, deleted: false }, d)));
    if (!Array.isArray(read(KEY_WORKS, null))) {
      const now = Date.now();
      saveWorks(DEFAULT_WORKS.map((w, i) => Object.assign(
        { active: true, createdAt: new Date(now - i * 60000).toISOString() }, w
      )));
    }

    if (read(KEY_SEED, false)) return;
    const doctors = getDoctors();

    const patients = [
      {
        id: 'p_demo1', name: 'Айгуль Керимова', phone: '+996 555 120 340', birth: '1992-04-18',
        doctor: (doctors[1] || doctors[0] || {}).id, allergy: 'Лидокаин', notes: 'Боится бормашины, нужна седация.',
        createdAt: new Date().toISOString(),
        visits: [
          { id: 'v1', date: addDaysISO(-40), doctor: (doctors[1] || doctors[0] || {}).id, tooth: '36', complaint: 'Боль при накусывании', diagnosis: 'Хронический пульпит', treatment: 'Пломбирование каналов, 2 визита', sum: '4 200 сом' },
          { id: 'v2', date: addDaysISO(-5), doctor: (doctors[0] || {}).id, tooth: '—', complaint: 'Профосмотр', diagnosis: 'Здоров', treatment: 'Чистка Air Flow, рекомендации', sum: '2 500 сом' }
        ]
      },
      {
        id: 'p_demo2', name: 'Данияр Асанов', phone: '+996 700 884 512', birth: '1985-11-02',
        doctor: (doctors[2] || doctors[0] || {}).id, allergy: 'нет', notes: 'Имплантация 46 зуба, 2 этап через 3 месяца.',
        createdAt: new Date().toISOString(),
        visits: [
          { id: 'v3', date: addDaysISO(-70), doctor: (doctors[2] || doctors[0] || {}).id, tooth: '46', complaint: 'Отсутствует зуб', diagnosis: 'Дефект зубного ряда', treatment: 'Установлен имплант Osstem 4.5×10', sum: '32 000 сом' }
        ]
      },
      {
        id: 'p_demo3', name: 'Айжан Маматова (ребёнок)', phone: '+996 559 442 118', birth: '2018-06-21',
        doctor: (doctors[3] || doctors[0] || {}).id, allergy: 'нет', notes: 'Первый визит прошёл спокойно, приходит с мамой.',
        createdAt: new Date().toISOString(),
        visits: [
          { id: 'v4', date: addDaysISO(-15), doctor: (doctors[3] || doctors[0] || {}).id, tooth: '75', complaint: 'Кариозное пятно', diagnosis: 'Кариес в стадии пятна', treatment: 'Серебрение, фторирование', sum: '1 500 сом' }
        ]
      }
    ];

    const d0 = (doctors[0] || {}).id, d1 = (doctors[1] || doctors[0] || {}).id,
          d2 = (doctors[2] || doctors[0] || {}).id, d3 = (doctors[3] || doctors[0] || {}).id;

    const appointments = [
      { id: 'ap_demo1', name: 'Айгуль Керимова', phone: '+996 555 120 340', doctor: d1, service: 'Лечение кариеса', date: todayISO(), time: '10:00', comment: 'Продолжение лечения 36 зуба', status: 'confirmed', source: 'cabinet', createdAt: new Date().toISOString() },
      { id: 'ap_demo2', name: 'Нурлан Сыдыков', phone: '+996 772 330 190', doctor: d0, service: 'Имплантация', date: todayISO(), time: '13:00', comment: 'Консультация по импланту', status: 'new', source: 'site', createdAt: new Date().toISOString() },
      { id: 'ap_demo3', name: 'Гульнара О.', phone: '+996 500 771 224', doctor: d0, service: 'Брекеты и элайнеры', date: todayISO(), time: '16:00', comment: 'Хочет узнать стоимость', status: 'confirmed', source: 'site', createdAt: new Date().toISOString() },
      { id: 'ap_demo4', name: 'Эрмек Токтогулов', phone: '+996 707 208 663', doctor: d2, service: 'Болит зуб — срочно', date: addDaysISO(1), time: '11:00', comment: 'Опухла щека слева', status: 'new', source: 'site', createdAt: new Date().toISOString() },
      { id: 'ap_demo5', name: 'Айжан Маматова (ребёнок)', phone: '+996 559 442 118', doctor: d3, service: 'Детский приём', date: addDaysISO(2), time: '15:00', comment: 'Плановый осмотр', status: 'confirmed', source: 'cabinet', createdAt: new Date().toISOString() }
    ];

    if (!read(KEY_PATIENTS, []).length) savePatients(patients);
    if (!read(KEY_APPTS, []).length) saveAppointments(appointments);
    write(KEY_SEED, true);
  }

  const api = {
    CATEGORIES, SERVICES, CLINIC,
    /* врачи */
    getDoctors, publicDoctors, getDoctor, doctorById, doctorName,
    addDoctor, updateDoctor, deleteDoctor, restoreDoctor,
    /* работы */
    getWorks, addWork, updateWork, deleteWork,
    /* записи и пациенты */
    getAppointments, addAppointment, updateAppointment, removeAppointment,
    getPatients, getPatient, addPatient, updatePatient, savePatients,
    /* утилиты */
    todayISO, addDaysISO, formatDate, humanDay,
    normalizePhone, uid, seed, readImageFile, storageUsage
  };

  /* совместимость: AKTISH.DOCTORS всегда отдаёт врачей на сайте */
  Object.defineProperty(api, 'DOCTORS', { get: () => publicDoctors(), enumerable: true });

  return api;
})();
