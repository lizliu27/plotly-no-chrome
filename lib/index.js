'use strict';
// Public API: toSVG(figure, options) and toPNG(figure, options). No browser involved.
const path = require('path');
const { Worker } = require('worker_threads');

// Traces drawn with WebGL (or map tiles) in plotly.js. There is no WebGL here, so they are refused
// up front instead of producing a blank chart or hanging.
const UNSUPPORTED = new Set(['scattergl', 'scatterpolargl', 'splom', 'parcoords', 'scatter3d', 'surface', 'mesh3d',
  'cone', 'streamtube', 'volume', 'isosurface', 'heatmapgl', 'pointcloud', 'contourgl',
  'scattermap', 'choroplethmap', 'densitymap', 'scattermapbox', 'choroplethmapbox', 'densitymapbox']);

class UnsupportedFigureError extends Error {
  constructor(types) {
    super(`unsupported trace type${types.length > 1 ? 's' : ''}: ${types.join(', ')} ` +
      '(WebGL, 3D and tile-map traces need a browser; use Kaleido for these)');
    this.name = 'UnsupportedFigureError';
    this.traceTypes = types;
  }
}

function normalize(fig) {
  if (typeof fig === 'string') fig = JSON.parse(fig);
  if (Array.isArray(fig)) fig = { data: fig };
  if (!fig || typeof fig !== 'object') throw new TypeError('figure must be an object with data and layout');
  return fig;
}

function check(fig) {
  const types = new Set();
  for (const t of fig.data || []) {
    const type = (t && t.type) || 'scatter';
    if (UNSUPPORTED.has(type)) types.add(type);
  }
  if (types.size) throw new UnsupportedFigureError([...types]);
}

function size(fig, opts) {
  const l = fig.layout || {};
  const auto = l.autosize === true;
  return { width: opts.width || (!auto && l.width) || 700, height: opts.height || (!auto && l.height) || 500 };
}

// Renders in a worker thread so a runaway figure can be stopped (timeout) and leaves no global state behind.
async function toSVGDetailed(figure, opts = {}) {
  const fig = normalize(figure);
  check(fig);
  const { width, height } = size(fig, opts);
  const timeout = opts.timeout ?? 60000;
  return new Promise((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'worker.js'), {
      workerData: { fig, opts: { width, height, fontDirs: opts.fontDirs, plotlyjs: opts.plotlyjs, topojsonURL: opts.topojsonURL } },
    });
    const timer = setTimeout(() => { worker.terminate(); reject(new Error(`render timed out after ${timeout} ms`)); }, timeout);
    worker.once('message', m => {
      clearTimeout(timer);
      worker.terminate();
      if (m.error) reject(Object.assign(new Error(m.error), { stack: m.stack }));
      else resolve({ ...m.result, width, height });
    });
    worker.once('error', e => { clearTimeout(timer); reject(e); });
  });
}

async function toSVG(figure, opts = {}) {
  return (await toSVGDetailed(figure, opts)).svg;
}

// Native resvg when it installed for this platform (fast); otherwise the WebAssembly build (works everywhere).
let engine = null;
async function resvg() {
  if (engine) return engine;
  try {
    if (process.env.PLOTLY_NO_CHROME_WASM) throw new Error('wasm requested'); // lets tests cover the fallback
    const { Resvg } = require('@resvg/resvg-js');
    engine = (svg, files, o) => new Resvg(svg, { ...o, font: { ...o.font, fontFiles: files, loadSystemFonts: false } }).render().asPng();
  } catch {
    const fs = require('fs');
    const wasm = require('@resvg/resvg-wasm');
    await wasm.initWasm(fs.readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
    engine = (svg, files, o) => Buffer.from(new wasm.Resvg(svg, { ...o, font: { ...o.font, fontBuffers: files.map(f => fs.readFileSync(f)) } }).render().asPng()); // Uint8Array -> Buffer
  }
  return engine;
}

async function rasterize(svg, fontFiles, scale = 1) {
  const fonts = require('./fonts');
  // resvg quirks: no quotes inside url(), and image-rendering only as the SVG 1.1 keyword
  svg = svg.replace(/url\((['"])#([^'"]+)\1\)/g, 'url(#$2)').replace(/image-rendering:\s*pixelated/g, 'image-rendering: optimizeSpeed')
    // colour bitmap emoji (see bindFonts): a blank of the same width, or resvg may drop the whole line
    .replace(/<tspan data-pnc-em="([\d.]+)"[^>]*>[^<]*<\/tspan>/g, (m, em) =>
      `<tspan style="font-family: 'Open Sans'; font-weight: 400; font-style: normal; letter-spacing: ${+(em - 0.2598).toFixed(4)}em"> </tspan>`)
    .replace(/text-decoration-line:/g, 'text-decoration:') // resvg knows the SVG 1.1 property name
    // CSS transform in style="" (plotly uses it to flip images) becomes the SVG attribute, which resvg reads
    .replace(/<(\w+)([^>]*?) style="([^"]*?)(?<![-\w])transform:\s*([^;"]+);?\s*([^"]*)"/g, (m, tag, pre, a, t, b) =>
      `<${tag}${pre.replace(/\stransform="[^"]*"/, '')} transform="${t.replace(/px/g, '').replace(/\)\s*(?=\w)/g, ') ')}" style="${a}${b}"`);
  const files = [...new Set([...fontFiles, path.join(fonts.BUNDLED_DIR, 'OpenSans-Regular.ttf')])]; // only the faces text was measured with
  const draw = async s => (await resvg())(s, files, { fitTo: { mode: 'zoom', value: scale }, font: { defaultFontFamily: 'Open Sans' } });
  const pad = negativePad(svg);
  if (!pad) return draw(svg);
  // resvg drops content in nested clip groups that reaches far left/up of the canvas
  // (bench/resvg-nested-clip-repro.svg): draw on a canvas grown up and left, then cut that margin off.
  const { PNG } = require('pngjs');
  const [, W, H] = pad.size;
  const grown = svg.replace(/<svg\b[^>]*>/, tag => tag
    .replace(/\swidth="[^"]*"/, ` width="${W + pad.n}"`).replace(/\sheight="[^"]*"/, ` height="${H + pad.n}"`)
    .replace(/\sviewBox="[^"]*"/, '').replace(/^<svg/, `<svg viewBox="${-pad.n} ${-pad.n} ${W + pad.n} ${H + pad.n}"`));
  const big = PNG.sync.read(await draw(grown));
  const off = Math.round(pad.n * scale), w = big.width - off, h = big.height - off;
  const out = new PNG({ width: w, height: h });
  PNG.bitblt(big, out, off, off, w, h, 0, 0);
  return PNG.sync.write(out);
}

function negativePad(svg) {
  const size = svg.match(/<svg\b[^>]*?\swidth="([\d.]+)"[^>]*?\sheight="([\d.]+)"/);
  if (!size) return null;
  const W = +size[1], H = +size[2];
  let min = 0;
  for (const [, d] of svg.matchAll(/\sd="([^"]*)"/g)) for (const v of d.match(/-\d+(\.\d+)?/g) || []) if (+v < min) min = +v;
  if (-min < Math.min(W, H) / 2) return null;
  return { n: Math.min(Math.ceil(-min) + 1, 4000), size: [null, W, H] };
}

async function toPNG(figure, opts = {}) {
  const r = await toSVGDetailed(figure, opts);
  return rasterize(r.svg, r.fontFiles, opts.scale || 1);
}

module.exports = { toSVG, toPNG, toSVGDetailed, rasterize, UnsupportedFigureError, UNSUPPORTED };
