// Batch comparison against plotly.js's own test figures and baseline images (made with Kaleido + Chrome on Linux).
// usage: node bench/mocks.js <plotly.js checkout> <out dir> [name-filter-regex]
// Writes <out>/ours/<mock>.png, <out>/diff/<mock>.png and <out>/results.json.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch').default || require('pixelmatch');
const { toSVGDetailed, rasterize, UNSUPPORTED } = require('../lib');

const [repo, outDir, filter] = process.argv.slice(2);
const mockDir = path.join(repo, 'test/image/mocks');
const baseDir = path.join(repo, 'test/image/baselines');
const disallow = new Set(JSON.parse(fs.readFileSync(path.join(repo, 'test/image/compare_pixels_collections.json'), 'utf8')).disallow);
for (const d of ['ours', 'diff']) fs.mkdirSync(path.join(outDir, d), { recursive: true });

const GL_SUBPLOTS = /^(scene|map|mapbox)\d*$/;
function scope(name, fig) {
  const types = new Set((fig.data || []).map(t => (t && t.type) || 'scatter'));
  const gl = [...types].filter(t => UNSUPPORTED.has(t));
  if (gl.length) return 'out: WebGL/3D/tile map (' + gl.join(',') + ')';
  if (Object.keys(fig.layout || {}).some(k => GL_SUBPLOTS.test(k))) return 'out: WebGL/3D/tile map (layout)';
  if (/mathjax/i.test(name) || /\$[^$]+\$/.test(JSON.stringify(fig))) return 'out: MathJax';
  return null;
}

function compare(ours, basePath) {
  const A = PNG.sync.read(ours), B = PNG.sync.read(fs.readFileSync(basePath));
  if (A.width !== B.width || A.height !== B.height) return { sizeMismatch: `${A.width}x${A.height} vs ${B.width}x${B.height}` };
  const D = new PNG({ width: A.width, height: A.height });
  const n = pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 });
  return { diffPixels: n, diffPct: 100 * n / (A.width * A.height), diffPng: PNG.sync.write(D) };
}

(async () => {
  const names = fs.readdirSync(mockDir).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))
    .filter(n => !filter || new RegExp(filter).test(n)).sort();
  const results = [];
  let next = 0, done = 0;
  async function one(name) {
    const r = { name };
    let fig;
    try { fig = JSON.parse(fs.readFileSync(path.join(mockDir, name + '.json'), 'utf8')); } catch (e) { r.status = 'skip: bad json'; return r; }
    r.types = [...new Set((fig.data || []).map(t => (t && t.type) || 'scatter'))];
    const base = path.join(baseDir, name + '.png');
    if (disallow.has(name) || !fs.existsSync(base)) { r.status = 'skip: no baseline'; return r; }
    const out = scope(name, fig);
    if (out) { r.status = out; return r; }
    const t0 = Date.now();
    try {
      const s = await toSVGDetailed(fig, { timeout: 60000, fontDirs: (process.env.FONT_DIRS || '').split(':').filter(Boolean) });
      const png = await rasterize(s.svg, s.fontFiles, 1);
      fs.writeFileSync(path.join(outDir, 'ours', name + '.png'), png);
      r.ms = Date.now() - t0;
      r.missingGlyphs = s.missingGlyphs.join('');
      const c = compare(png, base);
      if (c.sizeMismatch) { r.status = 'error'; r.error = 'size ' + c.sizeMismatch; return r; }
      fs.writeFileSync(path.join(outDir, 'diff', name + '.png'), c.diffPng);
      r.diffPct = +c.diffPct.toFixed(3);
      r.status = 'rendered';
    } catch (e) {
      r.status = 'error';
      r.error = String(e.message).split('\n')[0].slice(0, 200);
    }
    return r;
  }
  const workers = Array.from({ length: Math.max(1, Math.min(8, os.cpus().length - 1)) }, async () => {
    while (next < names.length) {
      const name = names[next++];
      const r = await one(name);
      results.push(r);
      if (++done % 50 === 0) console.error(`${done}/${names.length}`);
    }
  });
  await Promise.all(workers);
  results.sort((a, b) => a.name.localeCompare(b.name));
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 1));
  const count = {};
  for (const r of results) count[r.status] = (count[r.status] || 0) + 1;
  console.log(count);
})().catch(e => { console.error(e); process.exit(1); });
