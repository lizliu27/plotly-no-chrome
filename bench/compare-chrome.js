// Compare against Chrome on this machine (reference only). Needs bench/ref.sh outputs in out/.
// usage: node bench/compare-chrome.js line bar ...
//  layout: our SVG vs Chrome's SVG, both drawn by the same rasterizer and fonts -> only positions differ
//  e2e:    our PNG vs a Chrome screenshot
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const pixelmatch = require('pixelmatch').default || require('pixelmatch');
const { JSDOM } = require('jsdom');
const { toSVGDetailed, rasterize } = require('../lib');
const { bindFonts } = require('../lib/render');
const fonts = require('../lib/fonts');

const root = path.join(__dirname, '..');
function diff(a, b, out) {
  const A = PNG.sync.read(a), B = PNG.sync.read(b);
  if (A.width !== B.width || A.height !== B.height) return 'size mismatch';
  const D = new PNG({ width: A.width, height: A.height });
  const n = pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 });
  fs.writeFileSync(out, PNG.sync.write(D));
  return `${n} px (${(100 * n / (A.width * A.height)).toFixed(2)}%)`;
}
function sideBySide(a, b, out) {
  const A = PNG.sync.read(a), B = PNG.sync.read(b), S = new PNG({ width: A.width + B.width, height: Math.max(A.height, B.height) });
  S.data.fill(255);
  PNG.bitblt(A, S, 0, 0, A.width, A.height, 0, 0);
  PNG.bitblt(B, S, 0, 0, B.width, B.height, A.width, 0);
  fs.writeFileSync(out, PNG.sync.write(S));
}
(async () => {
  fonts.init();
  for (const name of process.argv.slice(2)) {
    const o = path.join(root, 'out', name);
    const r = await toSVGDetailed(JSON.parse(fs.readFileSync(path.join(root, 'figs', name + '.json'), 'utf8')));
    fs.writeFileSync(`${o}.node.svg`, r.svg);
    fs.writeFileSync(`${o}.node.png`, await rasterize(r.svg, r.fontFiles));
    const c = bindFonts(fs.readFileSync(`${o}.chrome.svg`, 'utf8'), JSDOM);
    fs.writeFileSync(`${o}.chrome-svg.resvg.png`, await rasterize(c.svg, c.fontFiles));
    sideBySide(fs.readFileSync(`${o}.node.png`), fs.readFileSync(`${o}.chrome.png`), `${o}.side-by-side.png`);
    console.log(name, '| layout:', diff(fs.readFileSync(`${o}.node.png`), fs.readFileSync(`${o}.chrome-svg.resvg.png`), `${o}.diff-layout.png`),
      '| e2e vs Chrome screenshot:', diff(fs.readFileSync(`${o}.node.png`), fs.readFileSync(`${o}.chrome.png`), `${o}.diff-e2e.png`),
      r.missingGlyphs.length ? '| missing glyphs: ' + r.missingGlyphs.join('') : '');
  }
})().catch(e => { console.error(e); process.exit(1); });
