// Separate programming window (programming.html): title bar, user button, editor connected to the simulator window.
'use strict';
(function () {
  const { $ } = App, NAME = 'ArmCtrl Programming';
  const user = $('#pgUser');
  const paintUser = () => {
    const eng = App.Auth.isEng();
    user.textContent = eng ? 'Engineer – log out' : 'Operator – log in';
    user.title = eng ? 'Log out to the operator level' : 'Log in as engineer to edit programs';
  };
  user.addEventListener('click', () => { if (App.Auth.isEng()) App.Auth.logout(); else App.Auth.requireEng(); });
  App.on('user', paintUser);
  paintUser();

  App.on('editor', s => { document.title = s && s.name ? `${s.dirty ? '• ' : ''}${s.name} – ${NAME}` : NAME; });
  window.addEventListener('beforeunload', e => {
    if (!App.Editor.unsaved()) return;
    App.Editor.flush();
    e.preventDefault(); e.returnValue = '';
  });

  App.Editor.build($('#pgMain'), { host: App.Link.connect(), standalone: true });
  const id = new URLSearchParams(location.search).get('id');
  if (id) App.Editor.open(id);
  App.Editor.focus();
})();
