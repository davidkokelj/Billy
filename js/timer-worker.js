// Clock for the simulation while the browser pauses the drawing of a hidden window.
'use strict';
setInterval(() => postMessage(0), 40);
