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
        <div class="work-photo">${w.image ? `<img src="${esc(w.image)}" alt="${esc(w.title)}" loading="lazy">` : ''}</div>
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

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameEl = form.elements['name'];
    const phoneEl = form.elements['phone'];
    const name = nameEl.value.trim();
    const tel = phoneEl.value.trim();

    if (name.length < 2) { nameEl.focus(); nameEl.style.borderColor = '#c2453d'; return; }
    if (tel.replace(/\D/g, '').length < 9) { phoneEl.focus(); phoneEl.style.borderColor = '#c2453d'; return; }
    form.querySelectorAll('input').forEach(i => i.style.borderColor = '');

    AKTISH.addAppointment({
      name: name,
      phone: tel,
      doctor: form.elements['doctor'].value,
      service: form.elements['service'].value,
      date: form.elements['date'].value || today,
      time: form.elements['time'].value,
      comment: form.elements['comment'].value.trim(),
      status: 'new',
      source: 'site'
    });

    form.style.display = 'none';
    success.classList.add('is-visible');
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
