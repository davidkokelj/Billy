// Building blocks of the classroom: frame with the side menu, button, switch, dialog, picture of a task.
// Text from people goes only through text nodes and attributes, never through HTML.
'use strict';
(function () {
  const t = (...a) => App.t(...a);
  // h('div', { class: 'x', onclick: fn }, 'text', child, …)
  function h(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(a || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids.flat(9).filter(x => x != null && x !== false).map(x => (x instanceof Node ? x : document.createTextNode(String(x)))));
    return e;
  }
  const NS = 'http://www.w3.org/2000/svg', P = {
    home: 'M4 11.5L12 4.5L20 11.5M6.5 10V19.5H17.5V10', tasks: 'M9.5 6H20M9.5 12H20M9.5 18H20M4 6l1.2 1.2L7.2 5M4 12l1.2 1.2L7.2 11M4 18l1.2 1.2L7.2 17',
    students: 'M9 4.7a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M2.8 19.5C3.2 15.6 5.6 14 9 14s5.8 1.6 6.2 5.5M15.5 5.4a3.3 3.3 0 0 1 0 6.2M17.6 14.4c2.2.7 3.4 2.4 3.6 5.1',
    settings: 'M4 7H13M18.5 7H20M4 17H6.5M12 17H20M15.75 4.25a2.75 2.75 0 1 0 0 5.5a2.75 2.75 0 1 0 0-5.5M9.25 14.25a2.75 2.75 0 1 0 0 5.5a2.75 2.75 0 1 0 0-5.5', licence: 'M4 5.5H20V18.5H4ZM8 10H16M8 14H13', school: 'M3.5 20H20.5M5.5 20V9.5L12 5L18.5 9.5V20M10 20V15H14V20M12 9.5V11.5',
    edit: 'M5 19L5.8 15.2L16 5L19 8L8.8 18.2Z', next: 'M9.5 5.5L16 12L9.5 18.5', back: 'M14.5 5.5L8 12L14.5 18.5', plus: 'M12 5V19M5 12H19', check: 'M4.5 12.5L10 18L19.5 6.5', clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 7.5V12L15 14',
    mail: 'M3.5 6H20.5V18.5H3.5ZM3.5 7L12 13L20.5 7', copy: 'M8.5 8.5H19V20H8.5ZM5 15.5V4H15.5', close: 'M6 6L18 18M18 6L6 18', redo: 'M5 12a7 7 0 1 0 2.2-5.1L5 9M5 4.5V9H9.5',
  };
  function icon(name, size = 20) {
    const s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'), o = { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'check' ? 2.6 : 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    Object.entries(o).forEach(([k, v]) => s.setAttribute(k, v)); p.setAttribute('d', P[name]); s.append(p); return s;
  }
  function solid(d) { const s = icon('check'), p = s.firstChild; s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('fill', 'currentColor'); s.setAttribute('stroke', 'none'); p.setAttribute('d', d); return s; }

  let noteTimer = 0;
  function note(text, ms = 4000) { const n = document.getElementById('note'); clearTimeout(noteTimer); n.replaceChildren(h('p', {}, text)); noteTimer = setTimeout(() => n.replaceChildren(), ms); }
  // runs something for a button: no second click meanwhile, an error becomes a readable text
  async function busy(el, fn, show) {
    if (el.disabled) return undefined; el.disabled = true;
    try { return await fn(); } catch (e) { console.warn(e); (show || (x => note(x, 7000)))(App.errText(e)); return undefined; } finally { el.disabled = false; }
  }
  // kind: '' white, 'pri' black, 'pink'
  const button = (label, fn, o = {}) => { const b = h('button', { type: o.type || 'button', class: `btn ${o.kind || ''} ${o.cls || ''}`.trim(), 'aria-label': o.aria }, o.icon && icon(o.icon), label); if (fn) b.addEventListener('click', () => busy(b, () => fn(b), o.err)); return b; };
  const linkBtn = (label, href, o = {}) => h('a', { href, class: `btn ${o.kind || ''} ${o.cls || ''}`.trim(), 'aria-label': o.aria }, o.icon && icon(o.icon), label, o.after && icon(o.after));
  // fn(on) may fail: then the switch goes back
  function toggle(label, on, fn) {
    const b = h('button', { type: 'button', role: 'switch', class: 'sw', 'aria-checked': String(!!on), 'aria-label': label }, h('i'));
    b.addEventListener('click', () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); busy(b, async () => { try { await fn(v); } catch (e) { b.setAttribute('aria-checked', String(!v)); throw e; } }); });
    return b;
  }
  let ids = 0;
  // a label above a field; attributes as in h(), options for a select: [[value, text], …]
  function field(label, a = {}) {
    const id = 'f' + (++ids), tag = a.options ? 'select' : a.rows ? 'textarea' : 'input', { options, box, ...rest } = a;
    const el = h(tag, { id, class: options ? 'in' : null, ...rest, value: null }, (options || []).map(([v, x]) => h('option', { value: v }, x))); if (a.value != null) el.value = a.value;
    return { el, box: h('div', { class: 'f', style: box }, h('label', { for: id }, label), el) };
  }
  const section = (cls, title, ...kids) => h('section', { class: 'block ' + (cls || ''), 'aria-label': title }, title && h('h2', {}, title), kids);

  // ask({ title, text, ok, wide, fields: [field], check: async () => value }) → value, or null when it was closed
  function ask(o) {
    return new Promise(done => {
      const err = h('p', { class: 'err', role: 'alert' }), okB = h('button', { type: 'submit', class: 'btn pri' }, o.ok || t('ok')), title = 'd' + (++ids), from = document.activeElement; let val = null;
      const d = h('dialog', { 'aria-labelledby': title, class: o.wide ? 'wide' : null }, h('form', { method: 'dialog' }, h('h2', { id: title }, o.title), o.text && h('p', {}, o.text), (o.fields || []).map(f => f.box || f), err,
        h('div', { class: 'bs' }, o.only ? null : h('button', { type: 'button', class: 'btn', onclick: () => d.close() }, o.no || t('cancel')), okB)));
      d.querySelector('form').addEventListener('submit', e => { e.preventDefault(); err.textContent = ''; busy(okB, async () => { val = o.check ? await o.check() : true; d.close(); }, x => { err.textContent = x; }); });
      d.addEventListener('close', () => { d.remove(); done(val); setTimeout(() => { if (from && from.isConnected && document.activeElement === document.body) from.focus(); }); });   // the button is disabled until now
      document.body.append(d); d.showModal(); const f = d.querySelector('input,textarea,select'); if (!f) okB.focus();
    });
  }
  const fail = (key, values) => Object.assign(new Error(key), { key, values });

  // ---------- people, pictures, dates ----------
  const initials = n => { const w = String(n || '').split(/[\s._-]+/).filter(Boolean); return ((w[0] || '?')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };
  const avatar = (name, cls = '', photo) => (photo ? h('img', { class: 'av ' + cls, src: photo, alt: '' }) : h('span', { class: 'av ' + cls, 'aria-hidden': 'true' }, initials(name)));
  // a teacher's own task takes the picture of its robot cell
  const CELL = { 'fanuc-lrmate-200id-4s': 'three-parts', 'kuka-kr6-r900': 'stack-boxes', 'abb-irb120': 'weld-seam', 'ur-ur5e': 'move-axes' };
  const picture = (a, cls) => h('img', { class: cls, alt: '', src: `tasks/${a.slug || CELL[a.robot] || 'three-parts'}.jpg` });
  const LOC = () => (App.lang === 'sl' ? 'sl-SI' : 'en-GB'), date = (d, o) => new Intl.DateTimeFormat(LOC(), o).format(new Date(d));
  const long = d => date(d, { day: 'numeric', month: 'long' }), short = d => date(d, { day: 'numeric', month: 'short' }), full = d => date(d, { weekday: 'long', day: 'numeric', month: 'long' }), year = d => date(d, { day: 'numeric', month: 'short', year: 'numeric' });
  const month = d => date(d, { month: 'short' });
  function ago(d) { const day = x => { const y = new Date(x); y.setHours(12, 0, 0, 0); return y; }, n = Math.round((day(Date.now()) - day(d)) / 864e5); return n <= 0 ? t('today') : n === 1 ? t('yesterday') : n < 7 ? t('daysAgo', { n }) : short(d); }
  const num = x => (x == null ? '' : new Intl.NumberFormat(LOC(), { maximumFractionDigits: 2 }).format(x));

  const money = x => new Intl.NumberFormat(LOC(), { style: 'currency', currency: 'EUR' }).format(x || 0);

  // the robot at work, with a pause button; still when the person wants less movement
  // wide: the picture behind the sign-in, drawn for a whole window
  function clip(wide) {
    const big = wide && matchMedia('(min-width: 901px)').matches, LOOP = `img/school/pick-${big ? 'wide' : 'loop'}.webp`, STILL = `img/school/pick${big ? '-wide' : ''}.jpg`;
    const img = h('img', { src: LOOP, alt: t('robotAlt') }), src = h('source', { srcset: STILL, media: '(prefers-reduced-motion: reduce)' });
    const STOP = 'M5 3H8.5V17H5ZM11.5 3H15V17H11.5Z', GO = 'M6 3.5L16 10L6 16.5Z', b = h('button', { type: 'button', class: 'pause', 'aria-label': t('pause') }, solid(STOP)); let on = true;
    b.addEventListener('click', () => { on = !on; img.src = on ? LOOP : STILL; b.setAttribute('aria-label', t(on ? 'pause' : 'play')); b.replaceChildren(solid(on ? STOP : GO)); });
    return [h('picture', { class: 'clip' }, src, img), b];
  }
  const logo = () => h('div', { class: 'logo' }, h('img', { src: 'img/school/robodisce-wordmark.svg', alt: 'RoboDisce' }));

  // ---------- frame ----------
  const MENU = { s: [['home', 'home'], ['tasks', 'tasks']], t: [['home', 'home'], ['students', 'students'], ['settings', 'settings']], a: [['home', 'home', 'dashboard'], ['licences', 'licence'], ['history', 'clock']] };
  // who is signed in: a word and a colour next to the logo
  const role = area => { const [k, c] = area === 'a' ? ['administrator', 'r-a'] : area === 's' ? ['student', 'r-s'] : App.School.me.manages ? ['schoolAdmin', 'r-m'] : ['teacher', 'r-t']; return h('span', { class: 'role ' + c }, t(k)); };
  // o: area, page, title (text or node), actions, main (nodes), cls
  function shell(o) {
    const me = App.School.me, entry = (href, label, ic, on) => h('a', { class: 'n', href, 'aria-current': on ? 'page' : null }, icon(ic, 24), h('span', {}, label)), items = MENU[o.area].concat(o.area === 't' && me.manages ? [['school', 'school']] : []).map(([p, ic, key]) => entry(`#/${o.area}/${p}`, t(key || p), ic, o.page === p));
    return h('div', { class: 'shell' }, h('nav', { class: 'rail', 'aria-label': t('menu') }, h('div', { class: 'brand' }, logo(), role(o.area)), items),
      h('div', { class: 'page' }, h('header', { class: 'top' }, h('h1', { tabindex: '-1' }, o.title), h('span', { class: 'on-phone' }, role(o.area)), h('div', { class: 'act' }, o.actions),
        h('a', { class: 'acc', href: `#/${o.area}/profile`, 'aria-label': `${t('profile')}, ${me.name}`, 'aria-current': o.page === 'profile' ? 'page' : null }, avatar(me.name, '', App.UI.myPhoto), h('span', { class: 'nm' }, me.name))),
        h('main', { class: o.cls || 'main' }, o.main)));
  }
  // the name of the class; with more than one class it is a menu
  function classTitle(area, now) {
    const list = App.School.me.classes.filter(c => c.role === (area === 't' ? 'teacher' : 'student')); if (list.length < 2) return now.name;
    const s = h('select', { 'aria-label': t('class') }, list.map(c => h('option', { value: c.id }, c.name))); s.value = now.id; s.addEventListener('change', () => { App.pickClass(area, s.value); App.go(); }); return s;
  }
  async function copy(text) { try { await navigator.clipboard.writeText(text); note(t('copied')); } catch (e) { await ask({ title: t('copy'), only: true, fields: [field(t('copyLink'), { value: text, readonly: true })] }); } }
  // Excel in Slovenia: semicolons, and a mark at the start for the letters č, š, ž. A cell that begins like a formula stays text.
  const cell = v => { let s = String(v == null ? '' : v); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; if (typeof v === 'number' && App.lang === 'sl') s = s.replace('.', ','); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = (name, rows) => save(name + '.csv', '\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n') + '\r\n', 'text/csv');
  function save(name, text, type) { const u = URL.createObjectURL(new Blob([text], { type })), a = h('a', { href: u, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 10000); }

  App.UI = { h, icon, note, busy, button, linkBtn, toggle, field, section, ask, fail, avatar, picture, long, short, full, year, month, ago, num, money, csv, clip, logo, shell, classTitle, copy, save, myPhoto: null };
  App.Views = {};
})();
