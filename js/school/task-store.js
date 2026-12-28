// The server behind a task in the simulator. Works only for a task of the classroom (the address has a long id, or the teacher's preview);
// the simulator without a task loads nothing of this and sends nothing.
'use strict';
(function () {
  const id = App.taskId, UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (!id || !(UUID.test(id) || (App.preview && App.taskUser))) return;
  let ready = null, me = null, gone = false, kind = 'task';
  const load = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('No connection. Load the page again.')); document.head.append(s); });
  const never = new Promise(() => {}), leave = to => { location.replace(to); return never; };
  const run = async make => { const r = await App.schoolCall(make); if (r.error) throw new Error(/fetch|network/i.test(r.error.message) ? 'No connection. Your program is saved in this browser.' : r.error.message); return r.data; };
  // signed in, and the same person as in the address: school computers are shared
  const db = () => (ready = ready || (async () => {
    for (const f of ['vendor/supabase-2.121.0.js', 'js/school/config.js', 'js/school/client.js']) await load(f);
    const c = App.schoolClient(); if (!c) throw new Error('The classroom is not set up yet.');
    const s = (await c.auth.getSession()).data.session; if (!s) return leave('school.html');
    if (s.user.id.slice(0, 8) !== App.taskUser) throw new Error('This task was opened by another person. Open it from your own page.');
    me = s.user.id; c.auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT') { gone = true; location.replace('school.html'); } }); return c;
  })());
  const words = d => (App.schoolLang() === 'sl' && d.sl ? Object.assign({}, d, d.sl) : d);
  const newest = async () => (await run(async () => (await db()).from('submissions').select('id, handed_in_at').eq('assignment_id', id).eq('student_id', me).order('attempt', { ascending: false }).limit(1)))[0] || null;

  const store = App.TaskStore = {
    user: { name: '' }, teacher: '', grades: true, home: 'school.html#/s/tasks', teacherHome: App.preview ? 'school.html#/t/new' : 'school.html#/t/home', get kind() { return kind; },
    async load() {
      const c = await db(), who = (await run(() => c.from('profiles').select('name').eq('id', me)))[0]; store.user.name = store.teacher = who ? who.name : '';
      if (App.preview) { const q = () => c.from('tasks').select('definition'), t = (await run(() => (UUID.test(id) ? q().eq('id', id) : q().eq('slug', id))))[0]; if (!t) return leave('school.html'); return words(t.definition); }
      if (App.reviewId && (await run(() => c.rpc('teaches_submission', { s: UUID.test(App.reviewId) ? App.reviewId : null }))) !== true) return leave('school.html');     // only the teacher of the class; everybody else goes home
      const a = await run(() => c.rpc('open_assignment', { assignment: id })); kind = a.kind;
      const k = (await run(() => c.from('assignments').select('class_id').eq('id', id)))[0]; if (k) { const x = (await run(() => c.from('classes').select('show_grades').eq('id', k.class_id)))[0]; store.grades = !!(x && x.show_grades); }
      let endsAt = null;
      if (a.kind === 'test' && a.ends_at && !App.reviewId) {      // the clock of a school computer can be wrong: count with the time of the website
        const d = await fetch('school.html', { method: 'HEAD', cache: 'no-store' }).then(x => Date.parse(x.headers.get('date')), () => NaN); endsAt = new Date(Date.parse(a.ends_at) + (Number.isFinite(d) ? Date.now() - d : 0)).toISOString();
      }
      return Object.assign({}, words(a.definition), { kind: a.kind, endsAt });
    },
    async draft() { const c = await db(), d = (await run(() => c.from('drafts').select('work, saved_at').eq('assignment_id', id).eq('student_id', me)))[0]; return d ? { work: d.work, savedAt: new Date(d.saved_at).toISOString() } : null; },
    async saveDraft(work) { const c = await db(); if (gone) return never; const saved_at = new Date().toISOString(); await run(() => c.from('drafts').upsert({ assignment_id: id, work, saved_at }, { onConflict: 'assignment_id,student_id' })); return saved_at; },
    async handed() { await db(); const s = await newest(); return s ? { at: s.handed_in_at } : null; },
    async handIn(work) { const c = await db(), s = await run(() => c.rpc('hand_in', { assignment: id, program: work })); App.schoolCheck(s); },   // the check runs on; if it fails, the review of the teacher starts it again
    async submission(sid) {
      const c = await db(), s = (await run(() => c.from('submissions').select('work, student_id, results(points)').eq('id', sid).eq('assignment_id', id)))[0]; if (!s) throw new Error('This program does not exist.');
      const p = (await run(() => c.from('profiles').select('name').eq('id', s.student_id)))[0]; if (!s.results) App.schoolCheck(sid);
      return { student: p ? p.name : '', work: s.work };
    },
    async returnPoints(sid, r) { const c = await db(); await run(() => c.rpc('return_points', { submission: sid, p: r.points, g: r.grade, msg: r.message, ask_changes: !!r.again })); },
  };
})();
