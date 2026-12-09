// Menu bar with drop-down menus and sub-menus (File, View, Simulation, ...).
'use strict';
(function () {
  const { esc } = App;
  let bar = null, defs = [], openIdx = -1;

  const val = (v, d) => (typeof v === 'function' ? v() : v === undefined ? d : v);

  function build(el, menuDefs) {
    bar = el; defs = menuDefs;
    bar.innerHTML = defs.map((m, i) => `<div class="mtop" data-i="${i}"><button class="mlabel">${esc(m.label)}</button></div>`).join('');
    bar.querySelectorAll('.mtop').forEach(t => {
      const i = +t.dataset.i, btn = t.querySelector('.mlabel');
      btn.addEventListener('click', e => { e.stopPropagation(); openIdx === i ? closeAll() : openMenu(i); });
      btn.addEventListener('mouseenter', () => { if (openIdx >= 0 && openIdx !== i) openMenu(i); });
    });
    document.addEventListener('pointerdown', e => { if (openIdx >= 0 && !e.target.closest('.menubar .mtop')) closeAll(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && openIdx >= 0) { closeAll(); e.stopPropagation(); } }, true);
    window.addEventListener('blur', closeAll);
  }
  function closeAll() {
    if (!bar) return;
    bar.querySelectorAll('.mdrop').forEach(d => d.remove());
    bar.querySelectorAll('.mtop').forEach(t => t.classList.remove('open'));
    openIdx = -1;
  }
  function openMenu(i) {
    closeAll();
    const top = bar.querySelector(`.mtop[data-i="${i}"]`);
    top.classList.add('open');
    top.appendChild(dropdown(val(defs[i].items, [])));
    openIdx = i;
  }
  function dropdown(items) {
    const d = document.createElement('div');
    d.className = 'mdrop';
    items.forEach(it => {
      if (!it) return;
      if (it.sep) { d.appendChild(Object.assign(document.createElement('div'), { className: 'msep' })); return; }
      if (it.header) { d.appendChild(Object.assign(document.createElement('div'), { className: 'mhead', textContent: it.header })); return; }
      const en = val(it.enabled, true), chk = val(it.checked, null), sub = it.sub ? val(it.sub, []) : null;
      const row = document.createElement('div');
      row.className = 'mitem' + (en ? '' : ' dis') + (sub ? ' hassub' : '');
      row.title = !en && it.disabledHint ? val(it.disabledHint, '') : (it.hint || '');
      row.innerHTML = `<span class="mchk">${chk === true ? '✓' : chk === 'dot' ? '●' : ''}</span><span class="mtxt">${esc(val(it.label, ''))}</span><span class="mkey">${sub ? '▸' : esc(it.key || '')}</span>`;
      if (sub) {
        const sd = dropdown(sub); sd.classList.add('sub');
        row.appendChild(sd);
      } else if (en) {
        row.addEventListener('click', e => { e.stopPropagation(); closeAll(); try { it.act(); } catch (err) { console.error(err); App.toast(String(err.message || err), 'error'); } });
      }
      d.appendChild(row);
    });
    return d;
  }

  App.Menu = { build, closeAll };
})();
