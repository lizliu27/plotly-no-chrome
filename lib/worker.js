'use strict';
const { parentPort, workerData } = require('worker_threads');
const { render } = require('./render');

render(workerData.fig, workerData.opts)
  .then(result => parentPort.postMessage({ result }))
  .catch(e => parentPort.postMessage({ error: (e && e.message) || String(e), stack: e && e.stack }));
