// Every call of the classroom to the server is in this file. Other files never talk to the server.
'use strict';
(function () {
  const db = () => { const c = App.schoolClient(); if (!c) throw Object.assign(new Error('no server'), { key: 'eNoServer' }); return c; };
  const run = async make => { const r = await App.schoolCall(make); if (r.error) throw r.error; return r.data; };
  const rpc = (name, args) => run(() => db().rpc(name, args));
  const answer = async (name, args) => { const r = await rpc(name, args); if (!r || r.ok === false) throw new Error((r && r.error) || ''); return r; };   // {ok, error}
  // the server gives at most 1000 rows at once
  const all = async make => { const out = []; for (;;) { const r = await run(() => make().range(out.length, out.length + 999)); out.push(...r); if (r.length < 1000) return out; } };
  const back = () => location.origin + location.pathname, PROVIDER = { microsoft: 'azure', google: 'google' };
  let me = null;

  const S = {
    get me() { return me; },
    // ---------- sign-in ----------
    session: async () => { const r = await db().auth.getSession(); return r.data.session; },
    sendCode: email => run(() => db().auth.signInWithOtp({ email })),
    verify: (email, token) => run(() => db().auth.verifyOtp({ email, token, type: 'email' })),
    login: (email, password) => run(() => db().auth.signInWithPassword({ email, password })),
    // the same password again is fine
    setPassword: async password => { try { await run(() => db().auth.updateUser({ password })); } catch (e) { if (e.code !== 'same_password') throw e; } if (me) me.password = true; },
    // the second step: a code from an app on the phone. state: 'new' no phone yet, 'code' the code is missing, 'ok'
    second: async () => { const f = (await run(() => db().auth.mfa.listFactors())).totp, l = await run(() => db().auth.mfa.getAuthenticatorAssuranceLevel()); return { id: f[0] && f[0].id, state: !f.length ? 'new' : l.currentLevel === 'aal2' && (l.currentAuthenticationMethods || []).some(m => m.method === 'totp' && m.timestamp > Date.now() / 1000 - 43000) ? 'ok' : 'code' }; },      // the code counts for 12 hours, the database says the same
    newPhone: async () => { for (const f of (await run(() => db().auth.mfa.listFactors())).all) if (f.status !== 'verified') await run(() => db().auth.mfa.unenroll({ factorId: f.id })); return run(() => db().auth.mfa.enroll({ factorType: 'totp', issuer: 'RoboDisce', friendlyName: 'phone' })); },
    phoneCode: (factorId, code) => run(() => db().auth.mfa.challengeAndVerify({ factorId, code })),
    provider: kind => run(() => db().auth.signInWithOAuth({ provider: PROVIDER[kind], options: { redirectTo: back(), scopes: 'email' } })),
    connect: kind => run(() => db().auth.linkIdentity({ provider: PROVIDER[kind], options: { redirectTo: back(), scopes: 'email' } })),
    ways: async () => { const r = await run(() => db().auth.getUserIdentities()); return r.identities.map(i => (i.provider === 'azure' ? 'microsoft' : i.provider)); },
    onSignOut: fn => db().auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT' && me) { me = null; fn(); } }),
    start: async () => { const r = await rpc('start_session').catch(async e => { if (/Sign in first/.test(e.message)) { await S.signOut(); e.refused = e.gone = true; } throw e; });      // the account was deleted, this browser still had its sign-in
      if (r.refused) { await S.signOut(); throw Object.assign(new Error(r.refused), { refused: true }); } me = r; return me; },
    // the server sends what waits; the change itself is already saved, so an error here stops nothing
    post: () => { const c = App.SchoolConfig; if (c.mail) fetch(c.url + '/functions/v1/mail', { method: 'POST', headers: { apikey: c.key } }).catch(() => {}); },
    request: async v => { await rpc('send_request', v); S.post(); }, licence: () => rpc('my_licence'),
    // ends the session here only; other computers stay signed in
    // "Stay signed in" belongs to one person, so it ends here too
    signOut: async () => { me = null; await db().auth.signOut({ scope: 'local' }).catch(() => {}); App.schoolStay(false); },
    join: code => answer('join_class', { code }), invite: (c, accept) => answer('answer_invite', { class: c, accept }),
    // ---------- student ----------
    work: c => rpc('my_work', { class: c }),
    setHidden: (c, blocks) => rpc('set_hidden', { class: c, blocks }),
    startTest: assignment => rpc('start_test', { assignment }),
    leave: c => run(() => db().from('class_members').delete().eq('class_id', c).eq('user_id', me.id)),
    // ---------- own data ----------
    saveProfile: async v => { await run(() => db().from('profiles').update(v).eq('id', me.id)); Object.assign(me, v); },
    photo: async () => { const r = await run(() => db().from('photos').select('data').eq('user_id', me.id)); return r[0] ? r[0].data : null; },
    savePhoto: data => run(() => (data ? db().from('photos').upsert({ user_id: me.id, data }) : db().from('photos').delete().eq('user_id', me.id))),
    exportMe: () => rpc('export_me'), deleteMe: () => rpc('delete_me'),
    // ---------- teacher ----------
    createClass: class_name => rpc('create_class', { class_name }),
    classes: () => run(() => db().from('classes').select('id, name, join_code, archived, created_by, show_points, show_grades, show_tests, show_photos').order('created_at')),
    teaching: async () => (await run(() => db().from('class_members').select('class_id').eq('user_id', me.id).eq('role', 'teacher'))).map(x => x.class_id),
    saveClass: (id, v) => run(() => db().from('classes').update(v).eq('id', id)),
    replaceCode: c => rpc('replace_code', { class: c }), addEmails: (c, list) => rpc('add_emails', { class: c, list }), deleteClass: c => rpc('delete_class', { class: c }), blocked: c => rpc('class_blocked', { c }),
    openInvites: async c => (await run(() => db().from('class_emails').select('email').eq('class_id', c))).length,
    students: async c => {
      const m = (await all(() => db().from('class_members').select('user_id, role, profiles(name)').eq('class_id', c).order('user_id'))).filter(x => x.role === 'student').map(x => ({ id: x.user_id, name: x.profiles ? x.profiles.name : '' }));
      const last = n => n.trim().split(/\s+/).pop(); return m.sort((a, b) => last(a.name).localeCompare(last(b.name), 'sl') || a.name.localeCompare(b.name, 'sl'));
    },
    photos: async ids => { const o = {}; for (let i = 0; i < ids.length; i += 50) for (const p of await run(() => db().from('photos').select('user_id, data').in('user_id', ids.slice(i, i + 50)))) o[p.user_id] = p.data; return o; },
    removeStudent: (c, u) => run(() => db().from('class_members').delete().eq('class_id', c).eq('user_id', u)),
    assignments: async c => {
      const a = await run(() => db().from('assignments').select('id, class_id, task_id, kind, minutes, title, max_points, opens_at, due_at, attempts, created_at').eq('class_id', c).order('created_at', { ascending: false }));
      const slug = new Map((await S.readyTasks(false)).map(t => [t.id, t.slug])); a.forEach(x => { x.slug = slug.get(x.task_id) || null; }); return a;
    },
    // the newest program of every student for every task: Map "assignment student" → submission
    newest: async ids => {
      const m = new Map(); if (!ids.length) return m;
      for (let i = 0; i < ids.length; i += 50) for (const s of await all(() => db().from('submissions').select('id, assignment_id, student_id, attempt, handed_in_at, late, grades(points, grade, redo)').in('assignment_id', ids.slice(i, i + 50)).order('id'))) {
        const k = s.assignment_id + ' ' + s.student_id, o = m.get(k); if (!o || o.attempt < s.attempt) m.set(k, s);
      }
      return m;
    },
    started: async c => new Set((await rpc('class_started', { class: c })).map(x => x.assignment + ' ' + x.student)),
    readyTasks: (full = true) => run(() => db().from('tasks').select(full ? 'id, slug, title, definition' : 'id, slug').is('owner', null).order('position')),
    saveTask: async (title, definition) => (await run(() => db().from('tasks').insert({ title, definition }).select('id')))[0].id,
    assign: v => rpc('assign', v),
    // a task the class already has
    openTask: assignment => rpc('open_assignment', { assignment }), editTask: v => rpc('edit_assignment', v), deleteTask: id => run(() => db().from('assignments').delete().eq('id', id)),
    handedIn: async id => (await run(() => db().from('submissions').select('id').eq('assignment_id', id).limit(1))).length > 0, testStarted: async id => (await run(() => db().from('test_starts').select('student_id').eq('assignment_id', id).limit(1))).length > 0,
    // ---------- the teacher who manages the school ----------
    schoolPeople: () => rpc('school_people'), addTeacher: async (mail, person) => { await rpc('school_add_teacher', { mail, person }); S.post(); }, dropInvite: mail => rpc('school_drop_invite', { mail }), removeColleague: teacher => rpc('school_remove_teacher', { teacher }), handOver: teacher => rpc('school_set_lead', { teacher }),
    removeAccountHere: person => rpc('school_remove_student', { person }), unblock: mail => rpc('school_unblock', { mail }), classTeacher: (c, teacher, teaches) => rpc('school_class_teacher', { class: c, teacher, teaches }),
    // ---------- administrator ----------
    schools: () => rpc('admin_overview'), history: () => rpc('admin_history'), saveSchool: (school_name, school) => rpc('admin_save_school', { school_name, school: school || null }), saveLicence: v => rpc('admin_save_licence', v),
    deleteSchool: school => rpc('admin_delete_school', { school }), deleteLicence: licence => rpc('admin_delete_licence', { licence }), addFile: v => rpc('admin_add_file', v), file: file => rpc('admin_file', { file }), deleteFile: file => rpc('admin_delete_file', { file }),
    adminAddTeacher: async (school, mail, person) => { await rpc('admin_add_teacher', { school, mail, person }); S.post(); }, mails: () => rpc('admin_mails'), adminDropInvite: mail => rpc('admin_drop_invite', { mail }), setLead: teacher => rpc('admin_set_lead', { teacher }), removeTeacher: teacher => rpc('admin_remove_teacher', { teacher }),
    requests: () => rpc('admin_requests'), approve: async v => { const r = await rpc('admin_approve', v); S.post(); return r; }, decline: request => rpc('admin_decline', { request }), saveDomains: (school, list) => rpc('admin_save_domains', { school, list }), removeAccount: person => rpc('admin_remove_account', { person }),

    // ---------- what this browser keeps of a person ----------
    unsent: () => { const u = me && me.id.slice(0, 8); return !!u && Object.keys(localStorage).some(k => k.includes('-u-' + u) && k.endsWith('.dirty')); },
    forget: async id => {
      const tag = '-u-' + id.slice(0, 8);
      Object.keys(localStorage).filter(k => k.includes(tag)).forEach(k => localStorage.removeItem(k));
      const list = window.indexedDB && indexedDB.databases ? await indexedDB.databases().catch(() => []) : [];
      await Promise.all(list.filter(d => d.name && d.name.includes(tag)).map(d => new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); })));
      Object.keys(sessionStorage).filter(k => /^robodisce\.(?!lang)/.test(k)).forEach(k => sessionStorage.removeItem(k));
    },
  };
  App.School = S;
})();
