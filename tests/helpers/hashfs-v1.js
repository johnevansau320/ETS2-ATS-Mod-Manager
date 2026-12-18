'use strict';
// Writes a minimal HashFS v1 archive for tests: { 'dir/file.sii': Buffer }, directory listings generated.
const fs = require('fs'), os = require('os'), path = require('path');
const { cityHash64 } = require('../../lib/cityhash');

// hidden: extra file entries present in the index but not named in any directory listing (as lockers do).
function writeV1(files, { omitRoot = false, hidden = {} } = {}) {
  const dirs = new Map([['', new Set()]]);
  for (const p of Object.keys(files)) {
    const parts = p.split('/');
    for (let i = 0; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/'), isDir = i < parts.length - 1;
      if (!dirs.has(parent)) dirs.set(parent, new Set());
      dirs.get(parent).add(isDir ? `*${parts[i]}` : parts[i]);
      if (isDir && !dirs.has(parts.slice(0, i + 1).join('/'))) dirs.set(parts.slice(0, i + 1).join('/'), new Set());
    }
  }
  const entries = [];
  for (const [p, data] of Object.entries({ ...files, ...hidden })) entries.push({ p, data, dir: false });
  for (const [p, kids] of dirs) if (!(omitRoot && p === '')) entries.push({ p, data: Buffer.from([...kids].join('\n')), dir: true });
  const header = Buffer.alloc(64);
  header.write('SCS#', 0, 'latin1'); header.writeUInt16LE(1, 4); header.write('CITY', 8, 'latin1');
  let offset = header.length;
  const blobs = entries.map((e) => { const o = offset; offset += e.data.length; return { ...e, o }; });
  const table = Buffer.alloc(32 * blobs.length);
  blobs.forEach((e, i) => {
    table.writeBigUInt64LE(cityHash64(Buffer.from(e.p)), i * 32);
    table.writeBigUInt64LE(BigInt(e.o), i * 32 + 8);
    table.writeUInt32LE(e.dir ? 1 : 0, i * 32 + 16);
    table.writeUInt32LE(e.data.length, i * 32 + 24);
    table.writeUInt32LE(e.data.length, i * 32 + 28);
  });
  header.writeUInt32LE(blobs.length, 12); header.writeUInt32LE(offset, 16);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tmm-v1-')), 'mod.scs');
  fs.writeFileSync(file, Buffer.concat([header, ...blobs.map((e) => e.data), table]));
  return file;
}

module.exports = { writeV1 };
