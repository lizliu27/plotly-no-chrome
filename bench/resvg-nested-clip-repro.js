// Prints how many pixels resvg draws for bench/resvg-nested-clip-repro.svg as the path's left edge moves.
// Every line should say 22500 (a 150x150 square).
const fs = require('fs');
const { Resvg } = require('@resvg/resvg-js');
const svg = fs.readFileSync(__dirname + '/resvg-nested-clip-repro.svg', 'utf8');
for (const x of [-200, -250, -300, -400, -1453]) {
  const p = new Resvg(svg.replace(/-400/g, String(x))).render().pixels;
  let n = 0;
  for (let i = 3; i < p.length; i += 4) if (p[i]) n++;
  console.log(`left edge ${x}: ${n} px drawn (expected 22500)`);
}
