// Notice for phones and tablets: the program is made for a computer. Shown once per tab, never in the desktop program.
'use strict';
(function () {
  const ua = navigator.userAgent, KEY = 'device.ok';
  if (/Electron/.test(ua)) return;
  // primary pointer is touch without hover (a touchscreen laptop with a mouse or touchpad does not match),
  // or a phone or tablet user agent; iPadOS calls itself Macintosh
  const handheld = matchMedia('(hover: none) and (pointer: coarse)').matches
    || /Android|iPhone|iPad|iPod|Mobi|Silk|Windows Phone/.test(ua)
    || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (!handheld) return;
  try { if (sessionStorage.getItem(KEY)) return; } catch (e) { /* storage blocked: show it */ }

  let lang = null;
  try { lang = localStorage.getItem('site.lang'); } catch (e) { /* use the browser language */ }
  lang = (lang || navigator.language || '').toLowerCase().startsWith('sl') ? 'sl' : 'en';
  const T = {
    en: ['ArmCtrl is made for a computer', 'You can open it on this device, but the panels are small and some controls need a mouse and keyboard. It works best on a computer with a large screen.', 'Continue anyway', 'Back'],
    sl: ['ArmCtrl je narejen za računalnik', 'Odprete ga lahko tudi na tej napravi, vendar so okna majhna, nekateri ukazi pa potrebujejo miško in tipkovnico. Najbolje deluje na računalniku z velikim zaslonom.', 'Vseeno nadaljuj', 'Nazaj']
  }[lang];

  const box = document.createElement('div');
  box.className = 'dev'; box.lang = lang;
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'devTitle'); box.setAttribute('aria-describedby', 'devText');
  box.innerHTML = `<div class="dev-box"><h1 id="devTitle">${T[0]}</h1><p id="devText">${T[1]}</p><div class="dev-btns"><button type="button" class="pri">${T[2]}</button><a href="index.html">${T[3]}</a></div></div>`;

  // the program keeps loading behind the notice, but cannot be reached
  const behind = [...document.body.children].filter(el => el.tagName !== 'SCRIPT' && !el.inert);
  behind.forEach(el => { el.inert = true; });
  document.body.appendChild(box);
  const go = box.querySelector('button'), back = box.querySelector('a');
  go.focus();

  // program shortcuts are off while it is open; Tab stays inside, Escape does nothing
  function keys(e) {
    e.stopImmediatePropagation();
    if (e.key === 'Escape') e.preventDefault();
    else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === go ? back : go).focus(); }
  }
  window.addEventListener('keydown', keys, true);
  go.addEventListener('click', () => {
    try { sessionStorage.setItem(KEY, '1'); } catch (e) { /* it shows again after a reload */ }
    window.removeEventListener('keydown', keys, true);
    behind.forEach(el => { el.inert = false; });
    box.remove();
  });
})();
