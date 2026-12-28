// Persistence: imported robots in IndexedDB, settings and configurations in localStorage.
'use strict';
(function () {
  const DB = 'armctrl', STORE = 'robots';
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('IndexedDB is not available')); return; }
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
      const req = fn(s);
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('transaction aborted'));
    });
  };
  const ls = {
    get(k, def = null) { try { const v = localStorage.getItem(App.scoped('armctrl') + '.' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem(App.scoped('armctrl') + '.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(App.scoped('armctrl') + '.' + k); } catch (e) { /* ignore */ } },
  };
  App.Store = {
    listRobots: () => tx('readonly', s => s.getAll()).catch(() => []),
    putRobot: def => tx('readwrite', s => s.put(def)),
    deleteRobot: id => tx('readwrite', s => s.delete(id)),
    ls,
  };
})();
