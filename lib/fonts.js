'use strict';
// Font lookup, per-character fallback and text measurement.
// The same resolution is used to measure text (for plotly's layout) and to draw it (resvg),
// so what is measured is what is drawn.
const fs = require('fs');
const os = require('os');
const path = require('path');
const fontkit = require('fontkit');

const BUNDLED_DIR = path.join(__dirname, '..', 'fonts');
const HOME = os.homedir();

function systemFontDirs() {
  if (process.platform === 'darwin') {
    return ['/System/Library/Fonts', '/Library/Fonts', path.join(HOME, 'Library/Fonts'),
      // macOS keeps some CJK / UI fonts outside the usual folders
      '/System/Library/PrivateFrameworks/FontServices.framework/Versions/A/Resources/Fonts/ApplicationSupport'];
  }
  if (process.platform === 'win32') {
    const win = process.env.WINDIR || 'C:\\Windows';
    return [path.join(win, 'Fonts'), path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts')];
  }
  const data = process.env.XDG_DATA_HOME || path.join(HOME, '.local', 'share');
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(HOME, '.fonts'), path.join(data, 'fonts')];
}

// What browsers substitute for common names when the real font is missing
// (fontconfig / metric-compatible families), and what the generic names mean.
const ALIASES = {
  arial: ['liberation sans', 'arimo', 'helvetica', 'nimbus sans'],
  helvetica: ['helvetica neue', 'arial', 'liberation sans', 'arimo', 'nimbus sans'],
  'times new roman': ['times', 'liberation serif', 'tinos', 'nimbus roman'],
  times: ['times new roman', 'liberation serif', 'tinos', 'nimbus roman'],
  'courier new': ['courier', 'liberation mono', 'cousine', 'nimbus mono ps'],
  courier: ['courier new', 'liberation mono', 'cousine', 'nimbus mono ps'],
  'sans-serif': ['helvetica', 'arial', 'dejavu sans', 'liberation sans', 'noto sans', 'open sans'],
  serif: ['times', 'times new roman', 'dejavu serif', 'liberation serif', 'noto serif'],
  monospace: ['menlo', 'courier new', 'dejavu sans mono', 'liberation mono', 'noto sans mono'],
  'system-ui': ['sans-serif'],
};
// Tried for characters none of the requested fonts have (CJK first: the common case).
const CJK_FALLBACK = ['pingfang sc', 'hiragino sans gb', 'noto sans cjk sc', 'noto sans sc', 'source han sans sc',
  'wenquanyi micro hei', 'microsoft yahei', 'heiti sc', 'stheiti', 'apple sd gothic neo', 'noto sans cjk jp', 'arial unicode ms'];
const OTHER_FALLBACK = ['dejavu sans', 'noto sans', 'noto sans symbols', 'noto sans symbols2', 'apple symbols',
  'lucida grande', 'arial unicode ms', 'segoe ui symbol', 'open sans'];
const isCJK = cp => (cp >= 0x2e80 && cp <= 0x9fff) || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff) ||
  (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xffef) || (cp >= 0x20000 && cp <= 0x3ffff);

// ---------- index of installed faces (cached on disk, keyed by file size + mtime)
let INDEX = null;
const CACHE_FILE = path.join(process.env.XDG_CACHE_HOME || path.join(HOME, '.cache'), 'plotly-no-chrome', 'fonts-v3.json');

function listFiles(dirs) {
  const out = [];
  const walk = (d, depth) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 6) walk(p, depth + 1);
      else if (/\.(ttf|otf|ttc|otc)$/i.test(e.name)) out.push(p);
    }
  };
  for (const d of dirs) walk(d, 0);
  return out;
}

function describe(font, file, index) {
  const os2 = font['OS/2'] || {};
  const rec = font.name && font.name.records || {};
  const names = new Set();
  for (const r of [rec.fontFamily, rec.preferredFamily]) if (r) for (const v of Object.values(r)) names.add(String(v).toLowerCase());
  return {
    file, index,
    families: [...names],
    family: (rec.preferredFamily && rec.preferredFamily.en) || font.familyName,
    legacyFamily: (rec.fontFamily && rec.fontFamily.en) || font.familyName, // e.g. "Open Sans Light"
    weight: os2.usWeightClass || 400,
    stretch: os2.usWidthClass || 5, // 5 = normal width; condensed faces can share the family name
    italic: !!((os2.fsSelection && (os2.fsSelection.italic || os2.fsSelection.oblique)) || font.italicAngle),
  };
}

function buildIndex(extraDirs = []) {
  const dirs = [...extraDirs, ...systemFontDirs(), BUNDLED_DIR];
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch { /* first run */ }
  const fresh = {};
  const faces = [];
  for (const file of listFiles(dirs)) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    const key = `${file}|${st.size}|${st.mtimeMs}`;
    let entry = cache[key];
    if (!entry) {
      try {
        const f = fontkit.openSync(file);
        entry = (f.fonts || [f]).map((g, i) => describe(g, file, f.fonts ? i : -1));
      } catch { entry = []; }
    }
    fresh[key] = entry;
    faces.push(...entry);
  }
  try { fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true }); fs.writeFileSync(CACHE_FILE, JSON.stringify(fresh)); } catch { /* read-only home is fine */ }
  const byFamily = new Map();
  for (const face of faces) for (const n of face.families) {
    if (!byFamily.has(n)) byFamily.set(n, []);
    byFamily.get(n).push(face);
  }
  return { faces, byFamily, dirs };
}

function init(opts = {}) {
  INDEX = buildIndex(opts.fontDirs || []);
  return INDEX;
}
const index = () => INDEX || init();

// ---------- opening faces
const opened = new Map();
function open(face) {
  const key = face.file + '#' + face.index;
  if (!opened.has(key)) {
    const f = fontkit.openSync(face.file);
    opened.set(key, face.index >= 0 ? f.fonts[face.index] : f);
  }
  return opened.get(key);
}

// ---------- CSS-ish matching
function parseFamilies(list) {
  return (list || '').split(',').map(s => s.trim().replace(/^["']|["']$/g, '').toLowerCase()).filter(Boolean);
}
const weightNum = w => w === 'bold' ? 700 : w === 'normal' || !w ? 400 : +w || 400;

function bestFace(faces, weight, italic) {
  // normal width first, then closest weight, matching slant preferred (close enough to CSS font matching for charts)
  let best = null, bestScore = Infinity;
  for (const f of faces) {
    const score = Math.abs(f.weight - weight) + (f.italic === italic ? 0 : 1000) + (f.weight < weight && weight > 500 ? 50 : 0) +
      Math.abs((f.stretch || 5) - 5) * 10000;
    if (score < bestScore) { best = f; bestScore = score; }
  }
  return best;
}

const chainCache = new Map();
// faces to try, in order, for a font-family list
function chain(familyList, weight, italic) {
  const key = familyList + '|' + weight + '|' + italic;
  if (chainCache.has(key)) return chainCache.get(key);
  const { byFamily } = index();
  const seen = new Set();
  const out = [];
  const add = (name, depth) => {
    if (seen.has(name)) return;
    seen.add(name);
    const faces = byFamily.get(name);
    if (faces) out.push(bestFace(faces, weight, italic));
    else if (ALIASES[name] && depth < 3) for (const a of ALIASES[name]) add(a, depth + 1);
  };
  for (const n of parseFamilies(familyList)) add(n, 0);
  // nothing in the list is installed: browsers then use their default font, which is a serif
  if (!out.length) for (const n of ['times new roman', 'serif']) add(n, 0);
  const primaryCount = out.length;
  // a character none of them has: Chrome tries its default font before searching the system (Linux Chrome
  // draws Raleway's missing ▼ with Liberation Serif, the Times New Roman stand-in)
  for (const n of ['times new roman', 'serif']) add(n, 0);
  const fallbackFaces = list => {
    const saved = out.length;
    for (const n of list) add(n, 0);
    return out.splice(saved);
  };
  const cjk = fallbackFaces(CJK_FALLBACK);
  for (const n of CJK_FALLBACK) seen.delete(n);
  const other = fallbackFaces(OTHER_FALLBACK);
  const res = { faces: out, forCJK: [...out, ...cjk, ...other], forOther: [...out, ...other, ...cjk], primary: out[0] || bestFace(byFamily.get('open sans'), weight, italic), primaryCount };
  chainCache.set(key, res);
  return res;
}

const anyCache = new Map();
function anyFaceWith(cp, weight, italic) {
  // last resort: any installed face that has the character
  if (anyCache.has(cp)) return anyCache.get(cp);
  let found = null;
  const candidates = index().faces.filter(f => !f.family.startsWith('.'));
  for (const f of candidates) {
    try { if (open(f).hasGlyphForCodePoint(cp)) { found = f; break; } } catch { /* broken font */ }
  }
  anyCache.set(cp, found);
  return found;
}

const missing = new Set();
function faceFor(cp, c, weight, italic) {
  // the requested fonts first; then fallbacks chosen by script, as browsers do
  for (const f of isCJK(cp) ? c.forCJK : c.forOther) {
    try { if (open(f).hasGlyphForCodePoint(cp)) return f; } catch { /* skip */ }
  }
  if (cp <= 0x20 || cp === 0xa0) return c.primary;
  const f = anyFaceWith(cp, weight, italic);
  if (f) return f;
  missing.add(String.fromCodePoint(cp));
  return c.primary;
}

// Synthetic small caps, as browsers do when the font has none: letters become capitals at 70% size.
// Synthetic caps as Linux Chrome draws them (font-variant-bar mock): small-caps shrinks lowercase letters only;
// all-small-caps shrinks everything, digits and spaces too; unicase shrinks all but lowercase letters.
// Returns [char to draw, shrunk?].
function capsOf(ch, variant) {
  if (!variant || variant === 'normal') return [ch, false];
  const lower = ch !== ch.toUpperCase();
  if (variant.startsWith('all-')) return [ch.toUpperCase(), true];
  if (variant === 'unicase') return [ch, !lower];
  return lower ? [ch.toUpperCase(), true] : [ch, false];
}

// Split a string into runs that are each drawn with one face (and one size, for small caps).
function runs(text, style) {
  const weight = weightNum(style.weight);
  const italic = style.style === 'italic' || style.style === 'oblique';
  const c = chain(style.family, weight, italic);
  const out = [];
  for (let ch of text) {
    const [cap, small] = capsOf(ch, style.variant);
    const scale = small ? (Math.round(style.size * 0.7) || 1) / style.size : 1; // 70%, whole pixels (Linux Chrome)
    ch = cap;
    const face = faceFor(ch.codePointAt(0), c, weight, italic);
    const last = out[out.length - 1];
    if (last && last.face === face && last.scale === scale) last.text += ch;
    else out.push({ face, text: ch, scale });
  }
  return out;
}

// Chrome kerns like HarfBuzz: from GPOS when the font has a GPOS table, from the old 'kern' table only when
// it has none. Open Sans 1.11 has an empty GPOS, so it is not kerned (checked against Chrome on Mac and Linux).
function kerns(face) {
  const f = open(face);
  if (!f.directory.tables.GPOS) return !!f.directory.tables.kern;
  try { return f.GPOS.featureList.some(x => x.tag === 'kern'); } catch { return false; }
}
// colour emoji fonts made of bitmaps (Noto Color Emoji, Apple Color Emoji): resvg draws nothing for them
function isBitmap(face) {
  const t = open(face).directory.tables;
  return !!(t.CBDT || t.sbix);
}
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
function glyphsOf(f, text, kern) {
  // fontkit makes no glyphs for CBDT bitmap fonts: one advance per emoji (flags, ZWJ sequences are one picture)
  if (f.directory.tables.CBDT) {
    return [...graphemes.segment(text)].map(({ segment }) => {
      const id = f._cmapProcessor.lookup(segment.codePointAt(0));
      return [{ bbox: null }, id ? f.hmtx.metrics.get(id).advance : 0];
    });
  }
  try { const r = f.layout(text, { kern }); return r.glyphs.map((g, i) => [g, r.positions[i].xAdvance]); } catch {
    // some fonts trip fontkit's shaper; plain advances then
    return [...text].map(ch => f.glyphForCodePoint(ch.codePointAt(0))).filter(Boolean).map(g => [g, g.advanceWidth]);
  }
}
function runWidth(run, size) {
  const f = open(run.face);
  return glyphsOf(f, run.text, kerns(run.face)).reduce((a, [, adv]) => a + adv, 0) * size * run.scale / f.unitsPerEm;
}

// Chrome reports text extents in 1/64 px units, rounded up
function measure(text, style) {
  let w = 0;
  for (const r of runs(text, style)) w += runWidth(r, style.size);
  return Math.ceil(w * 64 - 1e-6) / 64;
}

// Ink reach of the text past its advance box, as Linux Chrome adds it to getBBox/getBoundingClientRect:
// each glyph's bitmap bounds (whole pixels from its own origin) at its unrounded pen position.
// Returns { width (unrounded advance), left (<= 0), right (>= width) }. Mac Chrome uses the advance box only.
function extent(text, style) {
  let pen = 0, left = 0, right = 0;
  for (const r of runs(text, style)) {
    const f = open(r.face), k = style.size * r.scale / f.unitsPerEm;
    for (const [g, adv] of glyphsOf(f, r.text, kerns(r.face))) {
      const b = g.bbox;
      // (Chrome adds no ink reach for synthetic small caps)
      if (r.scale === 1 && b && b.maxX > b.minX) { left = Math.min(left, pen + Math.floor(b.minX * k)); right = Math.max(right, pen + Math.ceil(b.maxX * k)); }
      pen += adv * k;
    }
  }
  return { width: pen, left, right: Math.max(right, pen) };
}

// Line box: the first available font of the list sets ascent/descent; Chrome rounds each to whole pixels.
function lineMetrics(style) {
  const c = chain(style.family, weightNum(style.weight), style.style === 'italic');
  const f = open(c.primary);
  const hhea = f.hhea;
  return { ascent: Math.round(hhea.ascent * style.size / f.unitsPerEm), descent: Math.round(-hhea.descent * style.size / f.unitsPerEm) };
}

function takeMissing() {
  const m = [...missing];
  missing.clear();
  return m;
}

module.exports = { init, index, runs, measure, extent, kerns, isBitmap, lineMetrics, takeMissing, weightNum, BUNDLED_DIR };
