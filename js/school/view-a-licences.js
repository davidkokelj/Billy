// Schools and licences. Only for the administrator; the database refuses everybody else.
'use strict';
(function () {
  const { h, shell, button, field, fail, note, ask, year, toggle, copy } = App.UI, t = (...a) => App.t(...a), S = () => App.School;
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function state(l) { const d = today(); if (!l) return ['none', '']; if (!l.active) return ['off', '']; if (l.ends_on < d) return ['ended', 'red']; if (l.starts_on > d) return ['starts', '']; return ['active', '']; }
  // the licence that counts now, otherwise the next one, otherwise the last one
  const main = s => { const o = { active: 0, starts: 1, off: 2, ended: 3 }; return s.licences.slice().sort((a, b) => o[state(a)[0]] - o[state(b)[0]] || b.ends_on.localeCompare(a.ends_on))[0] || null; };
  App.Views['a/licences'] = async () => {
    const list = await S().schools(); let edit = null;
    const side = h('section', { class: 'block col', style: 'flex:1 1 300px;gap:18px' });
    async function code(s) {
      const c = await S().newTeacherCode(s.id);
      await ask({ title: t('teacherCode'), text: t('codeOnce'), no: t('done'), ok: t('copy'), fields: [h('div', { class: 'kc' }, h('span', { class: 'grey' }, s.name), h('b', { style: 'font-size:28px;overflow-wrap:anywhere' }, c))], check: async () => { await copy(c); return true; } });
    }
    function form(s) {
      edit = s; const l = s && main(s), y = new Date().getFullYear() + (new Date().getMonth() > 5 ? 1 : 0); let on = l ? l.active : true;
      const n = field(t('name'), { type: 'text', maxlength: 120, value: s ? s.name : '' }), q = field(t('students'), { type: 'number', min: 1, max: 5000, value: l ? l.seats : 100, box: 'flex:1 1 100px' }), a = field(t('from'), { type: 'date', value: l ? l.starts_on : today(), box: 'flex:1.4 1 150px' }), u = field(t('until'), { type: 'date', value: l ? l.ends_on : `${y}-08-31`, box: 'flex:1.4 1 150px' });
      const p = field(t('licence'), { options: [['beta', t('planBeta')], ['school', t('planSchool')]], value: l ? l.plan : 'beta' }), i = field(t('note'), { type: 'text', maxlength: 500, placeholder: t('invoice'), value: l ? l.note : '' });
      const save = async () => {
        const seats = Number(q.el.value); if (!n.el.value.trim() || !u.el.value || !a.el.value || !(seats >= 1 && seats <= 5000)) throw fail('eEmpty'); if (u.el.value < a.el.value) throw fail('eDate');
        const id = await S().saveSchool(n.el.value.trim(), s && s.id); await S().saveLicence({ school: id, l_seats: Math.round(seats), l_starts: a.el.value, l_ends: u.el.value, l_active: on, l_plan: p.el.value, l_note: i.el.value.trim(), licence: l ? l.id : null }); note(t('saved')); await App.go();
      };
      const gone = async x => { if (await ask({ title: t('removeTeacher', { name: x.name }), text: t('removeTeacherText'), ok: t('remove'), check: async () => { await S().removeTeacher(x.id); return true; } })) await App.go(); };
      side.setAttribute('aria-label', s ? s.name : t('newSchool'));
      side.replaceChildren(...[h('h2', {}, s ? s.name : t('newSchool')), n.box, h('div', { class: 'fs' }, q.box, s ? a.box : null, u.box), p.box, i.box, s ? h('div', { class: 'set' }, h('span', { class: 'grow', style: 'font-weight:600' }, t('active')), toggle(t('active'), on, async v => { on = v; })) : null,
        h('div', { class: 'acts' }, button(t('save'), save, { kind: 'pri' }), s ? button(t('cancel'), async () => form(null)) : null),
        s && s.teachers.length ? h('div', {}, h('h2', { style: 'padding:8px 0' }, t('teachers')), h('ul', {}, s.teachers.map(x => h('li', { class: 'set', style: 'flex-wrap:wrap;padding:8px 0;gap:8px 16px' }, h('span', { class: 'grow', style: 'flex-basis:160px;overflow-wrap:anywhere' }, h('b', {}, x.name), h('br'), h('span', { class: 'grey' }, x.email)), button(t('remove'), () => gone(x), { cls: 'small-b', aria: t('removeStudent', { name: x.name }) }))))) : null].filter(Boolean));
      if (s) n.el.focus();
    }
    form(null);
    const rows = list.map(s => { const l = main(s), [k, c] = state(l); return h('tr', {}, h('th', { scope: 'row', class: 'name' }, s.name), h('td', {}, h('b', { class: 'nw' }, t('nOfM', { n: s.used, m: l ? l.seats : 0 }))), h('td', { class: 'nw' }, l ? year(l.ends_on) : ''), h('td', { class: c, style: c ? null : 'font-weight:600' }, t(k, k === 'starts' ? { date: App.UI.short(l.starts_on) } : {})),
      h('td', {}, h('div', { class: 'bs2' }, button(t('edit'), async () => form(s), { cls: 'small-b', aria: `${t('edit')}: ${s.name}` }), button(t('teacherCode'), () => code(s), { cls: 'small-b', aria: `${t('teacherCode')}: ${s.name}` })))); });
    return shell({ area: 'a', page: 'licences', title: t('licences'), main: [list.length ? h('section', { class: 'block tb', style: 'flex:3 1 620px' }, h('div', { class: 'box', tabindex: '0', role: 'region', 'aria-label': t('schools') }, h('table', { style: 'min-width:660px' }, h('thead', {}, h('tr', {}, ['school', 'students', 'until', 'state'].map((k, i) => h('th', { scope: 'col', class: i ? null : 'name' }, t(k))), h('td', { style: 'border:0;height:auto' }))), h('tbody', {}, rows)))) : null, side] });
  };
  App.Views['a/profile'] = async () => App.staffProfile('a', t('administrator'));
})();
