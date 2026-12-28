// Home of a student. "Edit" hides and shows blocks; what the class turned off is not there at all.
'use strict';
(function () {
  const { h, button, toggle, icon, picture, full, short, month, num, clip, shell, linkBtn } = App.UI, t = (...a) => App.t(...a);
  App.Views['s/home'] = async ({ cls }) => {
    const W = App.Work, work = W.read(await App.School.work(cls.id)), s = W.sums(work), tests = work.filter(a => a.kind === 'test'), todo = W.todo(work), done = W.done(work), next = todo.find(a => a.kind === 'task') || null, rest = todo.filter(a => a !== next && a.kind === 'task');
    let edit = false, first = true;
    const row = (a, right) => h('li', {}, W.row(a, '', picture(a), h('b', { class: 'grow' }, App.taskTitle(a)), right));
    const day = a => (a.due_at ? h('span', { class: 'day' }, h('b', {}, new Date(a.due_at).getDate()), month(a.due_at)) : null);
    const body = {
      points: () => (cls.show_points && work.length ? [h('div', { class: 'big-n' }, num(s.points), h('span', {}, ' ' + t('of', { n: num(s.of) }))), h('div', { class: 'prog' }, W.bar(s), h('span', { class: 'grey' }, t(s.wait ? 'progressWait' : 'progress', s)))] : null),
      tests: () => (cls.show_tests && tests.length ? h('ul', { class: 'list' }, tests.sort((a, b) => b.open - a.open || (a.due_at || '9').localeCompare(b.due_at || '9')).slice(0, 3).map(a => h('li', {}, W.row(a, '', day(a), h('span', { class: 'grow' }, h('b', {}, App.taskTitle(a)), h('br'), h('span', { class: 'grey' }, t('minutes', { n: a.minutes }))), a.state === 'new' ? null : W.state(a))))) : null),
      todo: () => (rest.length ? h('ul', { class: 'list' }, rest.slice(0, 5).map(a => row(a, a.state === 'redo' ? W.state(a) : h('span', { class: 'grey nw' }, a.due_at ? short(a.due_at) : '')))) : null),
      done: () => { const d = done.filter(a => a.kind === 'task' || !cls.show_tests || a.state === 'points'); return d.length ? h('ul', { class: 'list' }, d.slice(0, 5).map(a => row(a, W.state(a)))) : null; },
      grades: () => { const g = done.filter(a => a.g && a.g.grade != null); return cls.show_grades && g.length ? h('ul', { class: 'list' }, g.slice(0, 5).map(a => h('li', { class: 'row dead' }, h('span', { class: 'gr' }, a.g.grade), h('b', {}, App.taskTitle(a))))) : null; },
    };
    const block = k => {
      const b = body[k](), off = cls.hidden.includes(k); if (!b || (off && !edit)) return null;
      return h('section', { class: `block bl b-${k}${off ? ' off' : ''}${edit || first ? '' : ' pop'}`, 'aria-label': t(k) }, h('div', { class: 'hd' }, h('h2', {}, t(k)), edit && toggle(t('show', { name: t(k) }), !off, async on => {
        const list = on ? cls.hidden.filter(x => x !== k) : [...cls.hidden, k]; await App.School.setHidden(cls.id, list); cls.hidden = list; const e = page.querySelector('.b-' + k); if (e) e.classList.toggle('off', !on); })), h('div', { class: 'bd' }, b));
    };
    const big = () => next && h('section', { class: 'block next', 'aria-label': t('nextTask') }, h('div', { class: 'shot' }, next.slug === 'three-parts' ? clip() : h('div', { class: 'clip' }, picture(next))),
      h('div', { class: 'txt' }, h('h2', {}, App.taskTitle(next)), h('p', { class: 'grey' }, next.state === 'redo' ? [W.state(next), next.g.message && h('br'), next.g.message] : [next.due_at && t('due', { date: full(next.due_at) }), next.lateNow && ` · ${t('late')}`]), linkBtn(t('openTask'), W.address(next), { kind: 'pri', after: 'next' })));
    const page = h('div');
    function draw() {
      const side = ['points', 'tests'].map(block).filter(Boolean), low = ['todo', 'done', 'grades'].map(block).filter(Boolean), n = big(), any = Object.values(body).some(f => f());
      const b = any && button(t(edit ? 'done' : 'edit'), () => { edit = !edit; draw(); page.querySelector('.act .btn').focus(); }, { icon: edit ? 'check' : 'edit' });
      page.replaceChildren(shell({ area: 's', page: 'home', title: t('hi', { name: App.School.me.name.split(/\s+/)[0] }), actions: b, cls: 'dash' + (first ? ' anim' : ''), main: work.length
        ? [(n || side.length) && h('div', { class: 'r1' }, n, side.length ? h('div', { class: 'side' }, side) : null), low.length ? h('div', { class: 'r2' }, low) : null]
        : h('section', { class: 'block grow' }, h('p', {}, t('noTasks'))) }));
      first = false;
    }
    draw(); return page;
  };
})();
