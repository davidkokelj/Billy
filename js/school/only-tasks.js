// Only on the website of RoboDisce (added by tools/build-web.mjs): the simulator opens for a task of the classroom, otherwise the classroom opens.
'use strict';
(function () {
  const q = new URLSearchParams(location.search), id = q.get('task') || q.get('preview') || '', UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (!/^[0-9a-f]{8}$/.test(q.get('u') || '') || !(UUID.test(id) || (q.has('preview') && /^[a-z0-9-]{1,60}$/.test(id)))) { document.documentElement.hidden = true; location.replace('./'); }
})();
