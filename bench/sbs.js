// side-by-side: ours | baseline.  usage: node bench/sbs.js <ours.png> <baseline.png> <out.png>
const fs = require('fs'); const { PNG } = require('pngjs');
const [a, b, o] = process.argv.slice(2);
const A = PNG.sync.read(fs.readFileSync(a)), B = PNG.sync.read(fs.readFileSync(b));
const S = new PNG({ width: A.width + B.width + 10, height: Math.max(A.height, B.height) }); S.data.fill(255);
for (let i = 0; i < S.width * S.height; i++) S.data[i * 4 + 3] = 255;
PNG.bitblt(A, S, 0, 0, A.width, A.height, 0, 0); PNG.bitblt(B, S, 0, 0, B.width, B.height, A.width + 10, 0);
fs.writeFileSync(o, PNG.sync.write(S));
