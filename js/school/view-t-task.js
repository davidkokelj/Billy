// A task the class already has: what it says, what is checked, and changing it.
'use strict';
(function () {
  const { h, shell, button, field, fail, note, ask, picture } = App.UI, t = (...a) => App.t(...a);
  const words = d => (App.lang === 'sl' && d.sl ? Object.assign({}, d, d.sl) : d), day = x => { if (!x) return ''; const d = new Date(x); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  App.Views['t/task'] = async ({ cls, id }) => {
    const S = App.School, a = (await S.assignments(cls.id)).find(x => x.id === id); if (!a) { location.replace('#/t/home'); return h('div'); }
    const [o, handed, started] = await Promise.all([S.openTask(id), S.handedIn(id), a.kind === 'test' ? S.testStarted(id) : false]), d = words(o.definition), test = a.kind === 'test';
    const v = { on: d.checks.map(c => c.id), pts: Object.fromEntries(d.checks.map(c => [c.id, c.points])) };
    const n = field(t('name'), { type: 'text', maxlength: 120, value: d.title }), x = field(t('taskText'), { rows: 6, maxlength: 4000, value: d.text }), due = field(t('dueLabel'), { type: 'date', value: day(a.due_at), box: 'flex:1.4 1 170px' });
    const list = a.attempts >= 50 ? 'x' : String(a.attempts), tries = field(t('attempts'), { options: [...new Set(['1', '2', '3', '5', '10', ...(list === 'x' ? [] : [list])])].sort((p, q) => p - q).map(k => [k, k]).concat([['x', t('noLimit')]]), value: list, box: 'flex:1 1 110px' }), mins = field(t('minutesLabel'), { type: 'number', min: 5, max: 240, value: a.minutes, box: 'flex:1 1 110px', disabled: started });
    const save = async () => {
      if (!n.el.value.trim() || !x.el.value.trim()) throw fail('eEmpty'); const m = Number(mins.el.value); if (test && !(Number.isInteger(m) && m >= 5 && m <= 240)) throw fail('eMinutes'); if (!handed && !(v.on.reduce((s, k) => s + (Number(v.pts[k]) || 0), 0) > 0)) throw fail('ePointsSum');
      await S.editTask({ assignment: id, name: n.el.value.trim(), body: x.el.value.trim(), due: due.el.value ? (due.el.value === day(a.due_at) ? a.due_at : new Date(due.el.value + 'T23:59:00').toISOString()) : null, tries: tries.el.value === 'x' ? null : Number(tries.el.value), mins: test ? m : null, pts: handed ? null : Object.fromEntries(v.on.map(k => [k, Number(v.pts[k]) || 0])), lang: App.lang });
      location.hash = '#/t/home'; note(t('saved'));
    };
    const drop = async () => { if (await ask({ title: t('deleteTask', { name: App.taskTitle(a) }), text: t('deleteTaskText'), ok: t('delete'), check: async () => { await S.deleteTask(id); return true; } })) location.hash = '#/t/home'; };
    const side = App.checkList(d, v, () => {}, handed);
    return shell({ area: 't', page: 'task', title: t(test ? 'editTest' : 'editTask'), actions: [button(t('cancel'), async () => { location.hash = '#/t/home'; }), button(t('save'), save, { kind: 'pri' })], main: [
      h('section', { class: 'block col wide', style: 'flex:1.6 1 560px', 'aria-label': t('task') }, picture(Object.assign({ robot: (o.definition.record || {}).robotId }, a), 'cover'), n.box, x.box),
      h('section', { class: 'block col wide', style: 'flex:1 1 336px', 'aria-label': t('checked') }, h('div', { class: 'fs' }, due.box, test ? mins.box : tries.box), side, handed ? h('p', { class: 'grey' }, t('pointsFixed')) : null, h('div', { style: 'margin-top:auto' }, button(t('delete'), drop, { kind: 'quiet' })))] });
  };
})();
