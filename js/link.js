// Link between the simulator window and a separate programming window (same browser, BroadcastChannel).
// The simulator serves its program host; the other window gets a proxy with the same interface.
'use strict';
(function () {
  const CHANNEL = App.scoped('armctrl-link'), TIMEOUT = 4000, LOST = 3000; // [ms]
  const SLOW = { check: 40000, solve: 10000, configs: 10000, run: 10000, load: 10000, setCell: 10000 }; // commands that calculate or read the library
  const CMDS = ['load', 'run', 'hold', 'stop', 'pose', 'goto', 'check', 'solve', 'xyz', 'scene', 'cell', 'setCell', 'configs', 'dock'];
  const OFFLINE = { online: false, robotId: null, robotName: '', programId: null, state: 'idle', active: false, line: -1, msg: '', simRunning: false, estop: false, replay: false,
    curId: null, ids: [], note: '', tool: 0, tools: [], frames: [], cell: null };
  const uid = () => { const r = new Uint32Array(2); crypto.getRandomValues(r); return r[0].toString(36) + r[1].toString(36); };

  // ---------- simulator side ----------
  let served = false;
  function serve(host) {
    if (served || !window.BroadcastChannel) return;
    served = true;
    const ch = new BroadcastChannel(CHANNEL), me = uid();
    let focus = Date.now(), last = 0;
    const push = () => {
      last = Date.now();
      let s; try { s = host.status(); } catch (e) { console.error('link', e); return; }
      ch.postMessage({ t: 'status', sim: me, focus, s });
    };
    window.addEventListener('focus', () => { focus = Date.now(); push(); });
    window.addEventListener('pagehide', () => ch.postMessage({ t: 'bye', sim: me }));
    window.addEventListener('pageshow', push);
    App.on('prog', () => { if (Date.now() - last > 50) push(); });
    setInterval(() => {
      const dt = Date.now() - last;
      if (dt >= 1000) { push(); return; }
      let s; try { s = host.status(); } catch (e) { return; }
      if (s && s.active) push();
    }, 100);
    ch.onmessage = async e => {
      const m = e.data;
      if (!m) return;
      // timers of a hidden window are slowed down, messages are not: answering pings keeps the link alive
      if (m.t === 'ping') { if (Date.now() - last > 200) push(); return; }
      if (m.t !== 'req' || m.to !== me) return;
      let r;
      if (!CMDS.includes(m.cmd)) r = { ok: false, error: 'Unknown command.' };
      else try { r = await host.call(m.cmd, m.args || {}); } catch (err) { r = { ok: false, error: String((err && err.message) || err) }; }
      ch.postMessage({ t: 'res', to: m.from, id: m.id, r: r || { ok: false, error: 'The simulator gave no answer.' } });
      push();
    };
    push();
  }

  // ---------- programming window side ----------
  function connect() {
    if (!window.BroadcastChannel) return { status: () => OFFLINE, call: async () => ({ ok: false, error: 'This browser can\'t connect two windows.' }) };
    const ch = new BroadcastChannel(CHANNEL), me = uid(), sims = new Map(), wait = new Map();
    let n = 0;
    // the simulator that had the focus last; one with an open simulation goes first
    const best = () => {
      const now = Date.now(); let b = null;
      sims.forEach((s, id) => {
        if (now - s.at > LOST) { sims.delete(id); return; }
        const on = !!s.status.online;
        if (!b || (on && !b.on) || (on === b.on && s.focus > b.focus)) b = { id, on, focus: s.focus, status: s.status };
      });
      return b;
    };
    ch.onmessage = e => {
      const m = e.data;
      if (!m) return;
      if (m.t === 'status' && m.s) sims.set(m.sim, { at: Date.now(), focus: m.focus, status: m.s });
      else if (m.t === 'bye') sims.delete(m.sim);
      else if (m.t === 'res' && m.to === me && wait.has(m.id)) { const f = wait.get(m.id); wait.delete(m.id); f(m.r); }
    };
    const ping = () => ch.postMessage({ t: 'ping' });
    ping(); setInterval(ping, 1000);
    return {
      status: () => { const b = best(); return b ? b.status : OFFLINE; },
      call(cmd, args = {}) {
        const b = best();
        if (!b || !b.on) return Promise.resolve({ ok: false, error: 'Simulator not connected. Open a simulation in ArmCtrl.' });
        return new Promise(res => {
          const id = ++n, timer = setTimeout(() => { wait.delete(id); res({ ok: false, error: 'The simulator does not answer.' }); }, Object.prototype.hasOwnProperty.call(SLOW, cmd) ? SLOW[cmd] : TIMEOUT);
          wait.set(id, r => { clearTimeout(timer); res(r); });
          try { ch.postMessage({ t: 'req', id, from: me, to: b.id, cmd, args }); } catch (e) { clearTimeout(timer); wait.delete(id); res({ ok: false, error: 'The command could not be sent.' }); }
        });
      },
    };
  }

  App.Link = { serve, connect };
})();
