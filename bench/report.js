// Summarise bench/mocks.js results. usage: node bench/report.js <results.json> [pass-threshold-%]
const r = require(require('path').resolve(process.argv[2]));
const T = +(process.argv[3] || 1);
const verdict = x => x.status !== 'rendered' ? x.status.replace(/ \(.*/, '') : x.diffPct <= T ? 'pass' : 'fail';
const by = {};
for (const x of r) {
  const v = verdict(x);
  for (const t of x.types || ['?']) {
    by[t] = by[t] || {};
    by[t][v] = (by[t][v] || 0) + 1;
  }
}
const total = {};
for (const x of r) total[verdict(x)] = (total[verdict(x)] || 0) + 1;
console.log('threshold', T + '%', total);
const cols = ['pass', 'fail', 'error', 'out: WebGL/3D/tile map', 'out: MathJax', 'skip: no baseline'];
console.log(['trace'.padEnd(22), ...cols.map(c => c.replace('out: ', '').slice(0, 14).padStart(15))].join(''));
for (const [t, c] of Object.entries(by).sort((a, b) => a[0].localeCompare(b[0])))
  console.log([t.padEnd(22), ...cols.map(k => String(c[k] || '').padStart(15))].join(''));
console.log('\nworst rendered:');
for (const x of r.filter(x => x.status === 'rendered').sort((a, b) => b.diffPct - a.diffPct).slice(0, +(process.argv[4] || 40)))
  console.log(x.diffPct.toFixed(2).padStart(7) + '%', x.name, x.missingGlyphs ? 'missing:' + x.missingGlyphs : '');
console.log('\nerrors:');
for (const x of r.filter(x => x.status === 'error')) console.log(' ', x.name, '-', x.error);
