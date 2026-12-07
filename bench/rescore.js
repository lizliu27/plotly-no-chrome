// Second metric, less sensitive to anti-aliasing: both images are box-blurred (3x3) before pixelmatch.
// usage: node bench/rescore.js <run dir> <baselines dir>  -> adds blurPct to results.json
const fs = require('fs'); const path = require('path'); const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch').default || require('pixelmatch');
const [run, base] = process.argv.slice(2);
const blur = img => {
  const { width: w, height: h, data } = img, out = Buffer.alloc(data.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      s += data[(Y * w + X) * 4 + k]; n++;
    }
    out[(y * w + x) * 4 + k] = s / n;
  }
  return out;
};
const results = JSON.parse(fs.readFileSync(path.join(run, 'results.json'), 'utf8'));
for (const r of results) {
  if (r.status !== 'rendered') continue;
  const A = PNG.sync.read(fs.readFileSync(path.join(run, 'ours', r.name + '.png')));
  const B = PNG.sync.read(fs.readFileSync(path.join(base, r.name + '.png')));
  const n = pixelmatch(blur(A), blur(B), null, A.width, A.height, { threshold: 0.2 });
  r.blurPct = +(100 * n / (A.width * A.height)).toFixed(3);
}
fs.writeFileSync(path.join(run, 'results.json'), JSON.stringify(results, null, 1));
