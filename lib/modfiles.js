'use strict';
// Per-mod file sets for the order check: the universal package plus the version package the game will load,
// lower-cased, without metadata files. File lists are cached on disk by path + size + modified time.
const fs = require('fs');
const path = require('path');
const { listFiles } = require('./filelist');
const { matches } = require('./compat');

// Size and newest modified time; for a folder, the file count and the newest time found while walking.
function stamp(target) {
  const st = fs.statSync(target);
  if (!st.isDirectory()) return { size: st.size, mtimeMs: st.mtimeMs };
  let size = 0, mtimeMs = st.mtimeMs;
  const stack = [target];
  while (stack.length) {
    const dir = stack.pop();
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name), s = fs.statSync(p);
      if (s.mtimeMs > mtimeMs) mtimeMs = s.mtimeMs;
      if (e.isDirectory()) stack.push(p); else size++;
    }
  }
  return { size, mtimeMs };
}

class FileListCache {
  constructor(jsonPath, lister = listFiles) {
    this.jsonPath = jsonPath;
    this.lister = lister;
    try { this.data = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch { this.data = {}; }
  }

  get(target) {
    let s;
    try { s = stamp(target); } catch { return { unreadable: 'Mod file not found' }; }
    const hit = this.data[target];
    if (hit && hit.size === s.size && hit.mtimeMs === s.mtimeMs) return hit.files ? { files: hit.files } : { unreadable: hit.unreadable };
    const r = this.lister(target);
    this.data[target] = { ...s, ...r };
    return r;
  }

  save() {
    for (const k of Object.keys(this.data)) if (!fs.existsSync(k)) delete this.data[k];
    fs.mkdirSync(path.dirname(this.jsonPath), { recursive: true });
    fs.writeFileSync(this.jsonPath, JSON.stringify(this.data));
  }
}

const ALWAYS_SKIP = new Set(['manifest.sii', 'versions.sii']);

function versionPackage(mod, gameVersion) {
  if (!gameVersion || !mod.versions?.length) return null;
  const v = mod.versions.find((p) => p.compat.some((c) => matches(c, gameVersion)));
  if (!v) return null;
  const dir = path.dirname(mod.file);
  return [`${v.package}.scs`, `${v.package}.zip`, v.package].map((n) => path.join(dir, n)).find((p) => fs.existsSync(p)) || null;
}

function modFileSet(mod, gameVersion, cache) {
  const main = cache.get(mod.file);
  if (main.unreadable) return { unreadable: main.unreadable };
  const lists = [main.files];
  const pkg = versionPackage(mod, gameVersion);
  if (pkg) {
    const r = cache.get(pkg);
    if (r.unreadable) return { unreadable: r.unreadable };   // judging only the universal part could look like "no effect"
    lists.push(r.files);
  }
  const desc = mod.descriptionFile ? mod.descriptionFile.toLowerCase().replace(/\\/g, '/').replace(/^\/+/, '') : null;
  const files = new Set();
  for (const list of lists) for (const f of list) {
    const p = f.toLowerCase();
    if (ALWAYS_SKIP.has(p) || p === desc || /^mod_icon\.[a-z]+$/.test(p)) continue;
    files.add(p);
  }
  return { files };
}

module.exports = { FileListCache, modFileSet };
