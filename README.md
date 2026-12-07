# plotly-no-chrome

Export plotly figures to SVG and PNG with no Chrome, no Chromium and no browser at all.

![Left: plotly-no-chrome. Right: the same figure exported by Chrome.](docs/side-by-side.png)

*Left: this package. Right: Chromium 156 on Linux. Same plotly.js, same font.*

On plotly.js's own image test suite, 946 of 1006 2D test figures match Chrome's baseline images to within 1% of pixels
(Linux, no browser installed, no network). WebGL, 3D and tile-map figures are refused with a clear error. Details below.

## Why

plotly's static export (Kaleido) drives a headless Chrome. That means downloading a whole browser, extra system libraries in
Docker images, and a browser process in CI. This package runs plotly.js itself under Node.js with a fake DOM, answers the
layout questions a browser would (how wide is this text?) from real font files, and turns the SVG into PNG with
[resvg](https://github.com/linebender/resvg). The layout is plotly.js's own; afterwards the text in the SVG is pinned to
the exact font files it was measured with, and a few effects resvg lacks (text shadows, synthetic bold and small caps)
are emulated.

## Use

Not on the npm registry yet; install the release from GitHub (no git needed):

```bash
npm install https://github.com/lizliu27/plotly-no-chrome/archive/refs/tags/v0.1.0.tar.gz
echo '{"data": [{"y": [1, 3, 2]}], "layout": {"title": {"text": "Hello"}}}' > figure.json
npx plotly-no-chrome figure.json -o chart.png --scale 2
npx plotly-no-chrome figure.json -o chart.svg
cat figure.json | npx plotly-no-chrome - > chart.svg
```

```js
// chart.mjs (ES module; from CommonJS use require() inside an async function)
import { writeFileSync } from 'node:fs';
import { toPNG, toSVG } from 'plotly-no-chrome';
writeFileSync('chart.png', await toPNG({ data: [{ y: [1, 3, 2] }], layout: { title: { text: 'Hello' } } }, { scale: 2 }));
```

A figure takes about 0.6-1 s (a fresh plotly.js page per figure, in a worker thread).

Options (CLI flag / API key): `--width`/`width`, `--height`/`height` (default: `layout.width`/`height`, else 700x500),
`--scale`/`scale` (PNG only), `--font-dir`/`fontDirs` (extra font folders), `--plotlyjs`/`plotlyjs` (use your own
plotly.js bundle, e.g. the one your plotly.py ships), `--topojson`/`topojsonURL` (where geo maps load their map files;
default: plotly.js's own files, bundled, so nothing is downloaded), `--timeout`/`timeout`.

CLI exit codes: 0 ok, 1 render error, 2 bad usage, 3 unsupported figure.

From Python (not on PyPI yet), see [python/](python/):

```bash
pip install https://github.com/lizliu27/plotly-no-chrome/releases/download/v0.1.0/plotly_no_chrome-0.1.0-py3-none-any.whl
pip install nodejs-wheel-binaries   # only if there is no Node.js 20+ on PATH
```

then `plotly_no_chrome.write_image(fig, "chart.png")`. It starts Node for every image, so expect a few seconds each.

Requires Node.js 20.19+, 22.13+ or 24+. Tested on Linux (Debian, Alpine) and macOS; Windows is untested.

## What works

Everything plotly.js draws as SVG: scatter, bar, histogram, box, violin, pie, sunburst, treemap, icicle, funnel,
waterfall, heatmap, contour, histogram2d, image, carpet, sankey, parcats, indicator, table, polar, ternary, smith,
geo (scattergeo, choropleth), candlestick/OHLC, annotations, shapes, layout images, legends, colorbars, subplots,
templates (plotly.py figures included).

## What does not

- **WebGL, 3D and tile maps** (`scattergl`, `splom`, `parcoords`, `scatter3d`, `surface`, `mesh3d`, `cone`,
  `streamtube`, `volume`, `isosurface`, `scattermap`/`choroplethmap`/`densitymap` and the mapbox variants): refused
  immediately with `UnsupportedFigureError` (exit code 3). Use Kaleido for these.
- **MathJax** (`$...$` in text): drawn as plain text.
- **Colour emoji**: left blank in PNG output, with a warning; the text around them keeps its place (resvg cannot draw
  colour bitmap fonts). SVG output keeps them.
- Small differences in text effects that browsers synthesize: `text-shadow` is lighter, underlines are thinner and
  closer to the text, and weights above the heaviest installed face (e.g. 950 when 800 is the heaviest) are not
  thickened further.
- Layout images and custom GeoJSON given as web URLs are downloaded; offline they are left out.

## Fonts

Text is measured and drawn with the same font file, so layout and drawing cannot disagree about a font. Fonts are
looked up from the figure's `font.family` list in the system font folders (and any `--font-dir`), with
per-character fallback (CJK text falls back to an installed CJK font such as Noto Sans CJK). plotly's default font,
Open Sans, is bundled (Apache License 2.0, see `fonts/`), so a container with no fonts at all still renders
Latin text in plotly's default font. Other families must be installed or passed with `--font-dir`; a family that is not
found falls back to a serif, as browsers do. If a character has no font, a warning names it
(`install fonts-noto-cjk or pass --font-dir`).

Text is measured the way Chromium on Linux measures it (the platform plotly's own baseline images come from): no
kerning for fonts like Open Sans whose kerning sits in an old-style table, widths rounded up to 1/64 px, and boxes grown
by glyph outlines that reach past the advance. Checked against Chromium 156 in a container (`bench/Dockerfile.chrome-ref`):
8 of 11 sample figures lay out identically (the other three are off by under 1% of pixels:
CJK text by 1/64 px, text at fractional font sizes, one glyph picked differently). Chrome on macOS reports text boxes without the glyph overhang, so
on a Mac a legend can come out a fraction of a pixel narrower in Chrome than here.

## How close is it?

`bench/mocks.js` renders every figure in plotly.js's `test/image/mocks` (v4.3.1) and compares it with the baseline PNG
that plotly's CI makes with Kaleido + Chrome on Ubuntu, using pixelmatch (threshold 0.1). The run happens in a Linux
container with the same fonts plotly's CI installs, no browser and no network (`bench/Dockerfile`, `--network none`).

| plotly.js test figures (v4.3.1) | count |
|---|---|
| 2D figures rendered | 1006 (1 error: it loads a GeoJSON file from the web, and the run had no network) |
| within 1% of the Chrome baseline | **946** |
| within 0.5% / within 2% | 872 / 980 |
| median difference | 0.14% of pixels |
| within 1% after a 3x3 blur of both images (forgives anti-aliasing) | 991 |
| refused: WebGL / 3D / tile maps | 283 |
| not compared: MathJax | 13 |
| not compared: no baseline image | 8 |

Per trace type and the full list are in `bench/report-plotlyjs-4.3.1.txt`.

Pixel counts understate broken text and overstate harmless anti-aliasing differences in small, text-heavy images, so
every figure above 1% was also checked by eye, side by side with the baseline. Of the 59: 35 look the same as Chrome's
(anti-aliasing, sub-pixel edges, pattern phase); 8 differed only in `text-transform: capitalize` (fixed since, still
above 1% from anti-aliasing; the fix was spot-checked on 2 of them); 15 show a real difference (9 lighter text shadows or thinner underlines, 2 colour emoji,
2 layout images that load from the web while this run had no network, 1 `font-weight` 950/1000 drawn as 900,
1 indicator delta drawn larger); 1 is too small to call.

## Develop

```bash
npm test                                   # the self-check
docker build -f bench/Dockerfile.bare -t pnc-bare . && docker run --rm pnc-bare npm test   # bare Linux, no fonts, no browser
```

To rerun the comparison: check out plotly.js `test/image` into `.cache/plotlyjs`, build `bench/Dockerfile`, and run
`node bench/mocks.js /plotlyjs /out` inside it; `node bench/report.js out/results.json` summarises.

## License

MIT, copyright lizliu27. Bundled Open Sans: Apache License 2.0. Bundled map files from plotly.js: MIT. See
[NOTICE.md](NOTICE.md).

This project is not affiliated with Plotly Inc.
