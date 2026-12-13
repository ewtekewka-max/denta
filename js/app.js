/* Implantatas — публичная часть: врачи, работы, форма записи */
(function () {

  const overlay = document.getElementById('bookingOverlay');
  const form = document.getElementById('bookingForm');
  const success = document.getElementById('bookingSuccess');
  const dateInput = document.getElementById('bkDate');
  const doctorSelect = document.getElementById('bkDoctor');

  document.getElementById('year').textContent = new Date().getFullYear();

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  /* ---------- врачи ---------- */
  function doctorCard(d) {
    const photo = d.photo
      ? `<img src="${esc(d.photo)}" alt="${esc(d.name)}" loading="lazy">`
      : `<div style="width:100%;height:100%;display:grid;place-items:center;font-size:2.4rem;font-weight:700;color:var(--brand-dark)">${esc((d.name || '?').charAt(0))}</div>`;
    return `
      <article class="doctor">
        <div class="doctor-photo">${photo}</div>
        <div class="doctor-body">
          <h3>${esc(d.name)}</h3>
          <div class="doctor-role">${esc(d.role || 'Врач')}</div>
          ${d.desc ? `<p class="muted small">${esc(d.desc)}</p>` : ''}
          <button class="btn btn--soft btn--sm btn--block" data-open-booking data-doctor="${esc(d.id)}">Записаться</button>
        </div>
      </article>`;
  }

  function renderDoctors() {
    const list = AKTISH.publicDoctors();
    const grid = document.getElementById('doctorsGrid');
    const empty = document.getElementById('doctorsEmpty');
    grid.innerHTML = list.map(doctorCard).join('');
    grid.hidden = list.length === 0;
    empty.hidden = list.length > 0;
    grid.style.gridTemplateColumns = list.length && list.length < 4
      ? `repeat(${list.length}, minmax(0,1fr))`
      : '';
  }

  /* ---------- работы ---------- */
  let workFilter = 'Все';

  function renderWorks() {
    const all = AKTISH.getWorks(true);
    const chips = document.getElementById('worksChips');
    const cats = ['Все'].concat([...new Set(all.map(w => w.category).filter(Boolean))]);
    if (!cats.includes(workFilter)) workFilter = 'Все';

    chips.innerHTML = cats.map(c =>
      `<button class="chip ${c === workFilter ? 'is-active' : ''}" data-work-filter="${esc(c)}">${esc(c)}</button>`
    ).join('');

    const list = workFilter === 'Все' ? all : all.filter(w => w.category === workFilter);
    const grid = document.getElementById('worksGrid');
    const empty = document.getElementById('worksEmpty');

    grid.innerHTML = list.map(w => `
      <article class="work">
        <div class="work-photo ${w.imageAfter ? 'work-photo--pair' : ''}">
          ${w.image ? `<figure><img src="${esc(w.image)}" alt="${esc(w.title)} — до" loading="lazy">${w.imageAfter ? '<figcaption>До</figcaption>' : ''}</figure>` : ''}
          ${w.imageAfter ? `<figure><img src="${esc(w.imageAfter)}" alt="${esc(w.title)} — после" loading="lazy"><figcaption>После</figcaption></figure>` : ''}
        </div>
        <div class="work-body">
          <div class="work-cat">${esc(w.category || '')}</div>
          <h3>${esc(w.title)}</h3>
          ${w.desc ? `<p class="muted small">${esc(w.desc)}</p>` : ''}
        </div>
      </article>`).join('');

    grid.hidden = list.length === 0;
    empty.hidden = list.length > 0;
  }

  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-work-filter]');
    if (chip) {
      workFilter = chip.getAttribute('data-work-filter');
      renderWorks();
    }
  });

  /* ---------- форма записи ---------- */
  const today = AKTISH.todayISO();
  dateInput.min = today;
  dateInput.max = AKTISH.addDaysISO(60);
  dateInput.value = today;

  function fillDoctorSelect() {
    const doctors = AKTISH.publicDoctors();
    doctorSelect.innerHTML = doctors.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')
      + '<option value="any">Любой свободный</option>';
  }

  function openBooking(doctorId) {
    form.style.display = '';
    success.classList.remove('is-visible');
    form.reset();
    fillDoctorSelect();
    dateInput.value = today;
    dateInput.min = today;
    if (doctorId && doctorSelect.querySelector(`option[value="${doctorId}"]`)) {
      doctorSelect.value = doctorId;
    }
    overlay.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('bkName').focus(), 120);
    refreshSlots();
  }
  function closeBooking() {
    overlay.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  document.addEventListener('click', (e) => {
    const opener = e.target.closest('[data-open-booking]');
    if (opener) {
      e.preventDefault();
      openBooking(opener.getAttribute('data-doctor'));
    }
    if (e.target.closest('[data-close-booking]')) closeBooking();
  });

  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeBooking(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeBooking(); });

  const phone = document.getElementById('bkPhone');
  phone.addEventListener('input', () => {
    let v = phone.value.replace(/[^\d+]/g, '');
    if (v.startsWith('996') && v.length > 3) {
      const rest = v.slice(3);
      phone.value = '+996 ' + rest.slice(0, 3) + (rest.length > 3 ? ' ' + rest.slice(3, 6) : '') + (rest.length > 6 ? ' ' + rest.slice(6, 9) : '');
    } else {
      phone.value = v;
    }
  });

  /* ---------- слоты времени ---------- */
  const timeSelect = document.getElementById('bkTime');
  let lastSlots = [];

  function renderSlots(slots, note) {
    lastSlots = slots;
    if (!timeSelect) return;
    if (!slots.length) {
      timeSelect.innerHTML = '<option value="">Нет свободного времени</option>';
      timeSelect.disabled = true;
    } else {
      timeSelect.disabled = false;
      timeSelect.innerHTML = slots.map(t => `<option value="${t}">${t}</option>`).join('');
    }
    let hint = document.getElementById('slotHint');
    if (!hint && timeSelect.parentElement) {
      hint = document.createElement('small');
      hint.id = 'slotHint';
      hint.className = 'muted';
      hint.style.cssText = 'margin-top:4px;display:block;font-size:.78rem';
      timeSelect.parentElement.appendChild(hint);
    }
    if (hint) hint.textContent = note || (slots.length ? 'Свободно ' + slots.length + ' слотов' : 'На эту дату всё занято — выберите другой день');
  }

  async function slotsFor(doctorId, date) {
    if (doctorId !== 'any') return await AKTISH.freeSlots(doctorId, date);
    // «любой свободный»: объединяем время всех врачей
    const all = AKTISH.publicDoctors();
    const sets = await Promise.all(all.map(d => AKTISH.freeSlots(d.id, date)));
    const union = new Set();
    sets.forEach(list => list.forEach(t => union.add(t)));
    return Array.from(union).sort();
  }

  async function refreshSlots() {
    const docId = doctorSelect ? doctorSelect.value : '';
    const date = (dateInput && dateInput.value) || today;
    if (!docId || !date) { renderSlots([], 'Выберите врача и дату'); return; }
    if (!dateInput.value) dateInput.value = date;
    renderSlots([], 'Загружаю свободное время…');
    const slots = await slotsFor(docId, date);
    renderSlots(slots);
  }

  if (doctorSelect) doctorSelect.addEventListener('change', refreshSlots);
  if (dateInput) {
    const min = AKTISH.todayISO();
    dateInput.min = min;
    dateInput.max = AKTISH.addDaysISO(29);
    if (!dateInput.value) dateInput.value = min;
    dateInput.addEventListener('change', refreshSlots);
  }

  /* ---------- подтверждение номера ---------- */

  async function ensureVerified(phone, showError) {
    const conf = window.TELEGRAM || {};
    let code = '';
    try {
      code = await AKTISH.startVerification(phone);
    } catch (e) {
      console.warn('verify start', e);
      showError('Не удалось начать проверку номера. Попробуйте ещё раз.');
      return false;
    }
    if (code === 'VERIFIED') return true;

    return await new Promise((resolve) => {
      const panel = document.getElementById('verifyPanel');
      const link = document.getElementById('verifyLink');
      const status = document.getElementById('verifyStatus');
      const again = document.getElementById('verifyAgain');
      const tgUrl = 'https://t.me/' + conf.bot + '?start=' + encodeURIComponent(code);

      form.style.display = 'none';
      panel.style.display = 'block';
      link.href = tgUrl;
      status.textContent = 'Ждём подтверждения в Telegram…';
      status.style.color = '#5b736f';
      again.style.display = 'none';

      let tries = 0;
      const timer = setInterval(async () => {
        tries++;
        if (tries > 100) {                      // ~5 минут
          clearInterval(timer);
          status.textContent = 'Время ожидания истекло. Попробуйте снова.';
          status.style.color = '#c2453d';
          again.style.display = 'inline-flex';
          return;
        }
        try {
          const rows = await AKTISH.checkVerification(code);
          const st = rows && rows[0] && rows[0].status;
          if (st === 'verified') {
            clearInterval(timer);
            status.textContent = '✅ Номер подтверждён';
            status.style.color = '#0a5f50';
            setTimeout(() => {
              panel.style.display = 'none';
              form.style.display = '';
              resolve(true);
            }, 600);
          } else if (st === 'expired') {
            clearInterval(timer);
            status.textContent = 'Код истёк. Обновите страницу и начните заново.';
            status.style.color = '#c2453d';
            again.style.display = 'inline-flex';
          }
        } catch (e) { /* сеть моргнула — пробуем дальше */ }
      }, 3000);

      again.addEventListener('click', () => {
        clearInterval(timer);
        panel.style.display = 'none';
        form.style.display = '';
        resolve(false);
      }, { once: true });
    });
  }

  /* ---------- отправка заявки ---------- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameEl = form.elements['name'];
    const phoneEl = form.elements['phone'];
    const name = nameEl.value.trim();
    const tel = phoneEl.value.trim();
    const errBox = document.getElementById('bookingError');

    const showError = (msg) => {
      if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; }
    };
    if (errBox) errBox.style.display = 'none';

    if (name.length < 2) { nameEl.focus(); nameEl.style.borderColor = '#c2453d'; return; }
    if (tel.replace(/\D/g, '').length < 9) { phoneEl.focus(); phoneEl.style.borderColor = '#c2453d'; return; }
    form.querySelectorAll('input').forEach(i => i.style.borderColor = '');

    const chosen = timeSelect ? timeSelect.value : '';
    if (!chosen) { showError('Выберите свободное время — на этот день его нет'); return; }

    // перед отправкой проверим ещё раз: слот мог занять кто-то другой
    const isoDate = form.elements['date'].value || today;
    const pickedDoctor = form.elements['doctor'].value;

    let doctorId = pickedDoctor;
    if (pickedDoctor === 'any') {
      const docs = AKTISH.publicDoctors();
      for (const d of docs) {
        const list = await AKTISH.freeSlots(d.id, isoDate);
        if (list.includes(chosen)) { doctorId = d.id; break; }
      }
      if (doctorId === 'any') {
        showError('Это время только что заняли. Выберите другое.');
        await refreshSlots();
        return;
      }
    } else {
      const fresh = await AKTISH.freeSlots(doctorId, isoDate);
      if (!fresh.includes(chosen)) {
        renderSlots(fresh, 'Это время только что заняли — выберите другое');
        showError('Это время только что заняли. Выберите другое.');
        return;
      }
    }

    const button = form.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = 'Отправляю…'; }

    /* лимит броней на номер */
    try {
      const q = (await AKTISH.bookingQuota(tel))[0] || {};
      if (q.can_book === false) {
        showError('На этом номере уже 2 активные записи. Отмените одну по ссылке из сообщения — и сможете записаться снова.');
        return;
      }
    } catch (e) { console.warn('quota', e); }

    /* подтверждение номера через Telegram */
    const TGCONF = window.TELEGRAM || {};
    if (TGCONF.enabled && TGCONF.bot) {
      const verified = await ensureVerified(tel, showError);
      if (!verified) return;
    }

    let appt = null;
    try {
      appt = await AKTISH.addAppointment({
        name: name,
        phone: tel,
        doctor: doctorId,
        service: form.elements['service'].value,
        date: isoDate,
        time: chosen,
        comment: form.elements['comment'].value.trim(),
        status: 'new',
        source: 'site'
      });
    } catch (err) {
      if (button) { button.disabled = false; button.textContent = 'Отправить заявку'; }
      const msg = String(err && err.message || '');
      if (/уже есть запись|DUPLICATE/i.test(msg)) {
        showError('На эту дату у вас уже есть запись. Проверьте её по ссылке из прошлого сообщения или позвоните в клинику.');
      } else if (/занято|SLOT_TAKEN|overlap|exclusion/i.test(msg)) {
        showError('Это время только что заняли. Выберите другое.');
        await refreshSlots();
      } else {
        /* Достаём причину из ответа Supabase: {code, message, details, hint}.
           Без этого любая незнакомая ошибка превращалась в одну общую фразу. */
        let j = {};
        const jm = msg.match(/\{[\s\S]*\}/);
        if (jm) { try { j = JSON.parse(jm[0]); } catch (e) {} }

        const hintMap = {
          BOOKING_LIMIT:     'На этом номере уже 2 активные записи. Отмените одну, чтобы записаться снова.',
          DUPLICATE_BOOKING: 'На эту дату у вас уже есть запись.',
          TOO_FAR:           'Записаться можно не дальше 30 дней вперёд.',
          PAST_DATE:         'Эта дата уже прошла.'
        };

        if (hintMap[j.hint]) {
          showError(hintMap[j.hint]);
        } else if (j.message) {
          showError(j.message + (j.code ? ' [' + j.code + ']' : ''));
        } else {
          showError('Не удалось отправить заявку. Позвоните нам — примем по телефону.');
        }
        console.error('booking failed', { code: j.code, hint: j.hint, message: j.message, raw: msg });
      }
      return;
    }

    if (button) { button.disabled = false; button.textContent = 'Отправить заявку'; }

    const linkBox = document.getElementById('bookingLink');
    if (linkBox && appt && appt.token) {
      const url = location.origin + location.pathname.replace(/index\.html$/, '') + 'my.html?t=' + appt.token;
      linkBox.innerHTML = 'Управлять записью: <a href="' + url + '">открыть ссылку</a>' +
        '<br><small class="muted">Сохраните её — по ней можно перенести или отменить запись.</small>';
      linkBox.style.display = 'block';
    } else if (linkBox) {
      linkBox.style.display = 'none';
    }

    form.style.display = 'none';
    success.classList.add('is-visible');
    AKTISH.refresh().then(refreshSlots).catch(() => {});
  });

  /* ---------- мобильное меню ---------- */
  const burger = document.getElementById('burger');
  const nav = document.getElementById('nav');
  burger.addEventListener('click', () => nav.classList.toggle('is-open'));
  nav.addEventListener('click', (e) => { if (e.target.tagName === 'A') nav.classList.remove('is-open'); });

  /* ---------- контакты и цены из настроек (Supabase / CLINIC) ---------- */
  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (el && value) el.textContent = value;
  };
  const setHref = (id, value) => {
    const el = document.getElementById(id);
    if (el && value) el.href = value;
  };

  function applyContacts() {
    const c = AKTISH.CLINIC || {};

    if (c.phone) {
      setText('tel1', c.phone);
      setHref('tel1', 'tel:' + (c.phoneHref || ''));
      setText('callBtn', 'Позвонить');
    }
    if (c.phone2) {
      setText('tel2', c.phone2);
      setHref('tel2', 'tel:' + (c.phone2Href || ''));
    }
    if (c.phone) setText('waPhone', c.phone);
    if (c.address) setText('addr1', c.address);
    if (c.addressNote) setText('addrNote', c.addressNote);
    if (c.city) setText('addrCity', c.city);
    if (c.hoursWeek) setText('hoursWeek', c.hoursWeek);
    if (c.hoursSun) setText('hoursSun', c.hoursSun);
    if (c.mapUrl) {
      setHref('addrLink', c.mapUrl);
      setHref('mapBtn', c.mapUrl);
    }
    if (c.whatsapp) {
      const wa = document.getElementById('waRow');
      if (wa) wa.href = 'https://wa.me/' + c.whatsapp;
      setHref('waBtn', 'https://wa.me/' + c.whatsapp);
    }

    const handle = (c.instagram || '').trim();
    const url = (c.instagramUrl || '').trim();
    const nodes = ['igRow', 'igBtn', 'igFooter', 'igBandBtn']
      .map(id => document.getElementById(id)).filter(Boolean);
    const labels = ['igHandle', 'igHandleBand']
      .map(id => document.getElementById(id)).filter(Boolean);

    if (!handle || !url) {
      nodes.forEach(el => { el.hidden = true; });
      const band = document.querySelector('.igband');
      if (band) band.hidden = true;
      return;
    }
    labels.forEach(el => { el.textContent = handle; });
    nodes.forEach(el => { el.href = url; });
  }

  /* ---------- цены ---------- */
  function money(n) {
    return Number(n).toLocaleString('ru-RU').replace(/,/g, ' ');
  }

  function renderPrices() {
    const body = document.getElementById('priceBody');
    const list = AKTISH.getServices ? AKTISH.getServices() : [];
    if (!body || !list.length) return;

    body.innerHTML = list.map(s => {
      let price = '';
      if (!s.from && !s.to) price = 'бесплатно';
      else if (s.from === s.to) price = money(s.from) + ' сом';
      else price = `${money(s.from)} – ${money(s.to)} сом`;
      const note = (s.note && s.note.toLowerCase() !== price.toLowerCase()) ? ` <span class="muted small">— ${s.note}</span>` : '';
      return `<tr><td>${s.name}${note}</td><td>${price}</td></tr>`;
    }).join('');
  }

  /* ---------- запуск ---------- */
  (async function boot() {
    try { await AKTISH.init(); } catch (e) { console.error(e); }
    renderDoctors();
    renderWorks();
    renderPrices();
    applyContacts();
  })();
})();
