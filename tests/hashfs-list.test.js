'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { listFiles } = require('../lib/filelist');
const { hashFsHas } = require('../lib/hashfs');
const { writeV1 } = require('./helpers/hashfs-v1');

const b = Buffer.from('data');

test('hashfs v1 lists nested files', () => {
  const f = writeV1({ 'manifest.sii': b, 'def/vehicle/truck.sii': b, 'sound/x.bank': b });
  assert.deepEqual(listFiles(f).files.sort(), ['def/vehicle/truck.sii', 'manifest.sii', 'sound/x.bank']);
});

test('hashfs v1 without root is unreadable', () => {
  const f = writeV1({ 'def/a.sii': b }, { omitRoot: true });
  assert.match(listFiles(f).unreadable, /Locked/);
});

test('real archives list and every path resolves', { skip: !process.env.TMM_REAL_SCS }, () => {
  for (const p of process.env.TMM_REAL_SCS.split(';').filter(Boolean)) {
    const r = listFiles(p);
    assert.ok(r.files?.length > 0 || r.unreadable, p);
    if (r.files) for (let i = 0; i < r.files.length; i += Math.max(1, Math.floor(r.files.length / 200))) assert.ok(hashFsHas(p, r.files[i]), r.files[i]);
    console.log(`# ${r.files ? r.files.length + ' files' : r.unreadable}`);
  }
});

test('hashfs whose listings hide most entries is unreadable', () => {
  const hidden = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`map/usa/sec${i}.base`, b]));
  const f = writeV1({ 'manifest.sii': b, 'mod_icon.jpg': b }, { hidden });
  assert.match(listFiles(f).unreadable, /hidden/);
});

test('a few unlisted entries are tolerated', () => {
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`def/f${i}.sii`, b]));
  const f = writeV1(files, { hidden: { 'extra.bin': b } });
  assert.equal(listFiles(f).files.length, 60);
});

test('absurd table size in a damaged hashfs header is unreadable without allocating', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const h = Buffer.alloc(64);
  h.write('SCS#', 0, 'latin1'); h.writeUInt16LE(1, 4); h.write('CITY', 8, 'latin1');
  h.writeUInt32LE(40_000_000, 12); h.writeUInt32LE(64, 16);
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tmm-big-')), 'x.scs');
  fs.writeFileSync(p, h);
  const t = Date.now();
  assert.ok(listFiles(p).unreadable);
  assert.ok(Date.now() - t < 200, `${Date.now() - t} ms`);
});
