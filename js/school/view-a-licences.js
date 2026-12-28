// Schools and licences. Only for the administrator; the database refuses everybody else.
'use strict';
(function () {
  const { h, shell, button, field, fail, note, ask, year, toggle, copy } = App.UI, t = (...a) => App.t(...a), S = () => App.School;
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function state(l) { const d = today(); if (!l) return ['none', '']; if (!l.active) return ['off', '']; if (l.ends_on < d) return ['ended', 'red']; if (l.starts_on > d) return ['starts', '']; return ['active', '']; }
  // the licence that counts now, otherwise the next one, otherwise the last one
  const main = s => { const o = { active: 0, starts: 1, off: 2, ended: 3 }; return s.licences.slice().sort((a, b) => o[state(a)[0]] - o[state(b)[0]] || b.ends_on.localeCompare(a.ends_on))[0] || null; };
  App.Views['a/licences'] = async () => {
    const [list, asked, past] = await Promise.all([S().schools(), S().requests(), S().history()]); let edit = null;
    const side = h('section', { class: 'block col', style: 'flex:1 1 304px' });
    async function code(s) {
      const c = await S().newTeacherCode(s.id);
      await ask({ title: t('teacherCode'), text: t('codeOnce'), no: t('done'), ok: t('copy'), fields: [h('div', { class: 'kc' }, h('span', { class: 'grey' }, s.name), h('b', { class: 'long' }, c))], check: async () => { await copy(c); return true; } });
    }
    function form(s) {
      edit = s; const l = s && main(s), y = new Date().getFullYear() + (new Date().getMonth() > 5 ? 1 : 0); let on = l ? l.active : true;
      const n = field(t('name'), { type: 'text', maxlength: 120, value: s ? s.name : '' }), q = field(t('students'), { type: 'number', min: 1, max: 5000, value: l ? l.seats : 100, box: 'flex:1 1 100px' }), a = field(t('from'), { type: 'date', value: l ? l.starts_on : today(), box: 'flex:1.4 1 150px' }), u = field(t('until'), { type: 'date', value: l ? l.ends_on : `${y}-08-31`, box: 'flex:1.4 1 150px' });
      const p = field(t('licence'), { options: [['trial', t('planTrial')], ['school', t('planSchool')], ['beta', t('planBeta')]], value: l ? l.plan : 'school' }), w = field(t('domains'), { type: 'text', maxlength: 1000, placeholder: '@school.si', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: s ? s.domains.map(x => '@' + x).join(', ') : '' }), i = field(t('note'), { type: 'text', maxlength: 500, placeholder: t('invoice'), value: l ? l.note : '' });
      const save = async () => {
        const seats = Number(q.el.value); if (!n.el.value.trim() || !u.el.value || !a.el.value || !(seats >= 1 && seats <= 5000)) throw fail('eEmpty'); if (u.el.value < a.el.value) throw fail('eDate');
        const id = await S().saveSchool(n.el.value.trim(), s && s.id); if (!s) list.push({ id, name: n.el.value.trim(), domains: [], waiting: [], teachers: [], licences: [] }), s = list.at(-1); await S().saveDomains(id, w.el.value.split(/[\s,;]+/).filter(Boolean)); await S().saveLicence({ school: id, l_seats: Math.round(seats), l_starts: a.el.value, l_ends: u.el.value, l_active: on, l_plan: p.el.value, l_note: i.el.value.trim(), licence: l ? l.id : null }); note(t('saved')); await App.go();
      };
      const gone = async x => { if (await ask({ title: t('removeTeacher', { name: x.name }), text: t('removeTeacherText'), ok: t('remove'), check: async () => { await S().removeTeacher(x.id); return true; } })) await App.go(); };
      const drop = async x => { if (await ask({ title: t('dropTitle', { name: x.name }), text: t('dropText'), ok: t('delete'), check: async () => { await S().removeAccount(x.id); return true; } })) await App.go(); };
      side.setAttribute('aria-label', s ? s.name : t('newSchool'));
      side.replaceChildren(...[h('h2', {}, s ? s.name : t('newSchool')), n.box, w.box, h('div', { class: 'fs' }, q.box, s ? a.box : null, u.box), p.box, i.box, s ? h('div', { class: 'set' }, h('span', { class: 'grow', style: 'font-weight:600' }, t('active')), toggle(t('active'), on, async v => { on = v; })) : null,
        h('div', { class: 'acts' }, button(t('save'), save, { kind: 'pri' }), s ? button(t('cancel'), async () => form(null)) : null),
        s && s.teachers.length ? h('div', {}, h('h2', { style: 'padding:8px 0' }, t('teachers')), h('ul', {}, s.teachers.map(x => h('li', { class: 'set wrap' }, h('span', { class: 'grow', style: 'flex-basis:160px;overflow-wrap:anywhere' }, h('b', {}, x.name), h('br'), h('span', { class: 'grey' }, x.email)), button(t('remove'), () => gone(x), { cls: 'small-b', aria: t('removeStudent', { name: x.name }) }))))) : null,
        s && s.waiting.length ? h('div', {}, h('h2', { style: 'padding:8px 0' }, t('noClassYet')), h('ul', {}, s.waiting.map(x => h('li', { class: 'set wrap' }, h('span', { class: 'grow', style: 'flex-basis:160px;overflow-wrap:anywhere' }, h('b', {}, x.name), h('br'), h('span', { class: 'grey' }, x.email)), button(t('delete'), () => drop(x), { cls: 'small-b', aria: `${t('delete')}: ${x.name}` }))))) : null].filter(Boolean));
      if (s) n.el.focus();
    }
    form(null);
    // Yes opens the school, its address, the licence and the teacher in one step; then the e-mail is ready to send.
    async function yes(r) {
      const trial = r.kind === 'trial', d = new Date(), pad = x => String(x).padStart(2, '0'); if (trial) d.setDate(d.getDate() + App.Trial.days); else { d.setFullYear(d.getFullYear() + 1); d.setDate(d.getDate() - 1); }
      const q = field(t('students'), { type: 'number', min: 1, max: 5000, value: r.seats }), u = field(t('until'), { type: 'date', value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }), i = trial ? null : field(t('note'), { type: 'text', maxlength: 500, placeholder: t('invoice') });
      const ok = await ask({ title: r.known || r.school, text: `${t(trial ? 'wantTrial' : 'wantOrder')}, @${r.email.split('@')[1]}`, ok: t('approve'), fields: [q, u, i].filter(Boolean), check: async () => { const n = Number(q.el.value); if (!(Number.isInteger(n) && n >= 1 && n <= 5000)) throw fail('eSeatsNo'); if (!u.el.value || u.el.value < today()) throw fail('eDate'); await S().approve({ request: r.id, l_seats: n, l_ends: u.el.value, l_note: i ? i.el.value.trim() : '' }); return { n, u: u.el.value }; } });
      if (!ok) return; const say = (k, v) => App.t(k, v), lang = App.lang; App.lang = r.locale; let to; try { to = `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(say(trial ? 'mailTrial' : 'mailOrder'))}&body=${encodeURIComponent(say('mailText', { name: r.name, what: say(trial ? 'mailTrial' : 'mailOrder'), n: ok.n, date: year(ok.u), link: location.origin + location.pathname }))}`; } finally { App.lang = lang; }
      await App.go(); if (await ask({ title: t('approved'), text: t('approvedText', { email: r.email }), ok: t('writeMail'), no: t('done') })) location.href = to;
    }
    const no = async r => { if (await ask({ title: t('declineTitle', { name: r.school }), ok: t('decline'), check: async () => { await S().decline(r.id); return true; } })) await App.go(); };
    const inbox = asked.length ? h('section', { class: 'block t1', style: 'flex:1 1 100%', 'aria-label': t('requests') }, h('h2', {}, t('requests'), h('span', { class: 'cnt' }, asked.length)), h('ul', {}, asked.map((r, i) => h('li', { class: 'set wrap' }, h('span', { class: 'grow', style: 'flex-basis:220px;overflow-wrap:anywhere' }, h('b', {}, r.school), h('br'), h('span', { class: 'grey' }, `${r.name}, ${r.email}`)), h('span', { class: 'nw' }, `${t(r.kind === 'trial' ? 'wantTrial' : 'wantOrder')}, ${r.seats}`), h('span', { class: 'grey nw' }, App.UI.ago(r.created_at)),
      h('div', { class: 'bs2' }, button(t('approve'), () => yes(r), { kind: i ? '' : 'pri', cls: 'small-b', aria: `${t('approve')}: ${r.school}` }), button(t('decline'), () => no(r), { cls: 'small-b', aria: `${t('decline')}: ${r.school}` })))))) : null;
    const rows = list.map(s => { const l = main(s), [k, c] = state(l); return h('tr', {}, h('th', { scope: 'row', class: 'name' }, s.name), h('td', {}, h('b', { class: 'nw' }, t('nOfM', { n: s.used, m: s.seats || (l ? l.seats : 0) }))), h('td', { class: 'nw' }, l ? year(l.ends_on) : ''), h('td', { class: c, style: c ? null : 'font-weight:600' }, t(k, k === 'starts' ? { date: App.UI.short(l.starts_on) } : {})),
      h('td', {}, h('div', { class: 'bs2' }, button(t('edit'), async () => form(s), { cls: 'small-b', aria: `${t('edit')}: ${s.name}` }), button(t('teacherCode'), () => code(s), { cls: 'small-b', aria: `${t('teacherCode')}: ${s.name}` })))); });
    // who changed what: only the values that are different
    const LABEL = { name: 'name', domain: 'domains', plan: 'licence', seats: 'students', starts_on: 'from', ends_on: 'until', active: 'active', note: 'note' }, KIND = { schools: 'school', licences: 'licence', school_domains: 'domains', teacher_codes: 'teacherCode' };
    const val = (k, v) => (k === 'active' ? t(v ? 'active' : 'off') : /_on$/.test(k) ? year(v) : k === 'plan' ? t({ trial: 'planTrial', school: 'planSchool', beta: 'planBeta' }[v]) : k === 'domain' ? '@' + v : v === '' ? '–' : String(v));
    const said = x => { const o = x.old || {}, n = x.new || {}, ks = Object.keys(LABEL).filter(k => (k in o || k in n) && o[k] !== n[k]); return x.old && x.new ? ks.map(k => `${t(LABEL[k])}: ${val(k, o[k])} → ${val(k, n[k])}`).join(', ') : `${t(x.new ? 'added' : 'deleted')}: ${t(KIND[x.what])}${x.what === 'teacher_codes' ? '' : ' ' + ks.filter(k => (x.new || x.old)[k] !== '').map(k => val(k, (x.new || x.old)[k])).join(', ')}`; };
    const log = past.length ? h('section', { class: 'block tb', 'aria-label': t('history') }, h('h2', { style: 'padding:16px 16px 0' }, t('history')), h('div', { class: 'box', tabindex: '0', role: 'region', 'aria-label': t('change') }, h('table', { style: 'min-width:660px' }, h('thead', {}, h('tr', {}, ['when', 'school', 'change', 'who'].map(k => h('th', { scope: 'col' }, t(k))))),
      h('tbody', {}, past.map(x => h('tr', {}, h('td', { class: 'nw grey' }, new Date(x.at).toLocaleString(App.lang === 'sl' ? 'sl-SI' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })), h('td', {}, x.school), h('td', { style: 'overflow-wrap:anywhere' }, said(x)), h('td', { class: 'grey' }, x.who))))))) : null;
    return shell({ area: 'a', page: 'licences', title: t('licences'), main: [inbox, list.length ? h('section', { class: 'block tb', style: 'flex:3 1 620px' }, h('div', { class: 'box', tabindex: '0', role: 'region', 'aria-label': t('schools') }, h('table', { style: 'min-width:660px' }, h('thead', {}, h('tr', {}, ['school', 'students', 'until', 'state'].map((k, i) => h('th', { scope: 'col', class: i ? null : 'name' }, t(k))), h('td', { style: 'border:0;height:auto' }))), h('tbody', {}, rows)))) : null, side, log] });
  };
  App.Views['a/profile'] = async () => App.staffProfile('a', t('administrator'));
})();
