/* Implantatas — кабинет врача */
(function () {

  const SESSION_KEY = 'aktish_session_v1';
  const state = {
    doctor: null,
    route: 'overview',
    patientId: null,
    apptFilter: 'mine',   // mine | all
    q: '',
    apptFormOpen: false,
    patientFormOpen: false,
    editPatient: false,
    visitFormOpen: false,
    prefill: null        // имя/телефон при создании карточки из записи
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const view = $('#view');
  const toastEl = $('#toast');

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const digits = (s) => String(s || '').replace(/\D/g, '');

  /* Кто ставит врача в записи:
       админ  — выбирает любого;
       врач   — только себя, поле подменено надписью. */
  function doctorPicker(note) {
    if (AKTISH.isAdmin()) {
      return `<select name="doctor">${AKTISH.publicDoctors()
        .map(d => `<option value="${esc(d.id)}" ${d.id === state.doctor.id ? 'selected' : ''}>${esc(d.name)}</option>`)
        .join('')}</select>`;
    }
    return `<input type="hidden" name="doctor" value="${esc(state.doctor.id)}">
      <div class="field-static">${esc(state.doctor.name)}<small>${esc(note || 'запись идёт на вас')}</small></div>`;
  }
  const byTime = (a, b) => (a.time || '').localeCompare(b.time || '');

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('is-visible');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
  }

  /* ---------------- сессия ---------------- */
  function readSession() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; }
  }
  function writeSession(data) {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(data)); } catch (e) {}
  }

  function initLogin() {
    const cloud = AKTISH.isCloud;
    const doctorField = $('#doctorField');
    const emailField = $('#emailField');
    const pinLabel = $('#pinLabel');
    const hint = $('#loginHint');
    const select = $('#loginDoctor');
    const pin = $('#loginPin');
    const err = $('#loginError');

    if (cloud) {
      if (doctorField) doctorField.hidden = true;
      if (emailField) emailField.hidden = false;
      if (pinLabel) pinLabel.textContent = 'Пароль';
      if (hint) hint.textContent = 'Вход по почте и паролю, которые выдал администратор клиники.';
      pin.removeAttribute('maxlength');
      pin.setAttribute('type', 'password');
      pin.setAttribute('placeholder', '••••••••');
    } else {
      const doctors = AKTISH.publicDoctors();
      select.innerHTML = doctors.length
        ? doctors.map(d => `<option value="${esc(d.id)}">${esc(d.name)} — ${esc(d.role || 'врач')}</option>`).join('')
        : '<option value="">Нет доступных врачей</option>';
      if (hint) hint.innerHTML = 'Демо-режим: вход по PIN (1111). ' +
        '<b style="color:#c2410c">Supabase не подключён</b> — ' + esc(AKTISH.configReason) + '.';
    }

    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      err.style.display = 'none';

      if (cloud) {
        const email = (($('#loginEmail') || {}).value || '').trim();
        const password = pin.value;
        if (!email || !password) {
          err.textContent = 'Заполните почту и пароль';
          err.style.display = 'block';
          return;
        }
        try {
          await AKTISH.login(email, password);
          const doc = AKTISH.currentDoctor();
          if (!doc) {
            err.textContent = 'Аккаунт не привязан к врачу. Обратитесь к администратору.';
            err.style.display = 'block';
            return;
          }
          state.doctor = doc;
          enterApp();
        } catch (ex) {
          err.textContent = ex.message || 'Не удалось войти';
          err.style.display = 'block';
          pin.value = '';
          pin.focus();
        }
        return;
      }

      const doc = AKTISH.publicDoctors().find(d => d.id === select.value);
      if (!doc || pin.value.trim() !== (doc.pin || '1111')) {
        err.style.display = 'block';
        pin.value = '';
        pin.focus();
        return;
      }
      state.doctor = doc;
      writeSession({ id: doc.id });
      enterApp();
    });
  }

  function enterApp() {
    $('#authScreen').hidden = true;
    $('#appShell').hidden = false;
    $('#meName').textContent = state.doctor.name;
    $('#meRole').textContent = state.doctor.role || 'врач';
    $('#mePhoto').src = state.doctor.photo || 'assets/doc-aman.svg';
    if (!location.hash) location.hash = '#/overview';
    routeFromHash();
  }

  function logout() {
    try { AKTISH.logout(); } catch (e) {}
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
    location.href = 'index.html';
  }

  /* ---------------- маршрутизация ---------------- */
  function routeFromHash() {
    const h = (location.hash || '#/overview').replace(/^#\/?/, '');
    const parts = h.split('/').filter(Boolean);
    state.route = parts[0] || 'overview';
    state.patientId = parts[0] === 'patient' ? parts[1] : null;
    if (state.patientId !== state._lastPatient) {
      state.visitFormOpen = false;
      state.editPatient = false;
      state._lastPatient = state.patientId;
    }
    render();
  }

  /* ---------------- данные ---------------- */
  function myAppointments() {
    const all = AKTISH.getAppointments();
    if (state.apptFilter === 'all') return all;
    /* к «моим» добавляем заявки без врача — их может принять любой */
    return all.filter(a => a.doctor === state.doctor.id || !a.doctor);
  }

  function patientByPhone(phone) {
    const d = digits(phone);
    if (d.length < 6) return null;
    return AKTISH.getPatients().find(p => digits(p.phone).slice(-9) === d.slice(-9)) || null;
  }

  /* Метка рядом с именем: сразу видно, есть ли у пациента карточка. */
  function cardFlag(card) {
    return card
      ? `<span class="flag flag--ok">карточка</span>`
      : `<span class="flag flag--none">нет карточки</span>`;
  }

  function matchesQuery(p, q) {
    if (!q) return true;
    if ((p.name || '').toLowerCase().includes(q)) return true;
    const dq = digits(q);
    return dq.length >= 3 && digits(p.phone).includes(dq);
  }

  function buildNotifications(list) {
    const today = AKTISH.todayISO();
    const tomorrow = AKTISH.addDaysISO(1);
    const out = [];
    list.forEach(a => {
      if (a.status === 'new') {
        out.push({
          kind: 'is-new', icon: '!', id: a.id, appt: a, priority: 0,
          title: 'Новая заявка — ' + a.name,
          text: `${AKTISH.humanDay(a.date)}, ${a.time} · ${a.service}` + (a.comment ? ' · ' + a.comment : '')
        });
      } else if (a.status === 'confirmed' && a.date === today) {
        out.push({
          kind: 'is-today', icon: '◷', id: a.id, appt: a, priority: 1,
          title: 'Сегодня приём — ' + a.name,
          text: `${a.time} · ${a.service} · ${AKTISH.doctorName(a.doctor)}`
        });
      } else if (a.status === 'confirmed' && a.date === tomorrow) {
        out.push({
          kind: '', icon: '→', id: a.id, appt: a, priority: 2,
          title: 'Завтра запись — ' + a.name,
          text: `${a.time} · ${a.service}`
        });
      }
    });
    return out.sort((x, y) => x.priority - y.priority || byTime(x.appt, y.appt));
  }

  function statusBadge(status) {
    const map = {
      'new': ['status--new', 'новая'],
      'confirmed': ['status--confirmed', 'подтверждена'],
      'done': ['status--done', 'пришёл'],
      'cancel': ['status--cancel', 'отменена']
    };
    const m = map[status] || map.new;
    return `<span class="status ${m[0]}">${m[1]}</span>`;
  }

  /* ---------------- отрисовка ---------------- */
  function render() {
    if (!state.doctor) return;
    document.querySelectorAll('[data-tab]').forEach(t => {
      const key = t.getAttribute('data-tab');
      const active = key === state.route || (state.route === 'patient' && key === 'patients');
      t.classList.toggle('is-active', active);
    });

    const newCount = AKTISH.getAppointments()
      .filter(a => a.doctor === state.doctor.id && a.status === 'new').length;
    const badge = $('#notifCount');
    badge.textContent = newCount;
    badge.hidden = newCount === 0;

    if (state.route === 'appointments') view.innerHTML = renderAppointments();
    else if (state.route === 'schedule') view.innerHTML = renderSchedule();
    else if (state.route === 'patients') view.innerHTML = renderPatients();
    else if (state.route === 'patient') view.innerHTML = renderPatientCard(state.patientId);
    else view.innerHTML = renderOverview();

    bindLocal();
  }

  /* ----- обзор ----- */
  function renderOverview() {
    /* «любой свободный» — общая заявка: её видит каждый врач */
    const list = AKTISH.getAppointments()
      .filter(a => a.doctor === state.doctor.id || !a.doctor);
    const today = AKTISH.todayISO();
    const todays = list.filter(a => a.date === today && a.status !== 'cancel').sort(byTime);
    const notifications = buildNotifications(list);
    const patients = AKTISH.getPatients();
    const newCount = list.filter(a => a.status === 'new').length;

    /* Деньги: суммы визитов этого врача. amount в базе — numeric, sumValue считает store.js */
    const myVisits = [];
    patients.forEach(p => (p.visits || []).forEach(v => {
      if (v.doctor === state.doctor.id) myVisits.push(v);
    }));
    const monday = (function () {
      const d = new Date(today + 'T00:00:00');
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    })();
    const monthStart = today.slice(0, 8) + '01';
    const sumFrom = (from) => myVisits
      .filter(v => String(v.date) >= from)
      .reduce((acc, v) => acc + (v.sumValue || 0), 0);
    const money = (n) => n.toLocaleString('ru-RU') + ' сом';
    const weekSum = sumFrom(monday), monthSum = sumFrom(monthStart);

    const notifHtml = notifications.length
      ? notifications.slice(0, 6).map(n => `
        <div class="alert ${n.kind}">
          <div class="ico">${n.icon}</div>
          <div class="alert-body">
            <b>${esc(n.title)}</b>
            <span>${esc(n.text)}</span>
          </div>
          <div class="alert-actions">
            ${n.appt.status === 'new' ? `<button class="btn btn--soft btn--sm" data-action="confirm" data-id="${n.id}">Подтвердить</button>` : ''}
            <button class="btn btn--ghost btn--sm" data-action="open-card" data-id="${n.id}">Карточка</button>
          </div>
        </div>`).join('')
      : `<div class="empty">Пока нет уведомлений. Новые заявки с сайта появятся здесь автоматически.</div>`;

    const todayHtml = todays.length
      ? todays.map(a => {
          const p = AKTISH.cardFor(a.phone);
          return `
          <div class="list-item">
            <div class="time">${esc(a.time)}</div>
            <div class="li-body">
              <b><button type="button" class="li-name" data-action="open-card" data-id="${a.id}"
                   title="${p ? 'Открыть карточку пациента' : 'Карточки ещё нет — создать'}">${esc(a.name)}</button>${cardFlag(p)}</b>
              <span>${esc(a.service)} · ${esc(a.phone)}</span>
            </div>
            ${statusBadge(a.status)}
            <div class="alert-actions">
              ${a.status === 'new' ? `<button class="btn btn--soft btn--sm" data-action="confirm" data-id="${a.id}">Подтв.</button>` : ''}
              <button class="btn btn--ghost btn--sm" data-action="open-card" data-id="${a.id}">${p ? 'Открыть' : 'Создать карточку'}</button>
            </div>
          </div>`;
        }).join('')
      : `<div class="empty">На сегодня записей нет. Свободное время можно предложить пациенту по телефону.</div>`;

    return `
      <div class="page-grid">
        <div>
          <section class="panel">
            <div class="panel-head">
              <h3>Уведомления</h3>
              <span class="count">${notifications.length ? notifications.length + ' активных' : 'нет новых'}</span>
            </div>
            ${notifHtml}
          </section>

          <section class="panel">
            <div class="panel-head">
              <h3>Расписание на сегодня — ${AKTISH.formatDate(today)}</h3>
              <span class="count">${todays.length} приём(ов)</span>
            </div>
            ${todayHtml}
          </section>
        </div>

        <div>
          <section class="panel">
            <div class="stats">
              <div class="stat"><b>${todays.length}</b><span>приёмов сегодня</span></div>
              <div class="stat"><b>${newCount}</b><span>новых заявок</span></div>
              <div class="stat"><b>${patients.length}</b><span>пациентов в базе</span></div>
            </div>
            <div class="stats" style="margin-top:10px">
              <div class="stat"><b>${esc(money(weekSum))}</b><span>оплачено за неделю</span></div>
              <div class="stat"><b>${esc(money(monthSum))}</b><span>оплачено за месяц</span></div>
            </div>
          </section>

          <section class="panel">
            <div class="panel-head"><h3>Быстрые действия</h3></div>
            <div style="display:grid;gap:10px">
              <button class="btn btn--primary btn--block" data-action="goto-appointments-new">+ Записать пациента</button>
              <button class="btn btn--ghost btn--block" data-action="goto-patients-new">+ Новая карточка клиента</button>
              <button class="btn btn--ghost btn--block" data-action="goto-appointments">Все записи</button>
            </div>
          </section>

          <section class="panel">
            <div class="panel-head"><h3>Что видит врач</h3></div>
            <ul style="display:grid;gap:8px" class="small muted">
              <li>• заявки, отправленные с сайта, приходят сюда сразу;</li>
              <li>• напоминание о приёме — за день и в день визита;</li>
              <li>• история болезни хранится в карточке пациента.</li>
            </ul>
          </section>
        </div>
      </div>`;
  }

  /* ----- записи ----- */
  /* ---------------- график: кто когда занят ---------------- */

  function renderSchedule() {
    const date = state.scheduleDate || AKTISH.todayISO();
    const doctors = AKTISH.getDoctors().filter(d => d.active !== false);
    const me = AKTISH.me || {};
    const myDoc = (state.doctor && state.doctor.id) || me.doctorId;

    const belong = AKTISH.BLOCKS || [];
    const appts = AKTISH.getAppointments().filter(a => a.date === date && a.status !== 'cancel');
    /* занятость коллег — только время, без имён и телефонов */
    const busyAll = (AKTISH.BUSY || []).filter(b => b.date === date && b.status !== 'cancel');

    const cards = doctors.map(d => {
      const mine = d.id === myDoc;
      const own = (d.id === myDoc
        ? appts.filter(a => a.doctor === d.id)
        : busyAll.filter(b => b.doctor === d.id)).sort(byTime);
      const blocks = belong.filter(b => b.doctor === d.id && b.date === date);

      const rows = mine
        // свой врач видит полностью: кто, что, во сколько
        ? own.map(a => `
            <div class="list-item" style="padding:6px 0">
              <div class="time">${esc(a.time)}</div>
              <div class="li-body"><b>${esc(a.name)}</b>
                <span>${esc(a.service)}${a.comment ? ' · ' + esc(a.comment) : ''}</span></div>
            </div>`).join('')
        // чужие — только факт занятости
        : own.map(a => `
            <div class="list-item" style="padding:6px 0">
              <div class="time">${esc(a.time)}</div>
              <div class="li-body"><b>занято</b><span>приём</span></div>
            </div>`).join('');

      const blockRows = blocks.map(b => `
        <div class="list-item" style="padding:6px 0;opacity:.85">
          <div class="time">${esc(b.start)}</div>
          <div class="li-body"><b>занято</b><span>${esc(b.reason || 'личное время')} до ${esc(b.end)}</span></div>
        </div>`).join('');

      return `
        <div class="panel" style="margin-bottom:12px">
          <div class="panel-head" style="margin-bottom:6px">
            <h3>${esc(d.name)} ${mine ? '<span class="count">вы</span>' : ''}</h3>
            <span class="count">${own.length + blocks.length} занято</span>
          </div>
          ${rows || blockRows
            ? rows + blockRows
            : '<p class="muted small" style="margin:6px 0">Свободен весь день</p>'}
        </div>`;
    }).join('');

    const bot = (window.TELEGRAM || {}).bot || '';
    const tgPanel = `
      <section class="panel" style="margin-bottom:12px">
        <div class="panel-head" style="margin-bottom:6px">
          <h3>Уведомления в Telegram</h3>
        </div>
        ${state.tgCode
          ? `<p class="small" style="margin:0 0 10px">
               Откройте бота и нажмите «Старт» — чат привяжется сам:
             </p>
             <p style="margin:0 0 10px">
               <a class="btn btn--primary btn--sm" target="_blank" rel="noopener"
                  href="https://t.me/${esc(bot)}?start=${esc(state.tgCode)}">
                 Открыть @${esc(bot)}
               </a>
             </p>
             <p class="muted small" style="margin:0">Код: <b>${esc(state.tgCode)}</b></p>`
          : `<p class="muted small" style="margin:0 0 10px">
               Новая запись — сразу, затем за день и за час до приёма.
             </p>
             <button class="btn btn--primary btn--sm" data-action="tg-link">Подключить Telegram</button>`}
      </section>`;

    return `
      ${tgPanel}
      <section class="panel">
        <div class="panel-head">
          <h3>График на день</h3>
          <div style="display:flex;gap:8px;align-items:center">
            <button class="btn btn--ghost btn--sm" data-action="sch-prev">‹</button>
            <input type="date" id="schDate" value="${esc(date)}" style="padding:6px 10px;border:1px solid var(--line);border-radius:9px">
            <button class="btn btn--ghost btn--sm" data-action="sch-next">›</button>
          </div>
        </div>
        <p class="muted small" style="margin:0 0 14px">
          Чужие приёмы показаны только как «занято» — без имён и диагнозов.
        </p>
        ${cards}
      </section>`;
  }

  function renderAppointments() {
    const list = myAppointments().slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const groups = {};
    list.forEach(a => { (groups[a.date] = groups[a.date] || []).push(a); });

    const groupsHtml = Object.keys(groups).sort().map(date => `
      <div style="margin-bottom:18px">
        <div class="panel-head" style="margin-bottom:8px">
          <h3>${AKTISH.humanDay(date)} <span class="count">${AKTISH.formatDate(date)}</span></h3>
          <span class="count">${groups[date].length} зап.</span>
        </div>
        ${groups[date].sort(byTime).map(a => {
          const card = AKTISH.cardFor(a.phone);
          const pool = !a.doctor;
          return `
          <div class="list-item">
            <div class="time">${esc(a.time)}</div>
            <div class="li-body">
              <b><button type="button" class="li-name" data-action="open-card" data-id="${a.id}"
                   title="${card ? 'Открыть карточку пациента' : 'Карточки ещё нет — создать'}">${esc(a.name)}</button> ${statusBadge(a.status)}${pool ? '<span class="flag flag--pool">любой врач</span>' : ''}${cardFlag(card)}</b>
              <span>${esc(a.service)} · ${pool ? 'врач не назначен' : esc(AKTISH.doctorName(a.doctor))} · ${esc(a.phone)}${a.comment ? ' · ' + esc(a.comment) : ''}</span>
            </div>
            <div class="alert-actions">
              ${pool && a.status === 'new' ? `<button class="btn btn--soft btn--sm" data-action="claim" data-id="${a.id}">Принять</button>` : ''}
              ${!pool && a.status === 'new' ? `<button class="btn btn--soft btn--sm" data-action="confirm" data-id="${a.id}">Подтвердить</button>` : ''}
              ${a.status === 'confirmed' ? `<button class="btn btn--soft btn--sm" data-action="done" data-id="${a.id}">Пришёл</button>` : ''}
              <button class="btn btn--ghost btn--sm" data-action="open-card" data-id="${a.id}">Карточка</button>
              <button class="btn btn--danger btn--sm" data-action="cancel" data-id="${a.id}">Отменить</button>
            </div>
          </div>`;
        }).join('')}
      </div>`).join('');

    return `
      <section class="panel">
        <div class="panel-head">
          <h3>Записи</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="tab ${state.apptFilter === 'mine' ? 'is-active' : ''}" data-action="filter-mine" style="padding:7px 12px">Мои</button>
            <button class="tab ${state.apptFilter === 'all' ? 'is-active' : ''}" data-action="filter-all" style="padding:7px 12px">Все врачи</button>
            <button class="btn btn--primary btn--sm" data-action="toggle-appt-form">+ Добавить запись</button>
          </div>
        </div>

        ${state.apptFormOpen ? `
          <form id="apptForm" style="background:#fbfdfc;border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:16px">
            <div class="field-row">
              <div class="field"><label>Имя пациента</label><input name="name" required placeholder="Имя и фамилия"></div>
              <div class="field"><label>Телефон</label><input name="phone" required placeholder="+996 ___ ___ ___"></div>
            </div>
            <div class="field-row">
              <div class="field"><label>Врач</label>
                ${doctorPicker('пациент записывается к вам')}
              </div>
              <div class="field"><label>Услуга</label>
                <select name="service">${AKTISH.SERVICES.map(s => `<option>${esc(s)}</option>`).join('')}</select>
              </div>
            </div>
            <div class="field-row">
              <div class="field"><label>Дата</label><input name="date" type="date" value="${AKTISH.nextOpenDay(AKTISH.todayISO())}" required></div>
              <div class="field"><label>Время</label>
                <select name="time">${['09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00'].map(t => `<option>${t}</option>`).join('')}</select>
              </div>
            </div>
            <div class="field"><label>Комментарий</label><textarea name="comment" placeholder="Что беспокоит, договорённости"></textarea></div>
            <div class="save-bar">
              <button type="button" class="btn btn--ghost btn--sm" data-action="toggle-appt-form">Отмена</button>
              <button type="submit" class="btn btn--primary btn--sm">Сохранить запись</button>
            </div>
          </form>` : ''}

        ${list.length ? groupsHtml : `<div class="empty">Записей пока нет. Добавьте первую — или дождитесь заявки с сайта.</div>`}
      </section>`;
  }

  /* ----- пациенты ----- */
  function renderPatients() {
    const q = state.q.trim().toLowerCase();
    const patients = AKTISH.getPatients().filter(p => matchesQuery(p, q));

    const rows = patients.length ? patients.map(p => `
      <div class="patient-row" data-action="patient" data-id="${p.id}" style="cursor:pointer">
        <div class="ava">${esc((p.name || '?').trim().charAt(0).toUpperCase())}</div>
        <div class="pr-body">
          <b>${esc(p.name)}</b>
          <span>${esc(p.phone)} · визитов: ${(p.visits || []).length} · врач: ${esc(AKTISH.doctorName(p.doctor))}</span>
        </div>
        <span class="muted small">${p.visits && p.visits.length ? 'последний: ' + AKTISH.formatDate(p.visits[0].date) : 'нет визитов'}</span>
      </div>`).join('') : `<div class="empty">Ничего не найдено. Попробуйте другое имя или номер.</div>`;

    return `
      <section class="panel">
        <div class="panel-head">
          <h3>Пациенты <span class="count">${AKTISH.getPatients().length}</span></h3>
          <button class="btn btn--primary btn--sm" data-action="toggle-patient-form">+ Новый пациент</button>
        </div>

        <div class="search-row">
          <input id="patientSearch" placeholder="Поиск по имени или телефону" value="${esc(state.q)}">
        </div>

        ${state.patientFormOpen ? `
          <form id="newPatientForm" style="background:#fbfdfc;border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:16px">
            <div class="field-row">
              <div class="field"><label>Имя и фамилия</label><input name="name" required placeholder="ФИО пациента" value="${esc((state.prefill || {}).name || '')}"></div>
              <div class="field"><label>Телефон</label><input name="phone" required placeholder="+996 ___ ___ ___" value="${esc((state.prefill || {}).phone || '')}"></div>
            </div>
            <div class="field-row">
              <div class="field"><label>Дата рождения</label><input name="birth" type="date"></div>
              <div class="field"><label>Аллергии</label><input name="allergy" placeholder="Лидокаин / нет"></div>
            </div>
            <div class="field"><label>Заметки о пациенте</label><textarea name="notes" placeholder="Особенности, страхи, договорённости"></textarea></div>
            <div class="save-bar">
              <button type="button" class="btn btn--ghost btn--sm" data-action="toggle-patient-form">Отмена</button>
              <button type="submit" class="btn btn--primary btn--sm">Создать карточку</button>
            </div>
          </form>` : ''}

        <div id="patientList">${rows}</div>
      </section>`;
  }

  /* ----- карточка пациента ----- */
  function renderPatientCard(id) {
    const p = AKTISH.getPatient(id);
    if (!p) return `<section class="panel"><div class="empty">Пациент не найден.</div>
      <a class="btn btn--ghost btn--sm" href="#/patients" style="margin-top:12px">← К списку</a></section>`;

    const visits = (p.visits || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));

    const visitHtml = visits.length ? visits.map(v => `
      <div class="visit">
        <div class="visit-head">
          <b>${AKTISH.formatDate(v.date)}${v.tooth && v.tooth !== '—' ? `<span class="tooth-tag">зуб ${esc(v.tooth)}</span>` : ''}</b>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="date">${esc(AKTISH.doctorName(v.doctor))}</span>
            <span class="muted small" style="align-self:center">правку видно в журнале</span>
          </div>
        </div>
        <dl>
          ${v.complaint ? `<div><dt>Жалобы</dt><dd>${esc(v.complaint)}</dd></div>` : ''}
          ${v.diagnosis ? `<div><dt>Диагноз</dt><dd>${esc(v.diagnosis)}</dd></div>` : ''}
          ${v.treatment ? `<div><dt>Лечение</dt><dd>${esc(v.treatment)}</dd></div>` : ''}
          ${v.sum ? `<div><dt>Оплата</dt><dd>${esc(v.sum)}</dd></div>` : ''}
        </dl>
      </div>`).join('') : `<div class="empty">История пока пустая. Добавьте первый визит — запись сохранится в карточке.</div>`;

    return `
      <a href="#/patients" class="back-link" style="margin:0 0 12px">← Все пациенты</a>

      <section class="card-back">
        <div class="card-back-head">
          <div>
            <h2>${esc(p.name)}</h2>
            <p class="muted small" style="margin-top:4px">Карточка создана ${AKTISH.formatDate(String(p.createdAt).slice(0, 10))} · визитов: ${(p.visits || []).length}</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn--ghost btn--sm" data-action="print">Печать</button>
            <button class="btn btn--ghost btn--sm" data-action="toggle-edit">${state.editPatient ? 'Отмена' : 'Редактировать'}</button>
          </div>
        </div>

        ${state.editPatient ? `
          <form id="editPatientForm">
            <div class="field-row">
              <div class="field"><label>Имя и фамилия</label><input name="name" value="${esc(p.name)}" required></div>
              <div class="field"><label>Телефон</label><input name="phone" value="${esc(p.phone)}"></div>
            </div>
            <div class="field-row">
              <div class="field"><label>Дата рождения</label><input name="birth" type="date" value="${esc(p.birth || '')}"></div>
              <div class="field"><label>Аллергии</label><input name="allergy" value="${esc(p.allergy || '')}"></div>
            </div>
            <div class="field"><label>Заметки</label><textarea name="notes">${esc(p.notes || '')}</textarea></div>
            <div class="save-bar"><button type="submit" class="btn btn--primary btn--sm">Сохранить</button></div>
          </form>` : `
          <div class="meta-grid">
            <div class="meta"><span>Телефон</span><b>${esc(p.phone || '—')}</b></div>
            <div class="meta"><span>Дата рождения</span><b>${p.birth ? AKTISH.formatDate(p.birth) : '—'}</b></div>
            <div class="meta"><span>Аллергии</span><b>${esc(p.allergy || 'не указаны')}</b></div>
            <div class="meta"><span>Ведущий врач</span><b>${esc(AKTISH.doctorName(p.doctor))}</b></div>
            <div class="meta" style="grid-column:span 2"><span>Заметки</span><b>${esc(p.notes || '—')}</b></div>
          </div>`}
      </section>

      <section class="card-back">
        <div class="card-back-head" style="margin-bottom:14px">
          <h3>История болезни</h3>
          <button class="btn btn--primary btn--sm" data-action="toggle-visit-form">+ Добавить визит</button>
        </div>

        <div id="visitFormWrap" ${state.visitFormOpen ? '' : 'hidden'}>
          <form id="visitForm" style="background:#fbfdfc;border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:16px">
            <div class="field-row">
              <div class="field"><label>Дата визита</label><input name="date" type="date" value="${AKTISH.todayISO()}" required></div>
              <div class="field"><label>Врач</label>
                ${doctorPicker('визит записывается на вас')}
              </div>
            </div>
            <div class="field-row">
              <div class="field"><label>Зуб</label><input name="tooth" placeholder="например 36"></div>
              <div class="field"><label>Оплата</label><input name="sum" placeholder="например 3 500 сом"></div>
            </div>
            <div class="field"><label>Жалобы</label><input name="complaint" placeholder="На что жалуется пациент"></div>
            <div class="field"><label>Диагноз</label><input name="diagnosis" placeholder="Что выявили"></div>
            <div class="field"><label>Лечение и рекомендации</label><textarea name="treatment" placeholder="Что сделали, что назначили"></textarea></div>
            <div class="save-bar">
              <button type="button" class="btn btn--ghost btn--sm" data-action="toggle-visit-form">Отмена</button>
              <button type="submit" class="btn btn--primary btn--sm">Сохранить в историю</button>
            </div>
          </form>
        </div>

        ${visitHtml}
      </section>`;
  }

  /* ---------------- локальные обработчики после рендера ---------------- */
  function bindLocal() {
    const search = $('#patientSearch');
    if (search) {
      search.addEventListener('input', () => {
        state.q = search.value;
        const q = state.q.trim().toLowerCase();
        const rows = AKTISH.getPatients().filter(p => matchesQuery(p, q));
        const holder = $('#patientList');
        if (!holder) return;
        holder.innerHTML = rows.length ? rows.map(p => `
          <div class="patient-row" data-action="patient" data-id="${p.id}" style="cursor:pointer">
            <div class="ava">${esc((p.name || '?').trim().charAt(0).toUpperCase())}</div>
            <div class="pr-body">
              <b>${esc(p.name)}</b>
              <span>${esc(p.phone)} · визитов: ${(p.visits || []).length} · врач: ${esc(AKTISH.doctorName(p.doctor))}</span>
            </div>
          </div>`).join('') : `<div class="empty">Ничего не найдено.</div>`;
      });
    }
  }

  /* ---------------- события ---------------- */
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.getAttribute('data-action');
    const id = el.getAttribute('data-id');

    switch (action) {
      case 'confirm': {
        /* Через claim_appointment, а не прямым PATCH: врач должен закрепиться
           за записью, иначе статус «подтверждена» ставился при doctor_id = null,
           слот оставался свободным для всех, а запись висела ничьей. */
        el.disabled = true;
        try {
          const r = await AKTISH.claimAppointment(id, state.doctor && state.doctor.id);
          if (r && r.ok) {
            toast(r.reason === 'already' ? 'Эта запись уже ваша' : 'Запись подтверждена — время занято за вами');
          } else if (r && r.reason === 'taken') {
            toast('Уже взял ' + (r.doctor || 'другой врач'));
          } else if (r && r.reason === 'busy') {
            toast('Это время уже занято — принять нельзя');
          } else if (r && r.reason === 'cancelled') {
            toast('Запись отменена');
          } else {
            toast('Не удалось подтвердить');
          }
        } catch (e) {
          toast('Не удалось подтвердить: ' + (e.message || ''));
        }
        render();
        break;
      }
      case 'done': {
        el.disabled = true;
        AKTISH.updateAppointment(id, { status: 'done' })
          .then(() => { toast('Отмечено: пациент пришёл'); render(); })
          .catch(() => { el.disabled = false; render(); });
        break;
      }
      case 'cancel': {
        if (!confirm('Отменить эту запись?')) return;
        el.disabled = true;
        AKTISH.cancelBooking(id)
          .then(r => {
            if (r && r.ok) toast('Запись отменена');
            else if (r && r.reason === 'done') toast('Приём уже прошёл — отменить нельзя');
            else if (r && r.reason === 'forbidden') toast('Это не ваша запись');
            else toast('Не удалось отменить');
            render();
          })
          .catch(() => { el.disabled = false; render(); });
        break;
      }
      case 'claim': {
        el.disabled = true;
        try {
          const r = await AKTISH.claimAppointment(id, state.doctor.id);
          if (r && r.ok) {
            toast(r.reason === 'already' ? 'Эта запись уже ваша' : 'Запись принята — она теперь ваша');
          } else if (r && r.reason === 'taken') {
            toast('Уже взял ' + (r.doctor || 'другой врач'));
          } else if (r && r.reason === 'busy') {
            toast('У вас это время занято — принять нельзя');
          } else {
            toast('Не удалось принять запись');
          }
        } catch (e) {
          toast('Не удалось принять: ' + (e.message || ''));
        }
        render();
        break;
      }
      case 'open-card': {
        const appt = AKTISH.getAppointments().find(a => a.id === id);
        if (!appt) return;

        let p = AKTISH.cardFor(appt.phone);

        /* карточки нет в памяти — спросим базу: её мог завести другой врач */
        if (!p || !p.loaded) {
          if (el && el.tagName === 'BUTTON') el.disabled = true;
          try { p = await AKTISH.patientCard(appt.phone); } catch (e) { p = null; }
          if (el && el.tagName === 'BUTTON') el.disabled = false;
        }

        if (p && p.locked) {
          toast('Карточка есть, но её ведёт другой врач');
          break;
        }

        if (p) {
          const target = '#/patient/' + p.id;
          if (location.hash === target) render(); else location.hash = target;
          break;
        }

        /* карточки нет — открываем форму с уже заполненным именем и телефоном */
        state.prefill = { name: appt.name, phone: appt.phone };
        state.patientFormOpen = true;
        if (location.hash === '#/patients') render(); else location.hash = '#/patients';
        break;
      }
      case 'filter-mine': state.apptFilter = 'mine'; render(); break;
      case 'filter-all': state.apptFilter = 'all'; render(); break;
      case 'toggle-appt-form': state.apptFormOpen = !state.apptFormOpen; render(); break;
      case 'toggle-patient-form': state.patientFormOpen = !state.patientFormOpen; render(); break;
      case 'toggle-edit': state.editPatient = !state.editPatient; render(); break;
      case 'toggle-visit-form': {
        state.visitFormOpen = !state.visitFormOpen;
        const wrap = $('#visitFormWrap');
        if (wrap) wrap.hidden = !state.visitFormOpen;
        break;
      }
      case 'tg-link': {
        const btn = el;
        btn.disabled = true;
        btn.textContent = 'Готовлю код…';
        AKTISH.tgLink().then(code => {
          state.tgCode = code;
          render();
        }).catch(e => {
          btn.disabled = false;
          btn.textContent = 'Подключить Telegram';
          toast('Не удалось создать код: ' + (e.message || ''));
        });
        break;
      }
      case 'sch-prev': state.scheduleDate = AKTISH.addDaysISO(-1, state.scheduleDate || AKTISH.todayISO()); render(); break;
      case 'sch-next': state.scheduleDate = AKTISH.addDaysISO(1, state.scheduleDate || AKTISH.todayISO()); render(); break;
      case 'patient': location.hash = '#/patient/' + id; break;
      case 'goto-appointments': location.hash = '#/appointments'; break;
      case 'goto-appointments-new': state.apptFormOpen = true; location.hash = '#/appointments'; render(); break;
      case 'goto-patients-new': state.patientFormOpen = true; location.hash = '#/patients'; render(); break;
      case 'del-visit': {
        toast('Удаление запрещено: история болезни хранится постоянно');
        break;
      }
      case 'print': window.print(); break;
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'schDate') {
      state.scheduleDate = e.target.value;
      render();
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    const v = (n) => {
      const el = form.elements[n];
      return el ? String(el.value || '').trim() : '';
    };

    if (form.id === 'apptForm') {
      e.preventDefault();
      AKTISH.addAppointment({
        name: v('name'), phone: v('phone'), doctor: v('doctor'),
        service: v('service'), date: v('date'), time: v('time'),
        comment: v('comment'), status: 'confirmed', source: 'cabinet'
      });
      state.apptFormOpen = false;
      toast('Запись добавлена');
      render();
    }

    if (form.id === 'newPatientForm') {
      e.preventDefault();
      const btn = form.querySelector('button[type=submit]');
      if (btn) btn.disabled = true;
      try {
        const existed = !!AKTISH.findPatientByPhone(v('phone'));
        const p = await AKTISH.addPatient({
          name: v('name'), phone: v('phone'),
          birth: v('birth'), allergy: v('allergy'),
          notes: v('notes'), doctor: state.doctor.id
        });
        state.patientFormOpen = false;
        state.prefill = null;
        toast(existed ? 'Такой пациент уже есть — открываю его карточку' : 'Карточка создана');
        const target = '#/patient/' + p.id;
        if (location.hash === target) render(); else location.hash = target;
      } catch (err) {
        if (btn) btn.disabled = false;
        toast('Не удалось создать карточку: ' + (err.message || ''));
      }
    }

    if (form.id === 'editPatientForm') {
      e.preventDefault();
      AKTISH.updatePatient(state.patientId, {
        name: v('name'), phone: v('phone'),
        birth: v('birth'), allergy: v('allergy'), notes: v('notes')
      });
      state.editPatient = false;
      toast('Изменения сохранены');
      render();
    }

    if (form.id === 'visitForm') {
      e.preventDefault();
      const p = AKTISH.getPatient(state.patientId);
      if (!p) return;
      const visits = (p.visits || []).slice();
      visits.push({
        id: AKTISH.uid('v'), date: v('date'),
        doctor: AKTISH.isAdmin() ? v('doctor') : state.doctor.id,
        tooth: v('tooth'), complaint: v('complaint'),
        diagnosis: v('diagnosis'), treatment: v('treatment'),
        sum: v('sum')
      });
      AKTISH.updatePatient(state.patientId, { visits });
      state.visitFormOpen = false;
      toast('Визит добавлен в историю');
      render();
    }
  });

  /* ---------------- старт ---------------- */
  (async function boot() {
    try {
      await AKTISH.init();
    } catch (e) {
      console.error(e);
    }

    initLogin();
    $('#logoutBtn').addEventListener('click', logout);
    $('#notifBtn').addEventListener('click', () => {
      if (state.route === 'overview') {
        const panel = document.querySelector('.panel');
        if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        location.hash = '#/overview';
      }
    });
    window.addEventListener('hashchange', routeFromHash);

    if (AKTISH.isCloud) {
      if (AKTISH.isAuthed) {
        const doc = AKTISH.currentDoctor();
        if (doc) { state.doctor = doc; enterApp(); }
      }
      return;
    }

    const saved = readSession();
    const doc = saved && AKTISH.getDoctor(saved.id);
    if (doc && !doc.deleted && doc.active !== false) {
      state.doctor = doc;
      enterApp();
    }
  })();
})();
