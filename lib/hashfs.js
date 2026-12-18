// Minimal HashFS (SCS#) reader: pulls a single file out of a mod archive by path.
// Supports v1 (directory table at start_offset) and v2 (compressed entry + metadata tables).
const fs = require('fs');
const zlib = require('zlib');
const { cityHash64 } = require('./cityhash');

const M = (1n << 64n) - 1n;
const K2 = 0x9ae16a3b2f90404fn, KMUL = 0x9ddfea08eb382d69n;
const rot = (v, s) => (((v >> BigInt(s)) | (v << BigInt(64 - s))) & M);

function hashLen16(u, v, mul = KMUL) {
  let a = ((u ^ v) * mul) & M; a ^= a >> 47n;
  let b = ((v ^ a) * mul) & M; b ^= b >> 47n;
  return (b * mul) & M;
}

// CityHash64 (v1.0.3, the variant SCS uses) for inputs of 8..16 bytes: enough for "manifest.sii" and
// "mod_icon.jpg"; other lengths unsupported. Verified against real archives (see manifest lookups).
function cityHash64Short(buf) {
  const len = buf.length;
  if (len < 8 || len > 16) throw new Error('unsupported length');
  const a = buf.readBigUInt64LE(0), b = buf.readBigUInt64LE(len - 8), L = BigInt(len);
  const v = (b + L) & M;
  const r = ((v >> L) | (v << (64n - L))) & M;
  return hashLen16(a, r) ^ b;
}

function readAt(fd, pos, len) {
  const b = Buffer.alloc(len);
  fs.readSync(fd, b, 0, len, pos);
  return b;
}

function inflateMaybe(buf, compressed) {
  if (!compressed) return buf;
  return zlib.inflateSync(buf);
}

// Returns Buffer for the requested path, or null if absent/unsupported.
function readFileFromHashFs(file, relPath, maxSize = 2 * 1024 * 1024) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = readAt(fd, 0, 64);
    if (head.toString('latin1', 0, 4) !== 'SCS#') return null;
    const version = head.readUInt16LE(4);
    if (head.toString('latin1', 8, 12) !== 'CITY') return null;
    const target = cityHash64(Buffer.from(relPath, 'utf8'));

    if (version === 2) {
      const entryCount = head.readUInt32LE(12), entryLen = head.readUInt32LE(16), metaLen = head.readUInt32LE(24);
      const entryStart = Number(head.readBigUInt64LE(28)), metaStart = Number(head.readBigUInt64LE(36));
      const entries = zlib.inflateSync(readAt(fd, entryStart, entryLen));
      let metaIndex = -1;
      for (let i = 0; i < entryCount; i++) {
        if (entries.readBigUInt64LE(i * 16) === target) { metaIndex = entries.readUInt32LE(i * 16 + 8); break; }
      }
      if (metaIndex < 0) return null;
      const meta = zlib.inflateSync(readAt(fd, metaStart, metaLen));
      const hdr = meta.readUInt32LE(metaIndex * 4);
      if (hdr >>> 24 !== 0x80) return null;                         // plain file data only
      const w1 = meta.readUInt32LE(metaIndex * 4 + 4), w2 = meta.readUInt32LE(metaIndex * 4 + 8), w4 = meta.readUInt32LE(metaIndex * 4 + 16);
      const csize = w1 & 0x0fffffff, size = w2 & 0x0fffffff, compressed = (w1 >>> 28) !== 0;
      if (size > maxSize) return null;
      return inflateMaybe(readAt(fd, w4 * 16, csize), compressed);
    }

    if (version === 1) {
      const entryCount = head.readUInt32LE(12), start = head.readUInt32LE(16);
      const table = readAt(fd, start, entryCount * 32);
      for (let i = 0; i < entryCount; i++) {
        if (table.readBigUInt64LE(i * 32) !== target) continue;
        const offset = Number(table.readBigUInt64LE(i * 32 + 8)), flags = table.readUInt32LE(i * 32 + 16);
        const size = table.readUInt32LE(i * 32 + 24), csize = table.readUInt32LE(i * 32 + 28);
        if (flags & 1 || size > maxSize) return null;               // directory
        return inflateMaybe(readAt(fd, offset, csize), (flags & 2) !== 0);
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

// Opens an archive's index: Map(hash -> { dir, read() }) for v1 and v2. Caller closes fd.
function openIndex(fd) {
  const head = readAt(fd, 0, 64);
  if (head.toString('latin1', 0, 4) !== 'SCS#' || head.toString('latin1', 8, 12) !== 'CITY') throw new Error('not HashFS');
  const version = head.readUInt16LE(4), index = new Map(), size = fs.fstatSync(fd).size;
  // Damaged headers can claim gigabyte tables: check every range against the file before allocating.
  const within = (pos, len) => { if (!(pos >= 0 && len >= 0 && pos + len <= size)) throw new Error('range outside file'); };
  if (version === 2) {
    const entryCount = head.readUInt32LE(12), entryLen = head.readUInt32LE(16), metaLen = head.readUInt32LE(24);
    const entryStart = Number(head.readBigUInt64LE(28)), metaStart = Number(head.readBigUInt64LE(36));
    within(entryStart, entryLen); within(metaStart, metaLen);
    const entries = zlib.inflateSync(readAt(fd, entryStart, entryLen));
    const meta = zlib.inflateSync(readAt(fd, metaStart, metaLen));
    if (entries.length < entryCount * 16) throw new Error('entry table too short');
    for (let i = 0; i < entryCount; i++) {
      const mi = entries.readUInt32LE(i * 16 + 8), dir = (entries.readUInt16LE(i * 16 + 14) & 1) !== 0;
      index.set(entries.readBigUInt64LE(i * 16), { dir, read: () => {
        const w1 = meta.readUInt32LE(mi * 4 + 4), w4 = meta.readUInt32LE(mi * 4 + 16);
        within(w4 * 16, w1 & 0x0fffffff);
        return inflateMaybe(readAt(fd, w4 * 16, w1 & 0x0fffffff), (w1 >>> 28) !== 0);
      } });
    }
  } else if (version === 1) {
    const entryCount = head.readUInt32LE(12), start = head.readUInt32LE(16);
    within(start, entryCount * 32);
    const table = readAt(fd, start, entryCount * 32);
    for (let i = 0; i < entryCount; i++) {
      const o = i * 32, offset = Number(table.readBigUInt64LE(o + 8)), flags = table.readUInt32LE(o + 16), csize = table.readUInt32LE(o + 28);
      index.set(table.readBigUInt64LE(o), { dir: (flags & 1) !== 0, read: () => { within(offset, csize); return inflateMaybe(readAt(fd, offset, csize), (flags & 2) !== 0); } });
    }
  } else throw new Error('unsupported HashFS version');
  return { version, index };
}

// v1: text, one name per line, subdirectories start with '*'. v2: count u32, count u8 lengths, names; subdirectories start with '/'.
function dirNames(version, data) {
  if (version === 1) return data.toString('utf8').split('\n').map((l) => l.replace(/\r$/, '')).filter(Boolean)
    .map((l) => (l[0] === '*' ? { name: l.slice(1), dir: true } : { name: l, dir: false }));
  const count = data.readUInt32LE(0), out = [];
  if (4 + count > data.length) throw new Error('directory listing too short');
  let o = 4 + count;
  for (let k = 0; k < count; k++) {
    const n = data.toString('utf8', o, o + data[4 + k]); o += data[4 + k];
    out.push(n[0] === '/' ? { name: n.slice(1), dir: true } : { name: n, dir: false });
  }
  return out;
}

const LOCKED = 'Locked mod: its file names are hidden';
// Complete archives list every entry, or all but a handful; lockers can leave most of them out of the listings.
const mostlyHidden = (total, listed) => total - listed > Math.max(5, total * 0.1);

// Lists every file by walking the directory entries from the root (path ""). Missing directories mean the
// names are hidden on purpose, so the mod is reported unreadable rather than empty.
function listHashFs(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { version, index } = openIndex(fd);
    const files = [], seen = new Set(), stack = [''];
    while (stack.length) {
      const dir = stack.pop();
      if (seen.has(dir)) continue;
      seen.add(dir);
      const e = index.get(cityHash64(Buffer.from(dir, 'utf8')));
      if (!e || !e.dir) return { unreadable: LOCKED };
      for (const c of dirNames(version, e.read())) {
        const p = dir ? `${dir}/${c.name}` : c.name;
        if (c.dir) stack.push(p); else files.push(p);
      }
    }
    if (mostlyHidden(index.size, files.length + seen.size)) return { unreadable: LOCKED };
    return { files };
  } catch {
    return { unreadable: LOCKED };
  } finally {
    fs.closeSync(fd);
  }
}

// True when the archive has an entry (file or directory) for this path.
function hashFsHas(file, relPath) {
  const fd = fs.openSync(file, 'r');
  try { return openIndex(fd).index.has(cityHash64(Buffer.from(relPath, 'utf8'))); } catch { return false; } finally { fs.closeSync(fd); }
}

module.exports = { readFileFromHashFs, cityHash64Short, listHashFs, hashFsHas };
