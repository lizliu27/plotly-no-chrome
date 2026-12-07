// Writes THIRD_PARTY_LICENSES.txt for the wheel: the licence of every module bundled under node_modules.
// A few packages ship no licence file; for those, name the licence and author and add the standard text.
const fs = require('fs'), path = require('path');
const STD = {
  MIT: 'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n',
  ISC: 'Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.\n',
};
const out = [];
const add = p => {
  const j = JSON.parse(fs.readFileSync(path.join(p, 'package.json'), 'utf8'));
  const lic = typeof j.license === 'object' ? j.license.type : j.license;
  const who = (typeof j.author === 'object' ? j.author.name : j.author) || '';
  const file = fs.readdirSync(p).find(n => /^(licen[cs]e|copying)/i.test(n));
  const src = (j.repository && (j.repository.url || j.repository)) || j.homepage || 'npm';
  out.push(`==== ${j.name} ${j.version} (${lic})${who ? ', by ' + who : ''}\n` + (file ? fs.readFileSync(path.join(p, file), 'utf8') :
    `No licence file in the package; licence as declared above. Source: ${src}\n` + (STD[lic] ? `Copyright (c) ${who}\n\n${STD[lic]}` : '')));
};
const walk = d => {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n);
    if (n.startsWith('@')) walk(p);
    else if (fs.existsSync(path.join(p, 'package.json'))) { add(p); if (fs.existsSync(path.join(p, 'node_modules'))) walk(path.join(p, 'node_modules')); }
  }
};
walk(path.join(process.argv[2], 'node_modules'));
fs.writeFileSync(path.join(process.argv[2], 'THIRD_PARTY_LICENSES.txt'), out.join('\n'));
console.log(`${out.length} packages in THIRD_PARTY_LICENSES.txt`);
