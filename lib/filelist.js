'use strict';
// Lists the files inside a mod: an unpacked folder, a ZIP-style archive or a HashFS ("SCS#") archive.
// Returns { files } (forward slashes, no leading slash, original case, no directories) or { unreadable }.
const fs = require('fs');
const path = require('path');

// Reads names from the ZIP central directory only (no file data loaded). The game tolerates oddities such as
// repeated entry names that ZIP libraries reject, so this stays deliberately lenient.
function zipNames(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, tailLen = Math.min(size, 65557), tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let e = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('no end of central directory');
    const count = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOffset = tail.readUInt32LE(e + 16);
    if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('zip64 not supported');
    if (cdOffset + cdSize > size) throw new Error('central directory outside file');
    const cd = Buffer.alloc(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdOffset);
    const names = new Set();
    for (let o = 0, k = 0; k < count; k++) {
      if (cd.readUInt32LE(o) !== 0x02014b50) throw new Error('bad central directory');
      const nl = cd.readUInt16LE(o + 28), xl = cd.readUInt16LE(o + 30), cl = cd.readUInt16LE(o + 32);
      const name = cd.toString('utf8', o + 46, o + 46 + nl).replace(/\\/g, '/').replace(/^\/+/, '');
      if (name && !name.endsWith('/')) names.add(name);
      o += 46 + nl + xl + cl;
    }
    return [...names];
  } finally {
    fs.closeSync(fd);
  }
}

function walk(dir) {
  const out = [], stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) stack.push(p); else if (e.isFile()) out.push(p);
    }
  }
  return out;
}

function isHashFs(file) {
  const fd = fs.openSync(file, 'r');
  try { const h = Buffer.alloc(4); fs.readSync(fd, h, 0, 4, 0); return h.toString('latin1') === 'SCS#'; } finally { fs.closeSync(fd); }
}

function listFiles(target) {
  try {
    if (fs.statSync(target).isDirectory()) return { files: walk(target) };
    if (isHashFs(target)) return require('./hashfs').listHashFs(target);
    return { files: zipNames(target) };
  } catch {
    return { unreadable: 'Damaged or unsupported mod file' };
  }
}

module.exports = { listFiles };
