// New task: start from a ready-made one, change what is needed, give it to the class.
'use strict';
(function () {
  const { h, shell, button, field, fail, note, ask } = App.UI, t = (...a) => App.t(...a), KEEP = 'robodisce.new';
  const read = () => { try { return JSON.parse(sessionStorage.getItem(KEEP)); } catch (e) { return null; } }, keep = v => { try { if (v) sessionStorage.setItem(KEEP, JSON.stringify(v)); else sessionStorage.removeItem(KEEP); } catch (e) { /* off */ } };
  const words = d => (App.lang === 'sl' && d.sl ? Object.assign({}, d, d.sl) : d);
  const inDays = n => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // what is checked and for how many points; v.on = the chosen checks, v.pts = their points, fixed = only to read. An empty field stays empty and counts as 0.
  App.checkList = (d, v, changed, fixed) => {
    const total = () => v.on.reduce((n, k) => n + (Number(v.pts[k]) || 0), 0), sum = h('span', {}, total()), say = () => { sum.textContent = total(); changed(); };
    return h('div', {}, h('div', { class: 'hdr' }, h('h2', {}, t('checked')), h('span', { class: 'grey' }, t('points'))), h('ul', {}, d.checks.map(c => {
      const id = 'k-' + c.id, label = d.labels[c.id] || c.id, on = h('input', { type: 'checkbox', id, checked: v.on.includes(c.id), disabled: fixed }), n = h('input', { type: 'number', class: 'num', min: 0, max: 100, step: 1, placeholder: '–', value: v.pts[c.id] || '', 'aria-label': t('pointsFor', { name: label }), disabled: fixed });
      on.addEventListener('change', () => { v.on = d.checks.map(x => x.id).filter(k => (k === c.id ? on.checked : v.on.includes(k))); say(); });
      n.addEventListener('input', () => { v.pts[c.id] = Math.min(100, Math.max(0, Math.round(Number(n.value)) || 0)); say(); }); n.addEventListener('change', () => { n.value = v.pts[c.id] || ''; });
      return h('li', { class: 'ck' }, on, h('label', { for: id }, label), n);
    })), h('div', { class: 'tot' }, h('span', {}, t('total')), sum));
  };
  App.Views['t/new'] = async ({ cls }) => {
    const ready = await App.School.readyTasks(), blocked = await App.School.blocked(cls.id); if (!ready.length) return shell({ area: 't', page: 'new', title: t('newTask'), main: h('section', { class: 'block grow' }, h('p', {}, t('noTasks'))) });
    const fresh = r => { const d = words(r.definition); return { from: r.id, title: d.title, text: d.text, on: d.checks.map(c => c.id), pts: Object.fromEntries(d.checks.map(c => [c.id, c.points])), kind: 'task', due: inDays(14), attempts: '3', minutes: '45', copy: null, copyOf: '' }; };
    let v = read(); if (!v || !ready.some(r => r.id === v.from)) v = fresh(ready[0]);
    const now = () => ready.find(r => r.id === v.from), content = () => JSON.stringify([v.from, v.title.trim(), v.text.trim(), v.on, v.on.map(k => v.pts[k])]);
    const same = () => { const f = fresh(now()); return JSON.stringify([f.from, f.title, f.text, f.on, f.on.map(k => f.pts[k])]) === content(); };
    function definition() {
      const d = JSON.parse(JSON.stringify(now().definition)), w = words(now().definition), title = v.title.trim(), text = v.text.trim();
      d.checks = d.checks.filter(c => v.on.includes(c.id)).map(c => { const x = Object.assign({}, c, { points: Number(v.pts[c.id]) }); if (x.needs && !v.on.includes(x.needs)) delete x.needs; return x; });
      if (title !== w.title || text !== w.text) { d.labels = w.labels; d.hints = w.hints; delete d.sl; }                       // the teacher's own words count for everybody
      d.title = title; d.text = text; delete d.due; delete d.slug; delete d.position; delete d.teacherHint; return d;
    }
    const total = () => v.on.reduce((n, k) => n + (Number(v.pts[k]) || 0), 0);
    async function ownCopy() {
      if (!v.title.trim() || !v.text.trim()) throw fail('eEmpty'); if (!(total() > 0)) throw fail('ePointsSum');
      if (!v.copy || v.copyOf !== content()) { const d = definition(); v.copy = await App.School.saveTask(d.title, d); v.copyOf = content(); keep(v); } return v.copy;
    }
    async function give() {
      const due = v.due ? new Date(v.due + 'T23:59:00') : null, m = Number(v.minutes); if (due && due < new Date()) throw fail('eDate'); if (v.kind === 'test' && !(m >= 5 && m <= 240 && Number.isInteger(m))) throw fail('eMinutes');
      const task = v.kind === 'task' && same() ? v.from : await ownCopy();
      await App.School.assign({ class: cls.id, task, due: due && due.toISOString(), attempts: v.attempts === 'x' ? null : Number(v.attempts), kind: v.kind, minutes: v.kind === 'test' ? m : null });
      keep(null); location.hash = '#/t/home'; note(t('given'));
    }
    async function tryIt() { keep(v); const id = same() ? now().slug : await ownCopy(); keep(v); location.href = `app.html?preview=${id}&u=${App.School.me.id.slice(0, 8)}`; }

    const box = h('div', { style: 'display:contents' });
    function draw() {
      const d = words(now().definition), bind = (f, k, after) => { f.el.addEventListener('input', () => { v[k] = f.el.value; keep(v); if (after) after(); }); return f.box; };
      const test = v.kind === 'test';
      const cells = h('fieldset', {}, h('legend', {}, t('robotCell')), h('div', { class: 'cells' }, ready.map(r => { const i = h('input', { type: 'radio', name: 'cell', checked: r.id === v.from }); i.addEventListener('change', () => { const o = v; v = Object.assign(fresh(r), { kind: o.kind, due: o.due, attempts: o.attempts, minutes: o.minutes }); keep(v); draw(); box.querySelector('input:checked').focus(); }); return h('label', { class: 'pc' }, i, h('img', { src: `tasks/${r.slug}.jpg`, alt: '' }), h('span', {}, words(r.definition).title)); })));
      const type = field(t('type'), { options: [['task', t('typeTask')], ['test', t('typeTest')]], value: v.kind }); type.el.addEventListener('change', () => { v.kind = type.el.value; keep(v); draw(); box.querySelectorAll('select')[0].focus(); });
      box.replaceChildren(...[App.blockedLine(blocked),
        h('section', { class: 'block col wide', style: 'flex:1.6 1 560px' }, cells, bind(field(t('name'), { type: 'text', maxlength: 120, value: v.title }), 'title'), bind(field(t('taskText'), { rows: 4, maxlength: 4000, value: v.text }), 'text'), d.teacherHint ? h('p', { class: 'grey' }, d.teacherHint) : null),
        h('section', { class: 'block col wide', style: 'flex:1 1 336px' }, type.box, h('div', { class: 'fs' }, bind(field(t('dueLabel'), { type: 'date', value: v.due, min: inDays(0), box: 'flex:1.4 1 170px' }), 'due'),
          test ? bind(field(t('minutesLabel'), { type: 'number', min: 5, max: 240, value: v.minutes, box: 'flex:1 1 110px' }), 'minutes') : bind(field(t('attempts'), { options: [['3', '3'], ['1', '1'], ['x', t('noLimit')]], value: v.attempts, box: 'flex:1 1 110px' }), 'attempts')),
        App.checkList(d, v, () => keep(v)),
        h('div', { style: 'margin-top:auto' }, button(t('openArm'), tryIt)))].filter(Boolean));
    }
    draw();
    return shell({ area: 't', page: 'new', title: t('newTask'), actions: [button(t('cancel'), async () => { keep(null); location.hash = '#/t/home'; }), button(t('give'), give, { kind: 'pri' })], main: box });
  };
})();
