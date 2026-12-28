// The connection to the server, the same for the classroom (school.html) and the simulator (app.html).
// "Stay signed in" is off at the start: school computers are shared, so the session ends with the browser.
'use strict';
(function () {
  // admin.html has its own session, only in this tab. Signing in there does not open the classroom, and the other way round.
  const ADMIN = App.adminPage = document.documentElement.dataset.area === 'admin', KEY = ADMIN ? 'robodisce.admin' : 'robodisce.session';
  const STAY = 'robodisce.stay', LANG = 'robodisce.lang';
  const get = (s, k) => { try { return s.getItem(k); } catch (e) { return null; } }, set = (s, k, v) => { try { if (v == null) s.removeItem(k); else s.setItem(k, v); } catch (e) { /* storage is off */ } };
  const stay = () => !ADMIN && get(localStorage, STAY) === '1', here = () => (stay() ? localStorage : sessionStorage), there = () => (stay() ? sessionStorage : localStorage);
  const storage = { getItem: k => get(here(), k), setItem: (k, v) => { set(here(), k, v); set(there(), k, null); }, removeItem: k => { set(localStorage, k, null); set(sessionStorage, k, null); } };
  let db = null;
  App.schoolClient = () => {
    const c = App.SchoolConfig; if (!c || !c.url || !window.supabase) return null;
    if (!db) db = window.supabase.createClient(c.url, c.key, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true, storageKey: KEY, storage } });
    // signed out in another tab: this tab forgets the session too
    if (!db.robodisce) { db.robodisce = true; db.auth.onAuthStateChange(e => { if (e === 'SIGNED_OUT') { set(localStorage, KEY, null); set(sessionStorage, KEY, null); } }); }
    return db;
  };
  App.schoolStay = on => {
    if (on === undefined || ADMIN) return stay();
    const keys = s => Object.keys(s).filter(k => k.startsWith('robodisce.session')), from = here(), old = keys(from).map(k => [k, get(from, k)]);
    set(localStorage, STAY, on ? '1' : null); old.forEach(([k, v]) => storage.setItem(k, v)); return on;
  };
  App.schoolLang = v => { if (v) set(sessionStorage, LANG, v); return get(sessionStorage, LANG); };
  // Many people of one school sit behind one address: after "too many" everybody waits a different time and tries again.
  App.schoolWait = () => new Promise(r => setTimeout(r, 1000 + Math.random() * 7000));
  App.schoolCall = async make => { for (let i = 0; ; i++) { const r = await make(), s = r.status || (r.error && r.error.status); if (s !== 429 || i >= 5 || /request this after/.test((r.error && r.error.message) || '')) return r; await App.schoolWait(); } };
  // the automatic check of a handed-in program; the server calculates and keeps the points
  App.schoolCheck = async submission => {
    for (let i = 0; i < 6; i++) { if (i) await App.schoolWait(); const r = await App.schoolClient().functions.invoke('check', { body: { submission } }).catch(e => ({ error: e })); if (!r.error) return r.data; }
    return null;
  };
})();
