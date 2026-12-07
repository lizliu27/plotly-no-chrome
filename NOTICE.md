# Notices

plotly-no-chrome is MIT licensed (see LICENSE), copyright (c) 2026 lizliu27.

It is not affiliated with, endorsed by, or supported by Plotly Technologies Inc. "Plotly" is a trademark of
Plotly Technologies Inc.; the name is used here only to say which charts this tool renders.

## Files from other projects in this package

**fonts/**: Open Sans 1.11 (Regular, Bold, Italic, Bold Italic) by Steve Matteson, as packaged by Debian/Ubuntu
in `fonts-open-sans`. Unmodified. Apache License 2.0, full text in `fonts/LICENSE-OpenSans-Apache-2.0.txt`.

**topojson/**: the map files of plotly.js v4.3.1 (`dist/topojson/`, the same files plotly.js serves from
cdn.plot.ly/un/). Unmodified. Copyright (c) 2016-2024 Plotly Technologies Inc., MIT License, full text in
`topojson/LICENSE-plotly.js-MIT.txt`. plotly.js builds them from Natural Earth (public domain) and the United
Nations' simplified geodata; country boundaries and names do not imply any official endorsement or acceptance.

## Dependencies

plotly.js (MIT), jsdom (MIT), fontkit (MIT), pngjs (MIT), resvg-js / resvg-wasm (MPL-2.0) and their own
dependencies are installed by npm from the registry, each with its own licence. The Python wheel bundles them;
it carries their licence texts in `_js/THIRD_PARTY_LICENSES.txt`. resvg-wasm is used unmodified; its source is at
https://github.com/yisibl/resvg-js.
