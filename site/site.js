// Presentation page: language, clips and the program listing that follows the clip.
'use strict';
(function () {
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s)), DEMOS = window.DEMOS || {};
  const SL = {
    title: 'ArmCtrl: simulator robotskih rok', skip: 'Na vsebino', navHow: 'Kako deluje', navSafe: 'Zaščita pred trki', navSpecs: 'Tehnični podatki',
    h1: 'Programirajte robota brez robota',
    lead: 'ArmCtrl v 3D simulira industrijske robotske roke s 6 osmi. Napišite program, ga zaženite in glejte, kako roka prijema, zlaga in vari.',
    open: 'Odpri v brskalniku', download: 'Prenesi za Windows',
    simulations: 'Simulacije', program: 'Program robota', dPick: 'Prelaganje kosov', dPallet: 'Zlaganje na paleto', dWeld: 'Varjenje', dShapes: 'Risanje oblik',
    fail: 'Posnetka ni bilo mogoče naložiti. Osvežite stran in poskusite znova.',
    howH: 'Od praznega prostora do delujoče celice',
    s1H: 'Izberite robota', s1P: 'Vključene so štiri roke, tu prikazane v enakem merilu. Uvozite lahko tudi svoj model s 6 osmi v datoteki URDF.',
    reach: 'Doseg', load: 'nosilnost',
    s2H: 'Pripravite delovno postajo', s2P: 'Okoli robota postavite mize, zaboje, ograje, tekoče trakove in kose. Delovna postaja se shrani skupaj s simulacijo.',
    s3H: 'Napišite program', s3P: 'Urejevalnik predlaga naslednjo vrstico in med tipkanjem označi napake. Odpre se v svojem oknu, zato ga lahko imate na drugem zaslonu.',
    s4H: 'Zaženite in izmerite', s4P: 'Med izvajanjem programa posnemite položaj, hitrost in navor vsake osi. Krivulje izvozite kot PDF, CSV, JSON ali sliko.',
    aModel: 'Okno za modeliranje z delovno postajo robota', aProg: 'Okno za programiranje s programom robota', aTrend: 'Glavno okno s posnetimi krivuljami osi',
    safeH: 'Ustavi se, preden se dotakne', safeP: 'ArmCtrl meri razdaljo med roko, orodjem in vsem okoli njiju. Ko je razdalja premajhna, roka zavre, rdeče območje pa pokaže, kje.',
    specH: 'Tehnični podatki',
    k1: 'Fizika gibanja', v1: 'Izračun 2000-krat na sekundo, z maso, vztrajnostjo in trenjem',
    k2: 'Regulacija osi', v2: '1000-krat na sekundo, PID ali industrijska kaskada, s samodejno nastavitvijo',
    k3: 'Gibi', v3: 'Sklepni, premočrtni, krožni in relativni',
    k4: 'Logika programa', v4: 'Klici programov, pogojni skoki, števci, časovniki in premiki točk',
    k5: 'Orodja', v5: 'Prijemalo in varilni gorilnik, vsako s svojo točko orodja (TCP)',
    k6: 'Koordinatni sistemi', v6: 'Baza, orodje in do devet uporabniških sistemov',
    k7: 'Uvoz modelov', v7: 'URDF s STL ali OBJ, za roke s 6 osmi',
    k8: 'Ravni uporabnikov', v8: 'Operater in inženir z geslom',
    k9: 'Vaši podatki', v9: 'Simulacije in programi se shranijo v vašem računalniku',
    k10: 'Potrebujete', v10: 'Računalnik s sodobnim brskalnikom ali 64-bitni Windows 10 oziroma 11. Program je v angleščini.',
    endH: 'Začnite s pripravljeno simulacijo', endP: 'Vse simulacije s te strani so vključene. Odprite eno, pritisnite Run in jo nato spremenite.',
    note: 'Windows lahko ob prvem zagonu pokaže opozorilo, ker program ni podpisan. Različice v brskalniku ni treba namestiti.',
    legal: 'Modeli robotov so približki po javnih podatkih. ArmCtrl ni povezan s podjetji FANUC, ABB, Universal Robots ali KUKA.', slides: 'Predstavitev', source: 'Izvorna koda',
    pause: 'Ustavi posnetek', play: 'Predvajaj posnetek', from: n => `kliče ga ${n}`,
    pick: 'Roka FANUC vzame tri kose z mize in jih spusti v zaboj.', pallet: 'Roka KUKA jemlje škatle s tekočega traku in jih zlaga na paleto.',
    weld: 'Roka ABB zvari raven šiv, nato pa čezenj še valovitega.', shapes: 'Roka UR5e v zrak riše zasukane kvadrate in krožno spiralo.',
    speed: x => `Posnetek je ${String(x).replace('.', ',')}-krat hitrejši.`,
  };
  const EN = {
    title: document.title, simulations: 'Simulations', program: 'Robot program', pause: 'Pause the clip', play: 'Play the clip', from: n => `called by ${n}`,
    pick: 'The FANUC arm takes three parts from the table and drops them into the bin.', pallet: 'The KUKA arm takes boxes from the conveyor and stacks them on the pallet.',
    weld: 'The ABB arm welds a straight seam, then a weaving seam on top of it.', shapes: 'The UR5e arm draws turned squares and a coil of circles in the air.',
    speed: x => `The clip runs at ${x} times normal speed.`,
  };
  const texts = $$('[data-t]').map(e => { EN[e.dataset.t] = e.textContent; return e; });
  $$('[data-tl]').forEach(e => { EN[e.dataset.tl] = e.alt; });
  let lang = 'en', demo = 'pick', shown = null;
  const T = k => (lang === 'sl' ? SL : EN)[k];
  const store = { get() { try { return localStorage.getItem('site.lang'); } catch (e) { return null; } }, set(v) { try { localStorage.setItem('site.lang', v); } catch (e) { /* private window */ } } };

  function setLang(l) {
    lang = l; document.documentElement.lang = l; document.title = T('title');
    texts.forEach(e => { e.textContent = T(e.dataset.t); });
    $$('[data-tl]').forEach(e => { e.alt = T(e.dataset.tl); });
    $$('[data-ta]').forEach(e => e.setAttribute('aria-label', T(e.dataset.ta)));
    $$('[data-lang]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === l)));
    $$('.pause').forEach(paintPause); caption(); shown = null; follow();
  }

  // ---------- clips ----------
  const film = $('#film'), still = matchMedia('(prefers-reduced-motion: reduce)');
  const held = new Set(); // clips that the visitor paused
  const videoOf = b => document.getElementById(b.dataset.for);
  function paintPause(b) {
    const p = videoOf(b).paused;
    b.innerHTML = p ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5L19 12L7 19.5Z"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
    b.setAttribute('aria-label', T(p ? 'play' : 'pause')); b.title = T(p ? 'play' : 'pause');
  }
  const play = v => { const p = v.play(); if (p) p.catch(() => { /* the browser waits for a click */ }); };
  const inView = new Set();
  const seen = new IntersectionObserver(list => list.forEach(x => {
    const v = x.target;
    if (x.isIntersecting) { inView.add(v); if (!still.matches && !held.has(v)) play(v); } else { inView.delete(v); v.pause(); }
  }), { threshold: 0.25 });
  $$('.pause').forEach(b => {
    const v = videoOf(b);
    if (still.matches) held.add(v);
    b.addEventListener('click', () => { if (v.paused) { held.delete(v); play(v); } else { held.add(v); v.pause(); } });
    ['play', 'pause'].forEach(n => v.addEventListener(n, () => paintPause(b)));
    v.addEventListener('error', () => { v.parentElement.querySelector('.fail').hidden = false; b.hidden = true; });
    v.addEventListener('loadeddata', () => { v.parentElement.querySelector('.fail').hidden = true; b.hidden = false; });
    seen.observe(v);
  });

  // ---------- program listing ----------
  const list = $('#cList');
  const MOVE = /^(MOVJ|MOVL|MOVC|IMOV)$/;
  function line(src) {
    const li = document.createElement('li'), box = document.createElement('span');
    const put = (t, c) => { const s = document.createElement('i'); s.style.fontStyle = 'normal'; s.className = c; s.textContent = t; box.append(s); };
    const m = src.match(/^(\s*)(\S+)(.*)$/);
    if (/^\s*'/.test(src)) put(src, 'c');
    else if (m) { box.append(m[1]); put(m[2], MOVE.test(m[2]) ? 'm' : 'k'); if (m[2] === 'CALL') put(m[3], 's'); else box.append(m[3]); }
    else box.append(' ');
    li.append(box);
    return li;
  }
  function follow() {
    const d = DEMOS[demo]; if (!d || !d.track || !d.track.length) return;
    const t = film.currentTime; let i = 0;
    while (i + 1 < d.track.length && d.track[i + 1][0] <= t) i++;
    const [, name, no] = d.track[i], main = Object.keys(d.programs)[0];
    if (shown !== name) {
      shown = name;
      list.replaceChildren(...d.programs[name].map(line));
      $('#cName').textContent = name; $('#cFrom').textContent = name === main ? '' : T('from')(main);
    }
    const old = list.querySelector('.on'), li = list.children[no];
    if (old === li) return;
    if (old) old.classList.remove('on');
    if (li) { li.classList.add('on'); list.scrollTop = Math.max(0, li.offsetTop - list.clientHeight / 2 + 14); }
  }
  function caption() {
    const d = DEMOS[demo] || {}; $('#cText').textContent = T(demo) + (d.speed && d.speed !== 1 ? ' ' + T('speed')(d.speed) : '');
  }
  function show(id) {
    demo = id; shown = null;
    $$('[data-demo]').forEach(b => { const on = b.dataset.demo === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; if (on) $('#stage').setAttribute('aria-labelledby', b.id); });
    film.poster = `site/media/${id}.webp`; film.src = `site/media/${id}.mp4`;
    if (inView.has(film) && !held.has(film)) play(film);
    caption(); follow();
  }
  $$('[data-demo]').forEach((b, i, all) => {
    b.addEventListener('click', () => { if (b.dataset.demo !== demo) show(b.dataset.demo); });
    b.addEventListener('keydown', e => {
      const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key]; if (n == null) return;
      e.preventDefault(); const x = all[(n + all.length) % all.length]; x.focus(); x.click();
    });
  });
  (function tick() { if (!film.paused) follow(); requestAnimationFrame(tick); })();
  film.addEventListener('seeked', follow);
  window.addEventListener('resize', () => { shown = null; follow(); });

  $$('[data-lang]').forEach(b => b.addEventListener('click', () => { setLang(b.dataset.lang); store.set(lang); }));
  const saved = store.get();
  setLang(saved === 'sl' || saved === 'en' ? saved : /^sl\b/i.test(navigator.language || '') ? 'sl' : 'en');
})();
