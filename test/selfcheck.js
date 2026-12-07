// The one test command: npm test
// Expected numbers were read from Chrome's own SVG export of the same figures (same plotly.js, same Open Sans).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');
const { toSVG, toSVGDetailed, toPNG, rasterize, UnsupportedFigureError } = require('..');
const fonts = require('../lib/fonts');

const fx = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name + '.json'), 'utf8'));
const attrs = (svg, cls, attr) => [...svg.matchAll(new RegExp(`<[^>]*class="${cls}"[^>]*>`, 'g'))]
  .map(m => +(m[0].match(new RegExp(` ${attr}="([-\\d.]+)"`)) || [])[1]);
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: got ${a}, Chrome ${b}`);

const checks = {
  async 'line chart: legend sized like Linux Chrome'() {
    const { svg } = await toSVGDetailed(fx('line'));
    assert.deepStrictEqual(attrs(svg, 'bg', 'width').filter(Boolean), [141]);
    attrs(svg, 'legendtoggle', 'width').forEach(w => near(w, 135.2890625, 0, 'legend item width'));
  },
  async 'mixed bold text, rotated ticks, annotation: same layout as Linux Chrome'() {
    const { svg } = await toSVGDetailed(fx('hard'));
    assert.ok(attrs(svg, 'bg', 'width').includes(461), 'horizontal legend width 461');
    [230.69921875, 118.625, 103.8515625].forEach((c, i) => near(attrs(svg, 'legendtoggle', 'width')[i], c, 0, `legend item ${i}`));
  },
  async 'multi-line outside pie labels push margins like Linux Chrome'() {
    const { svg } = await toSVGDetailed(fx('pie_automargin-margin0'));
    assert.match(svg, /class="surface"[^>]* d="M190,168\.5l0,-141/, 'pie radius 141 at (190,168.5)');
  },
  async 'heatmap cells are crisp, colorbar gradient is drawn'() {
    const png = PNG.sync.read(await toPNG(fx('heatmap')));
    const px = (x, y) => [...png.data.slice((y * png.width + x) * 4, (y * png.width + x) * 4 + 3)];
    assert.deepStrictEqual(px(168, 366), px(343, 260), 'two cells with the same z have the same colour');
    assert.notDeepStrictEqual(px(640, 130), [0, 0, 0], 'colorbar is not black');
  },
  async 'contours on log axes are drawn (works around a resvg nested-clip bug)'() {
    const png = PNG.sync.read(await toPNG(fx('contour_log')));
    const at = (x, y) => [...png.data.slice((y * png.width + x) * 4, (y * png.width + x) * 4 + 3)];
    for (const [x, y] of [[300, 60], [300, 250]]) assert.notDeepStrictEqual(at(x, y), [255, 255, 255], `log-axis subplot at ${x},${y} is blank`);
  },
  'synthetic small caps measure like Linux Chrome (16px Open Sans)'() {
    fonts.init({});
    const w = (t, variant) => fonts.measure(t, { family: 'Open Sans', size: 16, variant });
    assert.strictEqual(w('ifficult', 'small-caps'), 44.234375);
    assert.strictEqual(w('DIFFICULT', 'all-small-caps'), 52.25);
    assert.strictEqual(w('0123', 'all-small-caps'), 25.171875, 'all-small-caps shrinks digits too');
    assert.strictEqual(w('D', 'unicase'), 8.03125, 'unicase shrinks capitals');
  },
  async 'word caps capitalize like Chrome: after any non-letter, not at a wrapped line'() {
    const svg = await toSVG({ data: [{ y: [1, 2] }], layout: { title: { text: 'plotly.js (lower is<br>better)', font: { textcase: 'word caps' } } } });
    assert.match(svg, />Plotly\.Js \(Lower Is<\/tspan>/, 'first line');
    assert.match(svg, />better\)<\/tspan>/, 'second line continues the word run');
  },
  async 'a colour emoji leaves a gap, not a missing line of text'() {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40"><rect width="200" height="40" fill="white"/>' +
      '<text x="5" y="30" style="font-family: \'Open Sans\'; font-size: 20px" xml:space="preserve"><tspan>ab</tspan>' +
      '<tspan data-pnc-em="1.2451" style="font-family: \'Noto Color Emoji\'">🇧🇷</tspan><tspan>|</tspan></text></svg>';
    const png = PNG.sync.read(await rasterize(svg, []));
    const ink = [];
    for (let x = 0; x < png.width; x++) for (let y = 0; y < png.height; y++) if (png.data[(y * png.width + x) * 4] < 128) { ink.push(x); break; }
    assert.ok(ink.length > 3, 'text is drawn');
    assert.ok(Math.max(...ink) > 5 + 20 + 24, 'the bar after the emoji sits past a 1.245em gap');
  },
  async 'geo maps draw from the bundled topojson (no network)'() {
    const t = Date.now();
    const svg = await toSVG(fx('geo_first'));
    assert.match(svg, /class="layer coastlines"><path[^>]* d="M[\d.]+,[\d.]+L/, 'coastlines are drawn');
    assert.ok(Date.now() - t < 20000);
  },
  async 'Chinese text: drawn with a font that has it, or a clear warning'() {
    const r = await toSVGDetailed(fx('cjk'));
    if (r.missingGlyphs.length) console.log('    (no CJK font installed here; warning path checked)');
    else assert.ok(r.fontFiles.length >= 2, 'a fallback font was used for the CJK characters');
  },
  async 'WebGL / 3D figures fail fast with a clear error'() {
    const t = Date.now();
    await assert.rejects(toSVGDetailed(fx('scatter3d')), UnsupportedFigureError);
    assert.ok(Date.now() - t < 1000);
  },
  async 'PNG at scale 2 doubles the size'() {
    const png = PNG.sync.read(await toPNG(fx('line'), { scale: 2 }));
    assert.deepStrictEqual([png.width, png.height], [1400, 1000]);
  },
};

(async () => {
  let failed = 0;
  for (const [name, fn] of Object.entries(checks)) {
    try { await fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
  }
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
