#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { toSVGDetailed, rasterize } = require('../lib');

const HELP = `Usage: plotly-no-chrome <figure.json | -> [options]

Export a plotly figure (JSON with "data" and "layout") to SVG or PNG without a browser.

Options:
  -o, --output <file>    Output file; .svg or .png decides the format (default: stdout as SVG)
  -f, --format <fmt>     svg or png (overrides the extension)
  -w, --width <px>       Width  (default: layout.width or 700)
  -h, --height <px>      Height (default: layout.height or 500)
  -s, --scale <n>        PNG pixel scale, e.g. 2 for retina (default: 1)
      --font-dir <dir>   Extra folder to search for fonts (repeatable)
      --plotlyjs <file>  Use this plotly.js bundle instead of the built-in one
      --topojson <url>   Base URL for geo topojson files (default: the copy bundled
                         with this package; nothing is downloaded)
      --timeout <ms>     Give up after this long (default: 60000)
      --help             Show this help

Exit codes: 0 ok, 1 render error, 2 bad usage, 3 unsupported figure (WebGL/3D/tile maps).`;

function parse(argv) {
  const o = { fontDirs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => { if (i + 1 >= argv.length) usage(`missing value for ${a}`); return argv[++i]; };
    switch (a) {
      case '-o': case '--output': o.output = next(); break;
      case '-f': case '--format': o.format = next(); break;
      case '-w': case '--width': o.width = +next(); break;
      case '-h': case '--height': o.height = +next(); break;
      case '-s': case '--scale': o.scale = +next(); break;
      case '--font-dir': o.fontDirs.push(path.resolve(next())); break;
      case '--plotlyjs': o.plotlyjs = path.resolve(next()); break;
      case '--topojson': o.topojsonURL = next(); break;
      case '--timeout': o.timeout = +next(); break;
      case '--help': console.log(HELP); process.exit(0); break;
      default:
        if (a.startsWith('-') && a !== '-') usage(`unknown option ${a}`);
        if (o.input) usage('only one input file');
        o.input = a;
    }
  }
  if (!o.input) usage('no input file');
  o.format = (o.format || (o.output && path.extname(o.output).slice(1)) || 'svg').toLowerCase();
  if (!['svg', 'png'].includes(o.format)) usage(`unknown format ${o.format}`);
  for (const k of ['width', 'height', 'scale', 'timeout']) if (o[k] !== undefined && !(o[k] > 0)) usage(`--${k} must be a positive number`);
  return o;
}
function usage(msg) {
  console.error(`plotly-no-chrome: ${msg}\n\n${HELP}`);
  process.exit(2);
}

(async () => {
  const o = parse(process.argv.slice(2));
  const text = o.input === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(o.input, 'utf8');
  let fig;
  try { fig = JSON.parse(text); } catch (e) { usage(`input is not valid JSON: ${e.message}`); }
  const r = await toSVGDetailed(fig, o);
  if (r.missingGlyphs.length) {
    console.error(`plotly-no-chrome: warning: no installed font has ${r.missingGlyphs.join(' ')}; ` +
      'install one (e.g. fonts-noto-cjk) or pass --font-dir');
  }
  if (o.format === 'png' && r.colorEmoji.length) {
    console.error(`plotly-no-chrome: warning: colour emoji are left blank in PNG output: ${r.colorEmoji.join(' ')}`);
  }
  const out = o.format === 'png' ? await rasterize(r.svg, r.fontFiles, o.scale || 1) : r.svg;
  if (o.output) fs.writeFileSync(o.output, out);
  else process.stdout.write(out);
})().catch(e => {
  console.error(`plotly-no-chrome: ${e.message}`);
  process.exit(e.name === 'UnsupportedFigureError' ? 3 : 1);
});
