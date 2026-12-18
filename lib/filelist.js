'use strict';
// Lists the files inside a mod: an unpacked folder, a ZIP-style archive or a HashFS ("SCS#") archive.
// Returns { files } (forward slashes, no leading slash, original case, no directories) or { unreadable }.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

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
    const files = new AdmZip(target).getEntries().filter((e) => !e.isDirectory).map((e) => e.entryName.replace(/\\/g, '/').replace(/^\/+/, ''));
    return { files };
  } catch {
    return { unreadable: 'Damaged or unsupported mod file' };
  }
}

module.exports = { listFiles };
