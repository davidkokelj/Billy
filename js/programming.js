// Separate programming window (programming.html): title bar, user button, editor connected to the simulator window.
'use strict';
(function () {
  const { $ } = App, NAME = 'ArmCtrl Programming';
  const user = $('#pgUser');
  const paintUser = () => {
    const eng = App.Auth.can('program');
    user.textContent = eng ? 'Engineer – log out' : 'Operator – log in';
    user.title = eng ? 'Log out to the operator level' : 'Log in as engineer to edit programs';
  };
  user.addEventListener('click', () => { if (App.Auth.isEng()) App.Auth.logout(); else App.Auth.requireEng(); });
  user.hidden = !!App.taskId; // a task has no user levels
  App.on('user', paintUser);
  paintUser();

  App.on('editor', s => { document.title = s && s.name ? `${s.dirty ? '• ' : ''}${s.name} – ${NAME}` : NAME; });
  window.addEventListener('beforeunload', e => {
    if (!App.Editor.unsaved()) return;
    App.Editor.flush();
    e.preventDefault(); e.returnValue = '';
  });

  const link = App.Link.connect();
  App.Editor.build($('#pgMain'), { host: link, standalone: true });
  // the program of a new simulation is stored a moment after opening
  async function open(id) {
    for (let i = 0; i < 20 && !(await App.Programs.get(id).catch(() => null)); i++) await new Promise(r => setTimeout(r, 100));
    App.Editor.open(id);
  }
  const id = new URLSearchParams(location.search).get('id');
  if (id) open(id);
  // the simulator asks for a program while this window is open already
  if (window.BroadcastChannel) new BroadcastChannel(App.scoped('armctrl-programming')).onmessage = e => { if (e.data && e.data.t === 'open' && typeof e.data.id === 'string') { App.Editor.open(e.data.id); window.focus(); } };

  // moves the editor into the main window
  const dock = $('#pgDock');
  dock.innerHTML = App.icon('dock') + '<span>Show in main window</span>';
  dock.addEventListener('click', async () => {
    await App.Editor.flush();
    if (App.Editor.unsaved()) { App.toast('A program could not be saved yet. Solve this first, then try again.', 'warn', 6000); return; }
    const r = await link.call('dock', { id: App.Editor.current() });
    if (!r.ok) { App.toast(r.error, 'warn', 6000); return; }
    try { if (window.opener) window.opener.focus(); } catch (e) { /* the main window was closed */ }
    window.close();
    setTimeout(() => App.toast('The editor is now in the main window. You can close this window.', 'ok', 8000), 600); // a window opened by hand can't close itself
  });
  App.Editor.focus();
})();
