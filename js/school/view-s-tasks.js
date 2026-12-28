// All tasks of a student: to do on the left, done on the right.
'use strict';
(function () {
  const { h, picture, shell, section, classTitle } = App.UI, t = (...a) => App.t(...a);
  App.Views['s/tasks'] = async ({ cls }) => {
    const W = App.Work, work = W.read(await App.School.work(cls.id)), many = App.School.me.classes.filter(c => c.role === 'student').length > 1;
    const list = l => h('ul', { class: 'list' }, l.map(a => h('li', {}, W.row(a, 't', picture(a), h('span', { class: 'grow' }, h('b', {}, App.taskTitle(a)), h('span', { class: 'grey' }, a.kind === 'test' ? [t('typeTest'), W.line(a)].filter(Boolean).join(' · ') : W.line(a))), W.state(a)))));
    const todo = W.todo(work), done = W.done(work);
    return shell({ area: 's', page: 'tasks', title: many ? classTitle('s', cls) : t('tasks'), main: work.length ? [section('half lead', t('todo'), todo.length ? list(todo) : h('p', { class: 'grey' }, t('noTodo'))), done.length ? section('half', t('done'), list(done)) : null] : section('half', '', h('p', {}, t('noTasks'))) });
  };
})();
