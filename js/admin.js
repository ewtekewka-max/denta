/* Implantatas — админ-панель: врачи и галерея работ */
(function () {

  const ADMIN_PIN = '9999';
  const SESSION_KEY = 'aktish_admin_session_v1';

  const state = {
    route: 'doctors',
    editing: null,        // {type:'doctor'|'work', id}
    pendingImages: {},    // ключ поля → ссылка на фото
    bkDate: '',           // вкладка «Записи»: выбранный день
    bkDoctor: '',         // '' | 'any' | id врача
    bkTime: ''            // выбранный слот
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const view = $('#view');
  const toastEl = $('#toast');
  const modal = $('#modal');
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('is-visible');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
  }

  /* ---------- вход ---------- */
  function setupLogin() {
    const cloud = AKTISH.isCloud;
    const emailField = $('#emailField');
    const pinLabel = $('#pinLabel');
    const hint = $('#loginHint');
    const pin = $('#loginPin');
    const err = $('#loginError');

    if (cloud) {
      if (emailField) emailField.hidden = false;
      if (pinLabel) pinLabel.textContent = 'Пароль';
      if (hint) hint.textContent = 'Вход по почте и паролю администратора клиники.';
      pin.removeAttribute('maxlength');
      pin.setAttribute('type', 'password');
      pin.setAttribute('placeholder', '••••••••');
    } else if (hint) {
      hint.innerHTML = 'Демо-режим: вход по PIN (9999). ' +
        '<b style="color:#c2410c">Supabase не подключён</b> — ' + esc(AKTISH.configReason) + '.';
    }

    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      err.style.display = 'none';

      if (cloud) {
        const email = (($('#loginEmail') || {}).value || '').trim();
        const password = pin.value;
        if (!email || !password) { err.textContent = 'Заполните почту и пароль'; err.style.display = 'block'; return; }
        try {
          await AKTISH.login(email, password);
          if (!AKTISH.isAdmin()) {
            err.textContent = 'У этого аккаунта нет прав администратора';
            err.style.display = 'block';
            AKTISH.logout();
            return;
          }
          enterApp();
        } catch (ex) {
          err.textContent = ex.message || 'Не удалось войти';
          err.style.display = 'block';
          pin.value = '';
        }
        return;
      }

      if (pin.value.trim() !== ADMIN_PIN) {
        err.style.display = 'block';
        pin.value = '';
        pin.focus();
        return;
      }
      try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (er) {}
      enterApp();
    });

    $('#logoutBtn').addEventListener('click', () => {
      try { AKTISH.logout(); } catch (er) {}
      try { sessionStorage.removeItem(SESSION_KEY); } catch (er) {}
      location.href = 'index.html';
    });
  }

  function enterApp() {
    $('#authScreen').hidden = true;
    $('#appShell').hidden = false;
    if (!location.hash) location.hash = '#/doctors';
    route();
  }

  /* ---------- маршрут ---------- */
  function route() {
    const h = (location.hash || '#/doctors').replace(/^#\/?/, '');
    state.route = h.split('/')[0] || 'doctors';
    render();
  }

  /* ---------- отрисовка ---------- */
  function render() {
    document.querySelectorAll('[data-tab]').forEach(t => {
      t.classList.toggle('is-active', t.getAttribute('data-tab') === state.route);
    });
    if (state.route === 'works')        view.innerHTML = renderWorks();
    else if (state.route === 'bookings') view.innerHTML = renderBookings();
    else                                 view.innerHTML = renderDoctors();

    if (state.route === 'bookings') refreshBkSlots();
  }

  function storageBlock() {
    if (AKTISH.isCloud) {
      return `
        <div class="storage">
          Режим: <b>Supabase</b>. Фото уходят в Storage, данные — в базу.
          Изменения видны всем посетителям сразу после сохранения.
        </div>`;
    }
    const kb = Math.round(AKTISH.storageUsage() / 1024);
    const percent = Math.min(100, Math.round((kb / 5120) * 100));
    return `
      <div class="storage">
        Демо-режим: данные только в этом браузере. Занято <b>${kb} КБ</b> из ~5 МБ (${percent}%).
        Чтобы правки видели все — подключите Supabase в <b>js/config.js</b>.
        <div class="storage-bar"><i style="width:${Math.max(percent, 1)}%"></i></div>
      </div>`;
  }

  function renderDoctors() {
    const list = AKTISH.getDoctors();
    const rows = list.length ? list.map(d => `
      <div class="admin-row">
        <div class="thumb">${d.photo ? `<img src="${esc(d.photo)}" alt="">` : ''}</div>
        <div class="ar-body">
          <b>${esc(d.name)}</b>
          <span>${esc(d.role || '—')}</span>
          <span>${d.active === false ? 'скрыт с сайта' : 'показывается на сайте'}${d.workStart ? ' · ' + esc(d.workStart) + '–' + esc(d.workEnd) : ''}</span>
        </div>
        <div class="ar-actions">
          <span class="status ${d.active === false ? 'status--off' : 'status--on'}">${d.active === false ? 'скрыт' : 'на сайте'}</span>
          <button class="btn btn--ghost btn--sm" data-action="edit-doctor" data-id="${d.id}">Изменить</button>
          <button class="btn btn--ghost btn--sm" data-action="toggle-doctor" data-id="${d.id}">${d.active === false ? 'Показать' : 'Скрыть'}</button>
          <button class="btn btn--danger btn--sm" data-action="delete-doctor" data-id="${d.id}">Удалить</button>
        </div>
      </div>`).join('') : `<div class="empty">Врачей нет. Добавьте первого.</div>`;

    return `
      <section class="panel">
        <div class="panel-head">
          <h3>Врачи <span class="count">${list.length}</span></h3>
          <button class="btn btn--primary btn--sm" data-action="add-doctor">+ Добавить врача</button>
        </div>
        <div class="note-warn">Удалённый врач пропадает с сайта и не может войти в кабинет, но его имя остаётся в истории записей и визитов пациентов.</div>
        ${storageBlock()}
        <div class="admin-list">${rows}</div>
      </section>`;
  }

  function renderWorks() {
    const list = AKTISH.getWorks(false);
    const cards = list.length ? list.map(w => `
      <div class="work-admin">
        <div class="wa-photo">${w.image ? `<img src="${esc(w.image)}" alt="">` : ''}</div>
        <div class="wa-body">
          <div class="work-cat">${esc(w.category || '')}</div>
          <b style="font-size:.92rem">${esc(w.title)}</b>
          ${w.desc ? `<span class="muted small">${esc(w.desc)}</span>` : ''}
          <span class="status ${w.active === false ? 'status--off' : 'status--on'}" style="align-self:flex-start;margin-top:4px">${w.active === false ? 'скрыто' : 'на сайте'}</span>
        </div>
        <div class="wa-actions">
          <button class="btn btn--ghost btn--sm" data-action="edit-work" data-id="${w.id}">Изменить</button>
          <button class="btn btn--ghost btn--sm" data-action="toggle-work" data-id="${w.id}">${w.active === false ? 'Показать' : 'Скрыть'}</button>
          <button class="btn btn--danger btn--sm" data-action="delete-work" data-id="${w.id}">Удалить</button>
        </div>
      </div>`).join('') : `<div class="empty">Работ пока нет. Добавьте фото до/после.</div>`;

    return `
      <section class="panel">
        <div class="panel-head">
          <h3>Работы <span class="count">${list.length}</span></h3>
          <button class="btn btn--primary btn--sm" data-action="add-work">+ Добавить работу</button>
        </div>
        <div class="note-warn">Публикуйте фото только с письменного согласия пациента. Лучше всего смотрятся кадры «до и после» в одной картинке и снимки 4:3.</div>
        ${storageBlock()}
        <div class="works-admin">${cards}</div>
      </section>`;
  }

  /* ---------- модалка ---------- */
  function openModal(title, sub) {
    $('#modalTitle').textContent = title;
    $('#modalSub').textContent = sub || '';
    $('#modalBody').innerHTML = '';
    modal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    modal.classList.remove('is-open');
    document.body.style.overflow = '';
    state.editing = null;
    state.pendingImages = {};
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-close-modal]') || e.target === modal) closeModal();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  function uploadField(id, current, hint) {
    return `
      <div class="field">
        <label>${hint}</label>
        <div class="upload" id="uploadBox-${id}">
          <input type="file" id="file-${id}" accept="image/*">
          <div class="upload-icon">＋</div>
          <div class="small muted">Нажмите, чтобы выбрать фото с компьютера</div>
          <div class="preview" id="preview-${id}" ${current ? '' : 'hidden'}>
            <img src="${esc(current || '')}" alt="">
          </div>
        </div>
        <input id="url-${id}" placeholder="…или вставьте ссылку на изображение" value="${esc(current && current.indexOf('data:') === 0 ? '' : (current || ''))}" style="margin-top:8px">
        <p class="form-note">Фото автоматически сжимается до 1200 px, чтобы не переполнить хранилище браузера.</p>
      </div>`;
  }

  function bindUpload(id) {
    const box = $('#uploadBox-' + id);
    const input = $('#file-' + id);
    const preview = $('#preview-' + id);
    const urlInput = $('#url-' + id);
    if (!box || !input) return;

    if (!(id in state.pendingImages)) {
      state.pendingImages[id] = (preview && !preview.hidden && preview.querySelector('img'))
        ? preview.querySelector('img').getAttribute('src') : '';
    }

    box.addEventListener('click', (e) => {
      if (e.target !== input) input.click();
    });
    box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('is-drag'); });
    box.addEventListener('dragleave', () => box.classList.remove('is-drag'));
    box.addEventListener('drop', (e) => {
      e.preventDefault();
      box.classList.remove('is-drag');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    });
    input.addEventListener('change', () => {
      if (input.files && input.files[0]) handleFile(input.files[0]);
    });

    async function handleFile(file) {
      if (!/^image\//.test(file.type)) { toast('Это не изображение'); return; }
      const folder = (state.editing && state.editing.type === 'doctor') ? 'doctors' : 'works';
      try {
        toast(AKTISH.isCloud ? 'Загружаю фото…' : 'Обрабатываю фото…');
        const link = await AKTISH.uploadPhoto(file, folder);
        state.pendingImages[id] = link;
        preview.hidden = false;
        preview.querySelector('img').src = link;
        if (urlInput) urlInput.value = AKTISH.isCloud ? link : '';
        toast('Фото готово');
      } catch (err) {
        console.error(err);
        toast('Не удалось загрузить фото');
      }
    }

    if (urlInput) {
      urlInput.addEventListener('input', () => {
        if (urlInput.value.trim()) {
          state.pendingImages[id] = urlInput.value.trim();
          preview.hidden = false;
          preview.querySelector('img').src = urlInput.value.trim();
        }
      });
    }
  }

  /* ---------- врач: форма ---------- */
  /* ---------------- записи: расписание и запись по звонку ---------------- */

  const STATUS_WORD = {
    new:       '<span class="status status--new">новая</span>',
    confirmed: '<span class="status status--confirmed">подтверждена</span>',
    done:      '<span class="status status--done">пришёл</span>',
    cancel:    '<span class="status status--cancel">отменена</span>'
  };

  function activeDoctors() {
    return AKTISH.getDoctors().filter(d => d.active !== false);
  }

  function renderBookings() {
    const today = AKTISH.todayISO();
    const date  = state.bkDate || AKTISH.nextOpenDay(today);
    const docs  = activeDoctors();

    if (!state.bkDoctor) state.bkDoctor = docs[0] ? docs[0].id : 'any';
    if (!state.bkDate)   state.bkDate = date;

    const appts = AKTISH.getAppointments()
      .filter(a => a.date === date && a.status !== 'cancel')
      .sort((a, b) => String(a.time).localeCompare(String(b.time)));

    const rows = appts.length ? appts.map(a => `
      <div class="list-item">
        <div class="time">${esc(a.time)}</div>
        <div class="li-body">
          <b>${esc(a.name)} ${STATUS_WORD[a.status] || ''}${!a.doctor ? ' <span class="flag flag--pool">любой врач</span>' : ''}</b>
          <span>${esc(a.service || '')} · ${a.doctor ? esc(AKTISH.doctorName(a.doctor)) : 'врач не назначен'} · ${esc(a.phone)}</span>
        </div>
        <div class="alert-actions">
          ${!a.doctor ? `
            <select data-bk-pick="${a.id}" class="mini-select">
              ${docs.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}
            </select>
            <button class="btn btn--soft btn--sm" data-action="bk-assign" data-id="${a.id}">Назначить</button>` : ''}
          <button class="btn btn--danger btn--sm" data-action="bk-cancel" data-id="${a.id}">Отменить</button>
        </div>
      </div>`).join('') : '<div class="empty">На этот день записей нет.</div>';

    const picked = state.bkTime
      ? `<span class="flag flag--ok">выбрано ${esc(state.bkTime)}</span>`
      : '<span class="muted small">время не выбрано</span>';

    return `
      <section class="panel">
        <div class="panel-head">
          <h3>Записать пациента</h3>
          <span class="count">${appts.length} на день</span>
        </div>

        <div class="field-row">
          <div class="field"><label>Дата</label>
            <input id="bkDate" type="date" value="${date}" min="${today}" max="${AKTISH.addDaysISO(30)}">
          </div>
          <div class="field"><label>Врач</label>
            <select id="bkDoctor">
              <option value="any" ${state.bkDoctor === 'any' ? 'selected' : ''}>Любой свободный</option>
              ${docs.map(d => `<option value="${esc(d.id)}" ${d.id === state.bkDoctor ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div style="margin:14px 0 8px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="muted small">Свободное время — нажмите, чтобы выбрать</span>
          ${picked}
        </div>
        <div id="bkSlots" class="slot-grid"><p class="slot-empty">Загружаю…</p></div>

        <form id="bkForm" style="background:#fbfdfc;border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:16px">
          <input type="hidden" name="time" value="${esc(state.bkTime)}">
          <div class="field-row">
            <div class="field"><label>Имя пациента</label><input name="name" required placeholder="Как обращаться"></div>
            <div class="field"><label>Телефон</label><input name="phone" required placeholder="+996 ___ ___ ___"></div>
          </div>
          <div class="field-row">
            <div class="field"><label>Услуга</label>
              <select name="service">${AKTISH.SERVICES.map(x => `<option>${esc(x)}</option>`).join('')}</select>
            </div>
            <div class="field"><label>Комментарий</label><input name="comment" placeholder="Что беспокоит"></div>
          </div>
          <div class="save-bar">
            <button type="submit" class="btn btn--primary btn--sm">Записать</button>
          </div>
        </form>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h3>Записи на ${AKTISH.formatDate(date)}</h3>
          <span class="count">${appts.length}</span>
        </div>
        ${rows}
      </section>`;
  }

  /* свободные слоты выбранного дня; для «любого» — объединение по врачам */
  async function refreshBkSlots() {
    const holder = document.getElementById('bkSlots');
    if (!holder) return;

    const date  = state.bkDate || AKTISH.nextOpenDay(AKTISH.todayISO());
    const who   = state.bkDoctor || 'any';
    let slots = [];

    try {
      if (who === 'any') {
        const sets = await Promise.all(activeDoctors().map(d => AKTISH.daySlots(d.id, date)));
        const byTime = new Map();
        sets.forEach(list => (list || []).forEach(sl => {
          const cur = byTime.get(sl.time);
          if (!cur || (cur.state !== 'free' && sl.state === 'free')) byTime.set(sl.time, sl);
        }));
        slots = Array.from(byTime.values());
      } else {
        slots = await AKTISH.daySlots(who, date) || [];
      }
    } catch (e) {
      console.warn('слоты', e);
      slots = [];
    }

    const free = slots.filter(sl => sl.state === 'free')
      .sort((a, b) => a.time.localeCompare(b.time));

    if (!free.length) {
      holder.innerHTML = '<p class="slot-empty">Свободного времени нет — выберите другой день или врача.</p>';
      return;
    }

    holder.innerHTML = free.map(sl =>
      `<button type="button" class="slot" data-bk-slot="${sl.time}"><span>${sl.time}</span></button>`
    ).join('');

    holder.querySelectorAll('[data-bk-slot]').forEach(btn => {
      if (btn.dataset.bkSlot === state.bkTime) btn.classList.add('is-picked');
      btn.addEventListener('click', () => {
        state.bkTime = btn.dataset.bkSlot;
        holder.querySelectorAll('.slot').forEach(x => x.classList.remove('is-picked'));
        btn.classList.add('is-picked');
        const hidden = document.querySelector('#bkForm [name=time]');
        if (hidden) hidden.value = state.bkTime;
      });
    });
  }

  function openDoctorForm(id) {
    const editing = !!id;
    const d = editing ? AKTISH.getDoctor(id) : {};
    state.editing = { type: 'doctor', id: id || null };
    state.pendingImages = { doc: d.photo || '' };

    openModal(editing ? 'Изменить врача' : 'Новый врач',
      editing ? 'Изменения сразу появятся на сайте' : 'Добавьте карточку врача на сайт');

    $('#modalBody').innerHTML = `
      <form id="docForm">
        ${uploadField('doc', d.photo || '', 'Фото врача')}
        <div class="field-row">
          <div class="field"><label>Имя и фамилия</label><input name="name" required value="${esc(d.name || '')}" placeholder="Аман Жергезбаев"></div>
          <div class="field-row">
            <div class="field"><label>Приём с</label><input name="workStart" type="time" value="${esc(d.workStart || '09:00')}"></div>
            <div class="field"><label>Приём до</label><input name="workEnd" type="time" value="${esc(d.workEnd || '19:00')}"></div>
          </div>
          <div class="field-row">
            <div class="field"><label>Обед с</label><input name="lunchStart" type="time" value="${esc(d.lunchStart || '13:00')}"></div>
            <div class="field"><label>Обед до</label><input name="lunchEnd" type="time" value="${esc(d.lunchEnd || '14:00')}"></div>
          </div>
          <div class="field">
            <label>Шаг записи</label>
            <select name="slotStep">
              <option value="15"${d.slotStep === 15 ? ' selected' : ''}>15 минут</option>
              <option value="30"${d.slotStep === 30 ? ' selected' : ''}>30 минут</option>
              <option value="60"${d.slotStep === 60 ? ' selected' : ''}>60 минут</option>
            </select>
          </div>
        </div>
        <div class="field"><label>Должность и специализация</label><input name="role" value="${esc(d.role || '')}" placeholder="Терапевт · эндодонтист"></div>
        <div class="field"><label>Короткое описание</label><textarea name="desc" placeholder="Стаж 9 лет. Лечение каналов, реставрация зубов.">${esc(d.desc || '')}</textarea></div>
        <label class="small" style="display:flex;gap:8px;align-items:center;margin-bottom:14px">
          <input type="checkbox" name="active" ${d.active === false ? '' : 'checked'} style="width:auto">
          Показывать на сайте и разрешить вход в кабинет
        </label>
        <div class="save-bar">
          <button type="button" class="btn btn--ghost btn--sm" data-close-modal>Отмена</button>
          <button type="submit" class="btn btn--primary btn--sm">${editing ? 'Сохранить' : 'Добавить врача'}</button>
        </div>
      </form>`;

    bindUpload('doc');
  }

  /* ---------- работа: форма ---------- */
  function openWorkForm(id) {
    const editing = !!id;
    const w = editing ? AKTISH.getWorks(false).find(x => x.id === id) || {} : {};
    state.editing = { type: 'work', id: id || null };
    state.pendingImages = { workBefore: w.image || '', workAfter: w.imageAfter || '' };

    openModal(editing ? 'Изменить работу' : 'Новая работа',
      'Фото появится в блоке «Наши работы» на сайте');

    $('#modalBody').innerHTML = `
      <form id="workForm">
        <div class="field-row">
          <div class="field">${uploadField('workBefore', w.image || '', 'Фото «до»')}</div>
          <div class="field">${uploadField('workAfter', w.imageAfter || '', 'Фото «после»')}</div>
        </div>
        <div class="field"><label>Название</label><input name="title" required value="${esc(w.title || '')}" placeholder="Реставрация фронтальных зубов"></div>
        <div class="field-row">
          <div class="field"><label>Категория</label>
            <select name="category">
              ${AKTISH.CATEGORIES.map(c => `<option ${c === w.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label>Комментарий</label><input name="desc" value="${esc(w.desc || '')}" placeholder="6 виниров, 2 визита"></div>
        </div>
        <label class="small" style="display:flex;gap:8px;align-items:center;margin-bottom:14px">
          <input type="checkbox" name="active" ${w.active === false ? '' : 'checked'} style="width:auto">
          Показывать на сайте
        </label>
        <div class="save-bar">
          <button type="button" class="btn btn--ghost btn--sm" data-close-modal>Отмена</button>
          <button type="submit" class="btn btn--primary btn--sm">${editing ? 'Сохранить' : 'Добавить работу'}</button>
        </div>
      </form>`;

    bindUpload('workBefore');
    bindUpload('workAfter');
  }

  /* ---------- действия ---------- */
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.getAttribute('data-action');
    const id = el.getAttribute('data-id');

    switch (action) {
      case 'add-doctor': openDoctorForm(null); break;
      case 'edit-doctor': openDoctorForm(id); break;
      case 'toggle-doctor': {
        const d = AKTISH.getDoctor(id);
        AKTISH.updateDoctor(id, { active: d.active === false });
        toast(d.active === false ? 'Врач снова на сайте' : 'Врач скрыт с сайта');
        render();
        break;
      }
      case 'delete-doctor': {
        const d = AKTISH.getDoctor(id);
        if (!d) return;
        if (!confirm(`Удалить врача «${d.name}»?\n\nОн исчезнет с сайта и не сможет войти в кабинет. Записи и истории пациентов сохранятся.`)) return;
        AKTISH.deleteDoctor(id);
        toast('Врач удалён');
        render();
        break;
      }
      case 'bk-assign': {
        const sel = document.querySelector(`[data-bk-pick="${id}"]`);
        const doctor = sel ? sel.value : '';
        if (!doctor) { toast('Выберите врача'); return; }
        el.disabled = true;
        AKTISH.assignAppointment(id, doctor).then(r => {
          if (r && r.ok) toast('Врач назначен');
          else if (r && r.reason === 'busy') toast('У этого врача время уже занято');
          else toast('Не удалось назначить');
          render();
        }).catch(() => { el.disabled = false; render(); });
        break;
      }
      case 'bk-cancel': {
        const why = prompt('Почему отменяем? (можно оставить пустым)', '');
        if (why === null) return;
        el.disabled = true;
        AKTISH.cancelBooking(id, why).then(r => {
          if (r && r.ok) toast('Запись отменена');
          else if (r && r.reason === 'done') toast('Приём уже прошёл');
          else toast('Не удалось отменить');
          render();
        }).catch(() => { el.disabled = false; render(); });
        break;
      }
      case 'add-work': openWorkForm(null); break;
      case 'edit-work': openWorkForm(id); break;
      case 'toggle-work': {
        const w = AKTISH.getWorks(false).find(x => x.id === id);
        AKTISH.updateWork(id, { active: w.active === false });
        toast(w.active === false ? 'Работа снова на сайте' : 'Работа скрыта');
        render();
        break;
      }
      case 'delete-work': {
        if (!confirm('Удалить эту работу из галереи?')) return;
        AKTISH.deleteWork(id);
        toast('Работа удалена');
        render();
        break;
      }
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'bkDate') {
      state.bkDate = e.target.value;
      state.bkTime = '';
      render();
    }
    if (e.target.id === 'bkDoctor') {
      state.bkDoctor = e.target.value;
      state.bkTime = '';
      render();
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    const v = (n) => {
      const el = form.elements[n];
      return el ? String(el.value || '').trim() : '';
    };
    const checked = (n) => {
      const el = form.elements[n];
      return el ? !!el.checked : true;
    };

    if (form.id === 'bkForm') {
      e.preventDefault();
      const time = v('time') || state.bkTime;
      if (!time) { toast('Сначала выберите свободное время'); return; }

      const btn = form.querySelector('button[type=submit]');
      if (btn) btn.disabled = true;

      const pool = state.bkDoctor === 'any';
      try {
        await AKTISH.addAppointment({
          name: v('name'),
          phone: v('phone'),
          doctor: pool ? null : state.bkDoctor,
          service: v('service'),
          date: state.bkDate || AKTISH.nextOpenDay(AKTISH.todayISO()),
          time: time,
          comment: v('comment'),
          status: pool ? 'new' : 'confirmed',
          source: 'admin'
        });
        toast(pool ? 'Записано — примет любой свободный врач' : 'Пациент записан');
        state.bkTime = '';
        render();
      } catch (err) {
        if (btn) btn.disabled = false;
        const msg = String(err && err.message || '');
        if (/занят|SLOT_TAKEN|duplicate/i.test(msg)) toast('Это время уже занято — выберите другое');
        else toast('Не удалось записать: ' + msg.slice(0, 80));
      }
      return;
    }

    if (form.id === 'docForm') {
      e.preventDefault();
      const data = {
        name: v('name'), role: v('role'), desc: v('desc'),
        workStart: v('workStart') || '09:00',
        workEnd: v('workEnd') || '19:00',
        lunchStart: v('lunchStart') || '',
        lunchEnd: v('lunchEnd') || '',
        slotStep: Number(v('slotStep')) || 60,
        photo: state.pendingImages.doc || '',
        active: checked('active')
      };
      if (!data.name) { form.elements['name'].focus(); return; }

      if (state.editing && state.editing.id) {
        AKTISH.updateDoctor(state.editing.id, data);
        toast('Данные врача обновлены');
      } else {
        AKTISH.addDoctor(data);
        toast('Врач добавлен на сайт');
      }
      closeModal();
      render();
    }

    if (form.id === 'workForm') {
      e.preventDefault();
      const data = {
        title: v('title'), category: v('category'), desc: v('desc'),
        image: state.pendingImages.workBefore || '',
        imageAfter: state.pendingImages.workAfter || '',
        active: checked('active')
      };
      if (!data.title) { form.elements['title'].focus(); return; }
      if (!data.image) { toast('Добавьте фото «до»'); return; }

      if (state.editing && state.editing.id) {
        AKTISH.updateWork(state.editing.id, data);
        toast('Работа обновлена');
      } else {
        AKTISH.addWork(data);
        toast('Работа добавлена в галерею');
      }
      closeModal();
      render();
    }
  });

  window.addEventListener('hashchange', route);

  /* ---------- старт ---------- */
  (async function boot() {
    try { await AKTISH.init(); } catch (e) { console.error(e); }
    setupLogin();

    if (AKTISH.isCloud) {
      if (AKTISH.isAuthed && AKTISH.isAdmin()) enterApp();
      return;
    }

    let authed = false;
    try { authed = sessionStorage.getItem(SESSION_KEY) === '1'; } catch (e) {}
    if (authed) enterApp();
  })();
})();
