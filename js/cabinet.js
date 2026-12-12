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
    visitFormOpen: false
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const view = $('#view');
  const toastEl = $('#toast');

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const digits = (s) => String(s || '').replace(/\D/g, '');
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
    return state.apptFilter === 'all' ? all : all.filter(a => a.doctor === state.doctor.id);
  }

  function patientByPhone(phone) {
    const d = digits(phone);
    if (d.length < 6) return null;
    return AKTISH.getPatients().find(p => digits(p.phone).slice(-9) === d.slice(-9)) || null;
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
    else if (state.route === 'patients') view.innerHTML = renderPatients();
    else if (state.route === 'patient') view.innerHTML = renderPatientCard(state.patientId);
    else view.innerHTML = renderOverview();

    bindLocal();
  }

  /* ----- обзор ----- */
  function renderOverview() {
    const list = AKTISH.getAppointments().filter(a => a.doctor === state.doctor.id);
    const today = AKTISH.todayISO();
    const todays = list.filter(a => a.date === today && a.status !== 'cancel').sort(byTime);
    const notifications = buildNotifications(list);
    const patients = AKTISH.getPatients();
    const newCount = list.filter(a => a.status === 'new').length;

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
          const p = patientByPhone(a.phone);
          return `
          <div class="list-item">
            <div class="time">${esc(a.time)}</div>
            <div class="li-body">
              <b>${esc(a.name)}</b>
              <span>${esc(a.service)} · ${esc(a.phone)}${p ? ' · есть карточка' : ''}</span>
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
        ${groups[date].sort(byTime).map(a => `
          <div class="list-item">
            <div class="time">${esc(a.time)}</div>
            <div class="li-body">
              <b>${esc(a.name)} ${statusBadge(a.status)}</b>
              <span>${esc(a.service)} · ${esc(AKTISH.doctorName(a.doctor))} · ${esc(a.phone)}${a.comment ? ' · ' + esc(a.comment) : ''}</span>
            </div>
            <div class="alert-actions">
              ${a.status === 'new' ? `<button class="btn btn--soft btn--sm" data-action="confirm" data-id="${a.id}">Подтвердить</button>` : ''}
              ${a.status === 'confirmed' ? `<button class="btn btn--soft btn--sm" data-action="done" data-id="${a.id}">Пришёл</button>` : ''}
              <button class="btn btn--ghost btn--sm" data-action="open-card" data-id="${a.id}">Карточка</button>
              <button class="btn btn--danger btn--sm" data-action="cancel" data-id="${a.id}">Отменить</button>
            </div>
          </div>`).join('')}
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
                <select name="doctor">${AKTISH.publicDoctors().map(d => `<option value="${d.id}" ${d.id === state.doctor.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
              </div>
              <div class="field"><label>Услуга</label>
                <select name="service">${AKTISH.SERVICES.map(s => `<option>${esc(s)}</option>`).join('')}</select>
              </div>
            </div>
            <div class="field-row">
              <div class="field"><label>Дата</label><input name="date" type="date" value="${AKTISH.todayISO()}" required></div>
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
              <div class="field"><label>Имя и фамилия</label><input name="name" required placeholder="ФИО пациента"></div>
              <div class="field"><label>Телефон</label><input name="phone" required placeholder="+996 ___ ___ ___"></div>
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
            <button class="btn btn--danger btn--sm" data-action="del-visit" data-id="${p.id}" data-visit="${v.id}">Удалить</button>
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
                <select name="doctor">${AKTISH.publicDoctors().map(d => `<option value="${d.id}" ${d.id === state.doctor.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select>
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
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.getAttribute('data-action');
    const id = el.getAttribute('data-id');

    switch (action) {
      case 'confirm': {
        AKTISH.updateAppointment(id, { status: 'confirmed' });
        toast('Запись подтверждена');
        render();
        break;
      }
      case 'done': {
        AKTISH.updateAppointment(id, { status: 'done' });
        toast('Отмечено: пациент пришёл');
        render();
        break;
      }
      case 'cancel': {
        if (!confirm('Отменить эту запись?')) return;
        AKTISH.updateAppointment(id, { status: 'cancel' });
        toast('Запись отменена');
        render();
        break;
      }
      case 'open-card': {
        const appt = AKTISH.getAppointments().find(a => a.id === id);
        if (!appt) return;
        let p = patientByPhone(appt.phone);
        if (!p) {
          if (!confirm(`Карточки для «${appt.name}» ещё нет. Создать?`)) return;
          p = AKTISH.addPatient({
            name: appt.name, phone: appt.phone, birth: '', allergy: '',
            notes: 'Создано из записи ' + AKTISH.formatDate(appt.date) + ', ' + appt.time,
            doctor: appt.doctor
          });
          toast('Карточка создана');
        }
        location.hash = '#/patient/' + p.id;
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
      case 'patient': location.hash = '#/patient/' + id; break;
      case 'goto-appointments': location.hash = '#/appointments'; break;
      case 'goto-appointments-new': state.apptFormOpen = true; location.hash = '#/appointments'; render(); break;
      case 'goto-patients-new': state.patientFormOpen = true; location.hash = '#/patients'; render(); break;
      case 'del-visit': {
        if (!confirm('Удалить запись из истории?')) return;
        const p = AKTISH.getPatient(id);
        if (!p) return;
        const vid = el.getAttribute('data-visit');
        AKTISH.updatePatient(id, { visits: (p.visits || []).filter(v => v.id !== vid) });
        toast('Запись удалена');
        render();
        break;
      }
      case 'print': window.print(); break;
    }
  });

  document.addEventListener('submit', (e) => {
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
      const p = AKTISH.addPatient({
        name: v('name'), phone: v('phone'),
        birth: v('birth'), allergy: v('allergy'),
        notes: v('notes'), doctor: state.doctor.id
      });
      state.patientFormOpen = false;
      toast('Карточка создана');
      location.hash = '#/patient/' + p.id;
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
        id: AKTISH.uid('v'), date: v('date'), doctor: v('doctor'),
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
