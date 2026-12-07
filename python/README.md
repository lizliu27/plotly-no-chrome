# plotly-no-chrome (Python)

Export plotly figures to PNG or SVG without Chrome or any browser.

```python
import plotly_no_chrome as pnc
pnc.write_image(fig, "chart.png", scale=2)
png_bytes = pnc.to_image(fig, format="png")
```

Needs Node.js 20+ on PATH, or add `nodejs-wheel-binaries` (`pip install nodejs-wheel-binaries`) to bring its own.

Not on PyPI yet: `pip install https://github.com/lizliu27/plotly-no-chrome/releases/download/v0.1.0/plotly_no_chrome-0.1.0-py3-none-any.whl`

Each call starts Node, so an image takes a few seconds.
2D charts only: WebGL, 3D and tile-map traces raise `UnsupportedFigureError`.
See the main README for what is and is not supported.
Tested on Linux and macOS; Windows is untested.

MIT, copyright lizliu27. The wheel bundles the Node package with its dependencies, Open Sans (Apache-2.0) and
plotly.js's map files (MIT); notices are in `NOTICE.md` and `_js/THIRD_PARTY_LICENSES.txt`.
This project is not affiliated with Plotly Inc.
