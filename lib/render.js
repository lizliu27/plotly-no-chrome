'use strict';
// Runs plotly.js unmodified inside jsdom and answers the layout questions a browser would
// (text size, element boxes, path length) from real font files. Returns plotly's own SVG export.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { JSDOM } = require('jsdom');
const { PNG } = require('pngjs');
const fonts = require('./fonts');

const SVG_NS = 'http://www.w3.org/2000/svg';

// ---------- 2D affine helpers: [a,b,c,d,e,f]
const I = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
function parseTransform(s) {
  let m = I;
  if (!s) return m;
  for (const [, op, args] of s.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = args.split(/[\s,]+/).filter(Boolean).map(Number);
    let t = I;
    if (op === 'translate') t = [1, 0, 0, 1, a[0] || 0, a[1] || 0];
    else if (op === 'scale') t = [a[0], 0, 0, a[1] ?? a[0], 0, 0];
    else if (op === 'matrix') t = a;
    else if (op === 'rotate') {
      const r = a[0] * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
      t = [c, sn, -sn, c, 0, 0];
      if (a.length === 3) t = mul(mul([1, 0, 0, 1, a[1], a[2]], t), [1, 0, 0, 1, -a[1], -a[2]]);
    } else if (op === 'skewX') t = [1, 0, Math.tan(a[0] * Math.PI / 180), 1, 0, 0];
    else if (op === 'skewY') t = [1, Math.tan(a[0] * Math.PI / 180), 0, 1, 0, 0];
    m = mul(m, t);
  }
  return m;
}
function mapBox(m, b) {
  if (!b) return null;
  const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]
    .map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
function union(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

// ---------- inherited text style (plotly writes font properties into style="")
function styleProp(el, prop) {
  for (let e = el; e && e.getAttribute; e = e.parentNode) {
    const v = (e.style && e.style.getPropertyValue(prop)) || e.getAttribute(prop);
    if (v) return v;
  }
  return '';
}
// font-size may be relative (plotly's <sup>/<sub> and user styles use % and em)
function fontSize(el) {
  if (!el || !el.getAttribute) return 16;
  const v = (el.style && el.style.getPropertyValue('font-size')) || el.getAttribute('font-size');
  if (!v) return fontSize(el.parentNode);
  if (/%$/.test(v)) return fontSize(el.parentNode) * parseFloat(v) / 100;
  if (/em$/.test(v)) return fontSize(el.parentNode) * parseFloat(v);
  return parseFloat(v) || fontSize(el.parentNode);
}
function styleOf(el) {
  return {
    family: styleProp(el, 'font-family'),
    weight: styleProp(el, 'font-weight'),
    style: styleProp(el, 'font-style'),
    variant: styleProp(el, 'font-variant'),
    size: fontSize(el),
    transform: styleProp(el, 'text-transform'),
  };
}
// text-transform as Chrome applies it: capitalize starts a word after any non-letter (so "(Lower", "Min/Max",
// "Plotly.Js"), and words run on across the tspans of one <text> (a wrapped line's first word is not one).
function applyCase(text, transform, node) {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  if (transform !== 'capitalize') return text;
  let before = '';
  const root = node && node.parentNode && node.parentNode.closest && node.parentNode.closest('text');
  if (root) {
    const walker = root.ownerDocument.createTreeWalker(root, 4); // text nodes, in order
    for (let t = walker.nextNode(); t && t !== node; t = walker.nextNode()) before += t.data;
  }
  let prev = before.slice(-1);
  return [...text].map(ch => { const out = /[\p{L}\p{N}'’]/u.test(prev) ? ch : ch.toUpperCase(); prev = ch; return out; }).join('');
}
function textWidth(el) {
  // each text node measured with the font of the element that holds it (<b>, <i>, sizes inside a line)
  let w = 0;
  for (const n of el.childNodes) {
    if (n.nodeType === 3) { const s = styleOf(el); w += fonts.measure(applyCase(n.data, s.transform, n), s); }
    else if (n.nodeType === 1) w += textWidth(n);
  }
  return w;
}
// glyph ink sticking out of the advance box (see fonts.extent), across the text nodes of one line
function inkOf(el, acc = { pen: 0, left: 0, right: 0 }) {
  for (const n of el.childNodes) {
    if (n.nodeType === 3) {
      const s = styleOf(el), e = fonts.extent(applyCase(n.data, s.transform, n), s);
      acc.left = Math.min(acc.left, acc.pen + e.left); acc.right = Math.max(acc.right, acc.pen + e.right); acc.pen += e.width;
    } else if (n.nodeType === 1) inkOf(n, acc);
  }
  return acc;
}
const num = (el, a) => parseFloat(el.getAttribute(a)) || 0;

// box of a <text> in its own coordinates: advance width (grown by glyph ink, like Linux Chrome) x line height
function textBox(el) {
  const anchor = styleProp(el, 'text-anchor') || 'start';
  const lines = [...el.children].filter(c => c.classList.contains('line'));
  const parts = lines.length ? lines : [el];
  let box = null, y = num(el, 'y');
  for (const p of parts) {
    const s = styleOf(p);
    const dy = p.getAttribute('dy') || '';
    // SVG: a tspan's own y resets the pen, dy then shifts from there (plotly sets both on every line)
    if (p !== el) y = (p.hasAttribute('y') ? num(p, 'y') : y) + (dy.endsWith('em') ? parseFloat(dy) * s.size : parseFloat(dy) || 0);
    if (!p.textContent) continue;
    const w = textWidth(p);
    const x0 = p.hasAttribute('x') ? num(p, 'x') : num(el, 'x');
    const x = anchor === 'middle' ? x0 - w / 2 : anchor === 'end' ? x0 - w : x0;
    const { ascent, descent } = fonts.lineMetrics(s);
    const ink = inkOf(p);
    box = union(box, { x: x + ink.left, y: y - ascent, width: Math.max(w, ink.right) - ink.left, height: ascent + descent });
  }
  return box;
}

// ---------- paths: absolute and relative M/L/H/V/C/S/Q/T/A/Z, curves flattened to polylines
function flatten(d) {
  const toks = (d || '').match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) || [];
  const polys = [];
  let pts = null, i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0;
  const n = () => +toks[i++];
  const lineTo = (nx, ny) => { if (!pts) { pts = [[x, y]]; polys.push(pts); } pts.push([nx, ny]); x = nx; y = ny; };
  const cubic = (x1, y1, x2, y2, x3, y3) => {
    const x0 = x, y0 = y;
    for (let k = 1; k <= 12; k++) {
      const t = k / 12, u = 1 - t;
      lineTo(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
    }
    cx = x2; cy = y2;
  };
  while (i < toks.length) {
    if (/[a-z]/i.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    switch (cmd.toUpperCase()) {
      case 'M': x = n() + ox; y = n() + oy; sx = x; sy = y; pts = [[x, y]]; polys.push(pts); cmd = rel ? 'l' : 'L'; break;
      case 'L': lineTo(n() + ox, n() + oy); break;
      case 'H': lineTo(n() + ox, y); break;
      case 'V': lineTo(x, n() + oy); break;
      case 'C': { const a = [n() + ox, n() + oy, n() + ox, n() + oy, n() + ox, n() + oy]; cubic(...a); break; }
      case 'S': { const a = [2 * x - cx, 2 * y - cy, n() + ox, n() + oy, n() + ox, n() + oy]; cubic(...a); break; }
      case 'Q': { const qx = n() + ox, qy = n() + oy, ex = n() + ox, ey = n() + oy;
        cubic(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), ex + 2 / 3 * (qx - ex), ey + 2 / 3 * (qy - ey), ex, ey); break; }
      case 'T': lineTo(n() + ox, n() + oy); break;
      case 'A': { i += 5; lineTo(n() + ox, n() + oy); break; } // ponytail: arc as its chord; true arc bounds if a mock needs it
      case 'Z': lineTo(sx, sy); break;
      default: i++;
    }
  }
  return polys;
}
function pathBox(d) {
  let b = null;
  for (const p of flatten(d)) for (const [x, y] of p) b = union(b, { x, y, width: 0, height: 0 });
  return b;
}
function localBox(el) {
  if (el.style && el.style.display === 'none') return null;
  switch (el.localName) {
    case 'text': return textBox(el);
    case 'rect': case 'image': case 'foreignObject':
      return { x: num(el, 'x'), y: num(el, 'y'), width: num(el, 'width'), height: num(el, 'height') };
    case 'line': {
      const x = Math.min(num(el, 'x1'), num(el, 'x2')), y = Math.min(num(el, 'y1'), num(el, 'y2'));
      return { x, y, width: Math.abs(num(el, 'x2') - num(el, 'x1')), height: Math.abs(num(el, 'y2') - num(el, 'y1')) };
    }
    case 'circle': { const r = num(el, 'r'); return { x: num(el, 'cx') - r, y: num(el, 'cy') - r, width: 2 * r, height: 2 * r }; }
    case 'ellipse': { const rx = num(el, 'rx'), ry = num(el, 'ry'); return { x: num(el, 'cx') - rx, y: num(el, 'cy') - ry, width: 2 * rx, height: 2 * ry }; }
    case 'path': return pathBox(el.getAttribute('d'));
    case 'defs': case 'clipPath': case 'style': case 'linearGradient': case 'radialGradient': case 'pattern': case 'filter': return null;
    default: {
      let b = null;
      for (const c of el.children) b = union(b, mapBox(parseTransform(c.getAttribute('transform')), localBox(c)));
      return b;
    }
  }
}
function screenBox(el) {
  let m = parseTransform(el.getAttribute('transform'));
  for (let p = el.parentNode; p && p.namespaceURI === SVG_NS; p = p.parentNode) {
    m = mul(parseTransform(p.getAttribute('transform')), m);
    if (p.localName === 'svg') m = mul([1, 0, 0, 1, num(p, 'x'), num(p, 'y')], m);
  }
  return mapBox(m, localBox(el)) || { x: 0, y: 0, width: 0, height: 0 };
}
const toRect = b => ({ ...b, left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height, toJSON() { return this; } });

const seg = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
function pathLength(el) {
  let L = 0;
  for (const p of flatten(el.getAttribute('d'))) for (let i = 1; i < p.length; i++) L += seg(p[i - 1], p[i]);
  return L;
}
function pointAt(el, l) {
  let last = { x: 0, y: 0 };
  for (const p of flatten(el.getAttribute('d'))) {
    last = { x: p[0][0], y: p[0][1] };
    for (let i = 1; i < p.length; i++) {
      const s = seg(p[i - 1], p[i]);
      if (l <= s) { const t = s ? l / s : 0; return { x: p[i - 1][0] + t * (p[i][0] - p[i - 1][0]), y: p[i - 1][1] + t * (p[i][1] - p[i - 1][1]) }; }
      l -= s;
      last = { x: p[i][0], y: p[i][1] };
    }
  }
  return last;
}

// ---------- a pixel-buffer 2D canvas: enough for heatmap / image bricks (fillRect, putImageData -> PNG)
function parseColor(s) {
  const m = String(s).match(/[\d.]+/g);
  if (/^#/.test(s)) {
    let h = s.slice(1);
    if (h.length === 3) h = h.replace(/./g, c => c + c);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 255];
  }
  if (!m) return [0, 0, 0, 255];
  const a = Math.round(255 * (m[3] === undefined ? 1 : +m[3]));
  if (/^hsl/i.test(s)) {
    const h = +m[0] / 360, sat = +m[1] / 100, l = +m[2] / 100;
    const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat, p = 2 * l - q;
    const ch = t => { t = (t + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
    return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3), a].map(Math.round);
  }
  return [+m[0], +m[1], +m[2], a];
}
function installCanvas(w) {
  w.HTMLCanvasElement.prototype.getContext = function (type) {
    if (type !== '2d') return null; // no WebGL: GL traces are refused before rendering
    const cv = this;
    const buf = () => (cv._png && cv._png.width === cv.width && cv._png.height === cv.height)
      ? cv._png : (cv._png = new PNG({ width: Math.max(1, cv.width), height: Math.max(1, cv.height) }));
    return cv._ctx || (cv._ctx = {
      canvas: cv,
      fillStyle: '#000',
      createImageData: (W, H) => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4) }),
      getImageData(x0, y0, W, H) {
        const p = buf(), data = new Uint8ClampedArray(W * H * 4);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) data[(y * W + x) * 4 + k] = p.data[((y + y0) * p.width + x + x0) * 4 + k] || 0;
        return { width: W, height: H, data };
      },
      putImageData(img, x0, y0) {
        const p = buf();
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
          if (x + x0 >= p.width || y + y0 >= p.height) continue;
          const s = (y * img.width + x) * 4, d = ((y + y0) * p.width + x + x0) * 4;
          for (let k = 0; k < 4; k++) p.data[d + k] = img.data[s + k];
        }
      },
      fillRect(x, y, W, H) { // source-over, negative sizes allowed, like a real canvas
        if (W < 0) { x += W; W = -W; }
        if (H < 0) { y += H; H = -H; }
        const p = buf(), c = parseColor(this.fillStyle), a = c[3] / 255;
        for (let j = Math.max(0, Math.round(y)); j < Math.min(p.height, Math.round(y + H)); j++)
          for (let i = Math.max(0, Math.round(x)); i < Math.min(p.width, Math.round(x + W)); i++) {
            const d = (j * p.width + i) * 4, da = p.data[d + 3] / 255, oa = a + da * (1 - a);
            for (let k = 0; k < 3; k++) p.data[d + k] = oa ? Math.round((c[k] * a + p.data[d + k] * da * (1 - a)) / oa) : 0;
            p.data[d + 3] = Math.round(oa * 255);
          }
      },
      clearRect() { cv._png = null; },
      // a canvas that only holds one whole image hands that image back unchanged from toDataURL
      // (PNG pixels are decoded so getImageData works; other formats pass through untouched)
      drawImage(img, x = 0, y = 0) {
        if (!img || !img._pncData) return;
        if (img._pncData.startsWith('data:image/png;')) {
          const src = PNG.sync.read(Buffer.from(img._pncData.split(',')[1], 'base64'));
          this.putImageData({ width: src.width, height: src.height, data: src.data }, Math.round(x), Math.round(y));
        } else if (!x && !y) cv._image = img._pncData;
      },
      save() {}, restore() {}, scale() {}, translate() {}, setTransform() {},
      measureText: t => ({ width: fonts.measure(String(t), { family: 'sans-serif', size: 10 }) }),
    });
  };
  w.HTMLCanvasElement.prototype.toDataURL = function () {
    if (this._image && !this._png) return this._image;
    return 'data:image/png;base64,' + PNG.sync.write(this._png || new PNG({ width: 1, height: 1 })).toString('base64');
  };
}

// CSS text-shadow is not part of SVG; draw each shadow as a blurred, shifted copy behind the text.
let shadowId = 0;
function drawShadow(doc, textEl) {
  const css = textEl.style && textEl.style.getPropertyValue('text-shadow');
  if (!css || css === 'none') return;
  textEl.style.removeProperty('text-shadow');
  const shadows = css.split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
  for (const sh of shadows.reverse()) {
    const color = (sh.match(/(rgba?\([^)]*\)|hsla?\([^)]*\)|#[0-9a-f]{3,8}\b|\b[a-z]+\b(?![(-]))/i) || ['black'])[0];
    const [dx = 0, dy = 0, blur = 0] = (sh.replace(color, '').match(/-?[\d.]+(px|em)?/g) || []).map(v => parseFloat(v) * (v.endsWith('em') ? styleOf(textEl).size : 1));
    const g = doc.createElementNS(SVG_NS, 'g');
    g.setAttribute('transform', `translate(${dx},${dy})`);
    if (blur > 0) {
      const id = 'pnc-shadow-' + (++shadowId);
      const f = doc.createElementNS(SVG_NS, 'filter');
      f.setAttribute('id', id);
      f.setAttribute('x', '-50%'); f.setAttribute('y', '-50%'); f.setAttribute('width', '200%'); f.setAttribute('height', '200%');
      const b = doc.createElementNS(SVG_NS, 'feGaussianBlur');
      b.setAttribute('stdDeviation', String(blur / 2));
      f.appendChild(b);
      g.appendChild(f);
      g.setAttribute('filter', `url(#${id})`);
    }
    const copy = textEl.cloneNode(true);
    copy.style.setProperty('fill', color);
    for (const t of copy.querySelectorAll('[style]')) t.style.removeProperty('fill');
    g.appendChild(copy);
    textEl.parentNode.insertBefore(g, textEl);
  }
}

// ---------- after export: pin every text run to the exact face it was measured with
function bindFonts(svgText, JSDOMClass) {
  const doc = new JSDOMClass(svgText, { contentType: 'image/svg+xml' }).window.document;
  const used = new Set(), emoji = new Set();
  for (const textEl of doc.querySelectorAll('text')) {
    let fakeItalic = false;
    // plotly relies on CSS white-space: pre; SVG renderers like resvg only honour xml:space
    textEl.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    const nodes = [];
    const walk = n => { for (const c of [...n.childNodes]) { if (c.nodeType === 3) nodes.push(c); else if (c.nodeType === 1) walk(c); } };
    walk(textEl);
    for (const node of nodes) {
      if (!node.data) continue;
      const host = node.parentNode;
      const s = styleOf(host);
      const text = applyCase(node.data, s.transform, node);
      const frag = doc.createDocumentFragment();
      for (const r of fonts.runs(text, s)) {
        const t = doc.createElementNS(SVG_NS, 'tspan');
        if (fonts.isBitmap(r.face)) {
          // colour bitmap emoji: kept in the SVG; rasterize() leaves a gap of the same width (resvg can't draw them)
          emoji.add(r.text);
          t.setAttribute('data-pnc-em', String(+(fonts.measure(r.text, { ...s, family: `"${r.face.family}"` }) / s.size).toFixed(4)));
        } else used.add(r.face.file);
        // resvg may know a face by its legacy family name ("Open Sans Light") rather than "Open Sans": give both
        const fam = [...new Set([r.face.legacyFamily, r.face.family])].filter(Boolean).map(f => f.replace(/"/g, '')).join('", "');
        // browsers fake bold when the family has no bold face: thicken the outline the same way
        const fakeBold = fonts.weightNum(s.weight) >= 600 && r.face.weight < 600;
        if (/italic|oblique/.test(s.style) && !r.face.italic) fakeItalic = true;
        t.setAttribute('style', `font-family: "${fam}"${s.family ? ', ' + s.family : ''}; font-weight: ${r.face.weight}; ` +
          `font-style: ${r.face.italic ? 'italic' : 'normal'}; font-variant: normal; font-kerning: ${fonts.kerns(r.face) ? 'normal' : 'none'}` +
          (r.scale !== 1 ? `; font-size: ${+(s.size * r.scale).toFixed(3)}px` : '') +
          (fakeBold ? `; stroke: ${styleProp(host, 'fill') || 'black'}; stroke-width: ${+(s.size * r.scale / 28).toFixed(3)}px; stroke-linejoin: round` : ''));
        t.textContent = r.text;
        frag.appendChild(t);
      }
      host.replaceChild(frag, node);
    }
    if (textEl.style) textEl.style.removeProperty('text-transform');
    if (fakeItalic) { // no italic face: slant the text around its anchor, as browsers synthesize oblique
      const x = num(textEl, 'x'), y = num(textEl, 'y');
      textEl.setAttribute('transform', `${textEl.getAttribute('transform') || ''} translate(${x},${y}) skewX(-12) translate(${-x},${-y})`.trim());
    }
    drawShadow(doc, textEl);
  }
  const out = new (doc.defaultView.XMLSerializer)().serializeToString(doc.documentElement);
  return { svg: out, fontFiles: [...used], colorEmoji: [...emoji] };
}

// ---------- images: plotly loads layout.images / image traces through <img> and copies them via a canvas
function imageSize(buf, mime) {
  if (mime === 'image/png' && buf.length > 24) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (mime === 'image/gif' && buf.length > 10) return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
  if (mime === 'image/jpeg') {
    for (let i = 2; i + 9 < buf.length;) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  if (mime === 'image/svg+xml') {
    const t = buf.toString('utf8', 0, 4000);
    const w = parseFloat((t.match(/<svg[^>]*\swidth="([\d.]+)/) || [])[1]);
    const h = parseFloat((t.match(/<svg[^>]*\sheight="([\d.]+)/) || [])[1]);
    const vb = (t.match(/viewBox="([^"]+)"/) || [])[1];
    if (w && h) return [w, h];
    if (vb) { const v = vb.split(/[\s,]+/).map(Number); return [v[2], v[3]]; }
  }
  return null;
}
function sniff(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  if (/<svg/i.test(buf.toString('utf8', 0, 1000))) return 'image/svg+xml';
  return null;
}
async function fetchImage(url) {
  if (url.startsWith('data:')) {
    const [head, data] = url.split(',', 2);
    return head.endsWith(';base64') ? Buffer.from(data, 'base64') : Buffer.from(decodeURIComponent(data));
  }
  if (/^https?:/i.test(url)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
  return fs.readFileSync(url.replace(/^file:\/\//, ''));
}
function installImages(w) {
  const load = (img, url) => {
    fetchImage(url).then(buf => {
      const mime = sniff(buf);
      const size = mime && imageSize(buf, mime);
      if (!size) throw new Error('unsupported image');
      img._pncData = `data:${mime};base64,${buf.toString('base64')}`;
      for (const k of ['width', 'naturalWidth']) Object.defineProperty(img, k, { value: size[0], configurable: true });
      for (const k of ['height', 'naturalHeight']) Object.defineProperty(img, k, { value: size[1], configurable: true });
      if (img.onload) img.onload(); else img.dispatchEvent(new w.Event('load'));
    }).catch(e => {
      if (img.onerror) img.onerror(e); else img.dispatchEvent(new w.Event('error'));
    });
  };
  const proto = w.HTMLImageElement.prototype;
  const setAttr = proto.setAttribute;
  proto.setAttribute = function (name, value) {
    setAttr.call(this, name, value);
    if (String(name).toLowerCase() === 'src') load(this, String(value));
  };
  Object.defineProperty(proto, 'src', {
    configurable: true,
    get() { return this.getAttribute('src') || ''; },
    set(v) { this.setAttribute('src', v); },
  });
}

let PLOTLY_SRC = null;
async function render(fig, opts = {}) {
  const width = opts.width || 700, height = opts.height || 500;
  fonts.init({ fontDirs: opts.fontDirs });
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const SVGE = w.SVGElement.prototype, HE = w.HTMLElement.prototype;
  SVGE.getBBox = function () { return localBox(this) || { x: 0, y: 0, width: 0, height: 0 }; };
  SVGE.getComputedTextLength = function () { return textWidth(this); };
  SVGE.getBoundingClientRect = function () { return toRect(screenBox(this)); };
  SVGE.getTotalLength = function () { return pathLength(this); };
  SVGE.getPointAtLength = function (l) { return pointAt(this, l); };
  SVGE.getScreenCTM = function () { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, inverse() { return this; } }; };
  HE.getBoundingClientRect = function () { return toRect({ x: 0, y: 0, width, height }); };
  installCanvas(w);
  installImages(w);
  w.URL.createObjectURL = () => '';
  // resvg honours image-rendering, so let plotly use it (crisp heatmap cells from a small bitmap)
  w.CSS = { supports: (p, v) => p === 'image-rendering' && v === 'pixelated' };
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
  const warn = (...a) => opts.onWarn && opts.onWarn(a.join(' '));
  w.console = { ...console, log() {}, info() {}, debug() {}, warn, trace: warn, error: warn };

  if (!PLOTLY_SRC || PLOTLY_SRC.path !== (opts.plotlyjs || 'bundled')) {
    const p = opts.plotlyjs || require.resolve('plotly.js-dist-min');
    PLOTLY_SRC = { path: opts.plotlyjs || 'bundled', code: fs.readFileSync(p, 'utf8') };
  }
  w.eval(PLOTLY_SRC.code);
  const config = { ...(fig.config || {}) };
  // geo maps: plotly.js's own topojson files ship with the package, so nothing is fetched unless asked
  config.topojsonURL = opts.topojsonURL || config.topojsonURL || pathToFileURL(path.join(__dirname, '..', 'topojson')).href + '/';
  // toImage plots into its own hidden div with staticPlot on, as the browser export does
  const url = await w.Plotly.toImage({ data: fig.data || [], layout: { ...(fig.layout || {}), width, height }, config },
    { format: 'svg', width, height });
  const raw = decodeURIComponent(url.replace(/^data:image\/svg\+xml,/, ''));
  const bound = bindFonts(raw, JSDOM);
  w.close();
  return { ...bound, missingGlyphs: fonts.takeMissing() };
}

module.exports = { render, bindFonts };
