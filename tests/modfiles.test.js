'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const AdmZip = require('adm-zip');
const { FileListCache, modFileSet } = require('../lib/modfiles');
const { listFiles } = require('../lib/filelist');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tmm-mf-'));
function zipAt(p, names) {
  const z = new AdmZip();
  for (const n of names) z.addFile(n, Buffer.from(n));
  z.writeZip(p);
  return p;
}
const newCache = (dir, lister) => new FileListCache(path.join(dir, 'filelists.json'), lister);

test('exclusions and lower-casing', () => {
  const d = tmp(), m = path.join(d, 'mod');
  fs.mkdirSync(path.join(m, 'DEF'), { recursive: true });
  for (const f of ['Manifest.sii', 'mod_icon.jpg', 'desc.txt', 'versions.sii', 'DEF/A.sii']) fs.writeFileSync(path.join(m, f), 'x');
  const r = modFileSet({ file: m, descriptionFile: 'desc.txt' }, null, newCache(d));
  assert.deepEqual([...r.files], ['def/a.sii']);
});

function workshopItem() {
  const d = tmp();
  zipAt(path.join(d, 'universal.zip'), ['manifest.sii', 'def/a.sii']);
  zipAt(path.join(d, '161_content.zip'), ['def/b.sii']);
  return { d, mod: { file: path.join(d, 'universal.zip'), versions: [{ package: '161_content', compat: ['1.61.*'] }] } };
}

test('version package merges into its mod', () => {
  const { d, mod } = workshopItem();
  assert.deepEqual([...modFileSet(mod, '1.61.2', newCache(d)).files].sort(), ['def/a.sii', 'def/b.sii']);
  assert.deepEqual([...modFileSet(mod, '1.58.0', newCache(d)).files], ['def/a.sii']);
});

test('unknown game version reads universal only', () => {
  const { d, mod } = workshopItem();
  assert.deepEqual([...modFileSet(mod, null, newCache(d)).files], ['def/a.sii']);
});

test('unreadable universal makes the mod unreadable', () => {
  const d = tmp(), p = path.join(d, 'bad.scs');
  fs.writeFileSync(p, 'not an archive at all');
  assert.ok(modFileSet({ file: p }, null, newCache(d)).unreadable);
});

test('cache invalidates on size or mtime change', () => {
  const d = tmp(), p = zipAt(path.join(d, 'm.zip'), ['def/a.sii']), cache = newCache(d);
  assert.equal(modFileSet({ file: p }, null, cache).files.size, 1);
  zipAt(p, ['def/a.sii', 'def/b.sii']);
  fs.utimesSync(p, new Date(), new Date(Date.now() + 5000));
  assert.equal(modFileSet({ file: p }, null, cache).files.size, 2);
});

test('cache survives save and reload without re-listing', () => {
  const d = tmp(), p = zipAt(path.join(d, 'm.zip'), ['def/a.sii']);
  let calls = 0;
  const counting = (t) => { calls++; return listFiles(t); };
  const c1 = newCache(d, counting);
  c1.get(p); c1.save();
  assert.equal(calls, 1);
  const c2 = newCache(d, counting);
  assert.deepEqual(c2.get(p).files, ['def/a.sii']);
  assert.equal(calls, 1);
});

test('save drops entries for files that no longer exist', () => {
  const d = tmp(), p = zipAt(path.join(d, 'gone.zip'), ['a.sii']), c = newCache(d);
  c.get(p); fs.unlinkSync(p); c.save();
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(d, 'filelists.json'), 'utf8'))), []);
});

test('a locked version package makes the whole mod unreadable', () => {
  const { d, mod } = workshopItem();
  fs.writeFileSync(path.join(d, '161_content.zip'), 'not an archive at all');
  assert.ok(modFileSet(mod, '1.61.2', newCache(d)).unreadable);
});
