// Task mode: app.html?task=<id> opens a school task in the normal simulator.
// app.html?task=<id>&review=<submission> opens a handed-in program for the teacher: the same simulator with the tab "Review".
// Adds the tab "Task" on the left, the state of saving and "Hand in" in the top bar. Everything else is ArmCtrl as it is.
'use strict';
(function () {
  const id = App.taskId;
  if (!id) return;
  const { $, esc, icon } = App, ls = App.Store.ls;
  const T = { task: null, res: null, busy: false, handed: null, main: null };

  // ---------- all windows of this task ----------
  // Before the work is read, every other window (programming window, second tab) stores its text.
  const sync = window.BroadcastChannel ? new BroadcastChannel(App.scoped('armctrl-flush')) : null, answers = new Map();
  const flushHere = async () => { if (App.Editor && App.Editor.flush) await App.Editor.flush(); return !(App.Editor && App.Editor.unsaved()); };
  if (sync) sync.onmessage = async e => {
    const m = e.data; if (!m) return;
    if (m.ask) { sync.postMessage({ here: m.ask }); let ok = false; try { ok = await flushHere(); } catch (x) { console.error(x); } sync.postMessage({ done: m.ask, ok }); return; }
    const a = answers.get(m.here || m.done); if (!a) return;
    if (m.here) a.here++; else { a.done++; if (!m.ok) a.bad = true; }
  };
  async function flushAll() {
    let ok = await flushHere();
    if (sync) {
      const n = Date.now() + '-' + Math.random(), a = { here: 0, done: 0, bad: false }; answers.set(n, a); sync.postMessage({ ask: n });
      const t = Date.now(), wait = ms => new Promise(x => setTimeout(x, ms));
      await wait(250); while (a.done < a.here && Date.now() - t < 4000) await wait(50);
      answers.delete(n); if (a.bad || a.done < a.here) ok = false;
    }
    if (!ok) throw new Error('A program is not saved. Open the editor and choose which version to keep.');
  }
  // The school part sets App.TaskStore before this file (js/school/task-store.js): the demo reads tasks/ and keeps everything in this browser.
  // Two functions exist only there: draft() gives { work, savedAt } or null, saveDraft(work) gives savedAt.
  const store = App.TaskStore || {
    user: { name: 'Luka Vidmar' }, home: 'index.html', teacherHome: 'index.html', // with the classroom: school.html#/s/tasks and school.html#/t/home
    load: async () => { const r = await fetch(`tasks/${id}.json`); if (!r.ok) throw new Error('This task does not exist.'); return r.json(); },
    handIn: async work => { if (!ls.set('handed', { at: new Date().toISOString(), work })) throw new Error('This browser has no space left.'); },
    handed: async () => ls.get('handed', null),
    submission: async s => { const r = await fetch(`tasks/${s}.json`); if (!r.ok) throw new Error('This program does not exist.'); return r.json(); },
    returnPoints: async (s, r) => { if (!ls.set('returned', Object.assign({ s }, r))) throw new Error('This browser has no space left.'); }, // r: { points, grade, message, again }; grade is null without a grade
    grades: true, // false when the class works without grades
  };

  const review = App.reviewId, preview = App.preview, own = !review && !preview;
  // The workstation window (workstation.html) does not know tasks yet, so 'cell' stays locked even with rules.editWorkstation.
  const can = what => what === 'program' || (what === 'assistant' && !review && !!(T.task && T.task.rules.assistant));

  // A test of the classroom: no Check, the time runs on the server, and at the end the program is handed in once without a question.
  const test = () => own && !!T.task && T.task.kind === 'test';
  function clock() {
    const e = document.createElement('span'); e.id = 'tkTime'; e.setAttribute('role', 'timer'); $('#tkSaved').before(e); let sent = !!T.handed, tries = 0;
    const lock = text => { e.textContent = text; $('#tkHand').disabled = true; };
    const tick = async () => {
      const left = Math.ceil((Date.parse(T.task.endsAt) - Date.now()) / 1000);
      if (T.handed) { lock('Handed in'); clearInterval(n); return; }
      if (left > 0) { e.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; return; }
      lock('Time is over'); if (sent) return; sent = true;
      try { await store.handIn(await work()); T.handed = { at: new Date().toISOString() }; clearInterval(n); lock('Handed in'); bar(); App.toast('Time is over. Your program was handed in.', 'ok', 8000); }
      catch (x) { if (++tries < 5) setTimeout(() => { sent = false; }, 3000); else { clearInterval(n); App.toast('Not handed in: ' + x.message, 'error', 15000); } }
    };
    const n = setInterval(tick, 500); tick();
  }
  // The main program of the task, whatever is loaded in the simulator at the moment. It comes from the library, where the editor saves.
  async function mainProgram() {
    const r = T.main && await App.Programs.get(T.main); if (r) return r;
    const g = App.Control.getProgram(), n = g && await App.Programs.get(g.id); // the student deleted it: the loaded program takes its place
    if (!n) throw new Error('There is no program. Create one in the editor and run it once.');
    T.main = n.id; ls.set('main', n.id); return n;
  }
  // all = also the programs that are not called yet: for the draft, so nothing is missing on another computer
  async function work(all = false) {
    await flushAll();
    const r = await mainProgram(), pick = p => ({ name: p.name, src: p.src, pos: p.pos }), rid = App.state.project.robotId,
      subs = all ? (await App.Programs.list()).filter(p => p.id !== r.id && p.robotId === rid) : (await App.Programs.closure(Object.assign({}, r, { robotId: rid }))).list;
    return { format: 'armctrl-work', version: 1, main: pick(r), subs: subs.map(pick) };
  }
  async function check() {
    if (T.busy || test()) return;
    T.busy = true; T.res = null; paint();
    try { T.res = await App.Check.evaluate(App, T.task, await work()); } catch (e) { App.toast(e.message, 'error', 6000); }
    T.busy = false; paint(); const b = $('#tkCheck'); if (b && (!document.activeElement || document.activeElement === document.body)) b.focus();
  }
  async function handIn() {
    try {
      const m = await mainProgram(), again = T.handed ? '<p>This replaces the program you handed in before.</p>' : '';
      if (!(await App.Shell.confirm('Hand in this program?', `<p>${esc(m.name)}</p>${again}`, 'Hand in'))) return;
      await store.handIn(await work()); T.handed = { at: new Date().toISOString() }; bar(); App.toast('Handed in. Your teacher can see it now.', 'ok', 5000);
    } catch (e) { App.toast('Not handed in: ' + e.message, 'error', 8000); }
  }

  // ---------- tab "Review" ----------
  function paintReview() {
    const t = T.task, r = T.res, s = T.sub;
    $('#pTask').innerHTML = `<div class="scroll tk"><h3>${esc(s.student)}</h3><p class="tk-h">${esc(t.title)}</p>${list()}
      <div class="tk-p"><label for="tkP">Points</label><input id="tkP" type="number" min="0" max="${r ? r.max : 0}" value="${r ? r.points : ''}"><span>of ${r ? r.max : ''}</span></div>
      ${store.grades === false ? '' : `<div class="tk-p"><label for="tkG">Grade</label><select id="tkG"><option value="">None</option>${[5, 4, 3, 2, 1].map(g => `<option>${g}</option>`).join('')}</select></div>`}
      <label for="tkM">Message</label><textarea id="tkM" rows="4" maxlength="2000"></textarea>
      <button class="pri" id="tkRet"${r ? '' : ' disabled'}>Return</button>${store.kind === 'test' ? '' : `<button id="tkAgain"${r ? '' : ' disabled'}>Ask for changes</button>`}</div>`;
    const send = again => async () => {
      const v = $('#tkP').value.trim(), p = Number(v); if (!v || !Number.isFinite(p) || p < 0 || p > T.res.max) { App.toast(`Enter points from 0 to ${T.res.max}.`, 'error'); return; }
      try { await store.returnPoints(review, { points: p, grade: again || !$('#tkG') ? null : Number($('#tkG').value) || null, message: $('#tkM').value.trim(), again }); App.toast(again ? 'Sent back for changes.' : `Returned with ${p} points.`, 'ok', 4000); } catch (e) { App.toast(e.message, 'error', 6000); }
    };
    $('#tkRet').addEventListener('click', send(false)); if ($('#tkAgain')) $('#tkAgain').addEventListener('click', send(true));
  }

  // ---------- tab "Task" ----------
  // "needs": a check that is fulfilled but gives no points yet, because a more important one is missing (thin tick)
  const missing = c => { const o = c.needs && T.res ? T.task.checks.findIndex(x => x.id === c.needs) : -1; return o >= 0 && !T.res.checks[o].ok ? T.task.checks[o] : null; };
  const list = () => `<ul class="tk-c">${T.task.checks.map((c, i) => { const x = T.res && T.res.checks[i], w = x && x.ok && missing(c); return `<li class="${x ? (w ? 'wait' : x.ok ? 'ok' : 'no') : ''}" style="--i:${i}"><span class="tk-m">${x ? icon(x.ok ? 'check' : 'close') : ''}</span><span><b>${esc(T.task.labels[c.id])}</b>${x && !x.ok ? `<i>${esc(x.info)}</i>` : ''}</span></li>`; }).join('')}</ul>`;
  function result() {
    const r = T.res; if (r.checks.every(c => c.ok)) return 'All done. You can hand it in.';
    const m = T.task.checks.map(missing).find(Boolean);
    return m ? `Still missing: ${T.task.labels[m.id]}.` : `${r.checks.filter(c => c.ok).length} of ${r.checks.length} done.`;
  }
  function paint() {
    const t = T.task, el = $('#pTask'), r = T.res; if (!t) return;
    if (review) { paintReview(); return; }
    el.innerHTML = `<div class="scroll tk"><h3>${esc(t.title)}</h3><p>${esc(t.text)}</p>${(t.hints || []).map(h => `<p class="tk-h">${esc(h)}</p>`).join('')}
      ${list()}
      ${test() ? '' : `<button id="tkCheck"${T.busy ? ' disabled' : ''}>${T.busy ? 'Checking…' : 'Check'}</button>`}
      ${r ? `<p class="tk-r" role="status">${esc(result())}</p>` : ''}</div>`;
    if ($('#tkCheck')) $('#tkCheck').addEventListener('click', check);
  }

  // ---------- top bar ----------
  let state = 'Saved';
  function bar() { const s = $('#tkSaved'); if (s) s.textContent = state; const h = $('#tkHand span'); if (h) h.textContent = T.handed ? 'Hand in again' : 'Hand in'; }
  function initBar() {
    const f = $('#bFile'), n = f.cloneNode(false); n.innerHTML = icon('back') + `<span>${preview ? 'Back' : review ? 'Class' : 'My tasks'}</span>`; n.title = 'Back'; n.classList.add('tk-back');
    f.replaceWith(n); n.addEventListener('click', () => { location.href = own ? store.home : store.teacherHome; });
    $('#bSave').hidden = true; $('#bModel').hidden = true; $('#bUser').hidden = true;
    const w = document.createElement('div'); w.className = 'tk-bar';
    if (!own) { w.innerHTML = `<span class="tk-user">${esc(store.teacher || 'Ana Kovač')}</span>`; $('#bEstop').before(w); return; }
    w.innerHTML = `<span id="tkSaved" role="status"></span><button id="tkHand">${icon('export')}<span></span></button><span class="tk-user">${esc(store.user.name)}</span>`;
    $('#bEstop').before(w); $('#tkHand').addEventListener('click', handIn); bar(); if (test()) clock();
  }
  // autosave: 2 s after the last change
  let timer = 0;
  // "dirty" stays in this browser until the server has the work: opening the task again sends it, and sign-out can warn
  function touch() { state = 'Saving…'; bar(); if (own) ls.set('dirty', Date.now()); clearTimeout(timer); timer = setTimeout(async () => { await save(); bar(); }, 2000); }
  async function save() {
    try {
      if (!(await App.Session.save(true))) { state = 'Not saved'; return; }
      const at = ls.get('dirty', 0);
      if (own && store.saveDraft) ls.set('draftAt', await store.saveDraft(await work(true)));
      if (own && ls.get('dirty', 0) === at) ls.del('dirty');
      state = 'Saved';
    } catch (e) { console.warn(e); state = store.saveDraft ? 'Only saved on this computer' : 'Not saved'; }
  }

  // removes everything of this review, so a program that was handed in again never mixes with the one before
  async function clear(pid) {
    for (const p of await App.Programs.list()) await App.Programs.remove(p.id);
    if (await App.Projects.get(pid)) await App.Projects.remove(pid);
  }
  async function open() {
    if (App.taskError) throw new Error('This address is not complete.');
    T.task = await store.load(); T.handed = own ? await store.handed() : null;
    if (review) T.sub = await store.submission(review);
    const t = T.task, r = t.record, pid = 'task-' + id;
    if (!own) await clear(pid);
    let p = await App.Projects.get(pid), from = review ? T.sub.work : t.start;
    // work from another computer: newer than what is here
    const d = own && store.draft ? await store.draft() : null, time = x => Date.parse(x) || 0;
    if (d && (!p || (!ls.get('dirty', 0) && time(d.savedAt) !== time(ls.get('draftAt', null)) && time(d.savedAt) > time(p.modifiedAt)))) { await clear(pid); p = null; from = d.work; ls.set('draftAt', d.savedAt); }
    T.main = ls.get('main', null);
    if (!p) {
      const def = App.Session.getDef(r.robotId), m = from.main;
      await App.Programs.addSubs(from.subs, null, r.robotId, def.name);
      const main = await App.Programs.put(App.Programs.create({ name: await App.Programs.uniqueName(m.name, r.robotId), robotId: r.robotId, robotName: def.name, src: m.src, pos: m.pos }));
      T.main = main.id; ls.set('main', main.id);
      p = App.Projects.create({ name: t.title, robotId: r.robotId, robotName: def.name, payload: r.payload, speedPct: r.speedPct, demo: false, cell: r.cell, tools: r.tools, tool: r.tool });
      Object.assign(p, { id: pid, control: r.control, program: { id: main.id, name: main.name, src: main.src, pos: main.pos } });
      if (r.lengths) p.lengths = r.lengths;
      await App.Projects.put(p);
    }
    // a program that can't be calculated is reviewed too: 0 points, the teacher decides
    if (review) T.res = await App.Check.evaluate(App, t, T.sub.work).catch(e => ({ points: 0, max: t.checks.reduce((a, c) => a + c.points, 0), checks: t.checks.map(c => ({ id: c.id, type: c.type, ok: false, points: 0, max: c.points, info: e.message })), end: 'error', time: 0, problems: [] }));
    if (!App.Session.open(p)) throw new Error('The task could not be opened.');
    initBar(); paint(); App.Shell.openWindow('left', 'task');
    App.on('changed', touch); // in a review this only keeps the browser from asking when the teacher leaves
    if (!review) App.on('programs', () => { T.res = null; paint(); touch(); });
    if (own) {
      if (ls.get('dirty', 0)) touch();
      document.addEventListener('visibilitychange', () => { if (document.hidden && ls.get('dirty', 0)) { clearTimeout(timer); save().then(bar); } });
    }
  }
  async function start() {
    try { await open(); } catch (e) {
      console.warn(e);
      const d = document.createElement('div'); d.className = 'tk-err';
      d.innerHTML = `<h1>This can't be opened</h1><p>${esc(e.message)}</p><a href="${esc(own ? store.home : store.teacherHome)}">Back</a>`;
      const a = $('.app'); if (a) a.hidden = true; document.body.append(d); d.querySelector('a').focus();
    }
  }
  App.Task = { can, start, check, work, handIn, get result() { return T.res; } };
})();
