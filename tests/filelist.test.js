'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const AdmZip = require('adm-zip');
const { listFiles } = require('../lib/filelist');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tmm-'));

test('folder lists nested files with forward slashes', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'def'));
  fs.writeFileSync(path.join(dir, 'def', 'x.sii'), 'a');
  fs.writeFileSync(path.join(dir, 'manifest.sii'), 'a');
  assert.deepEqual(listFiles(dir).files.sort(), ['def/x.sii', 'manifest.sii']);
});

test('zip lists entries, not directories', () => {
  const zip = new AdmZip();
  zip.addFile('def/', Buffer.alloc(0));
  zip.addFile('def/x.sii', Buffer.from('a'));
  zip.addFile('sound/a.bank', Buffer.from('b'));
  const p = path.join(tmp(), 'm.zip');
  zip.writeZip(p);
  assert.deepEqual(listFiles(p).files.sort(), ['def/x.sii', 'sound/a.bank']);
});

test('damaged file is unreadable', () => {
  const p = path.join(tmp(), 'bad.scs');
  fs.writeFileSync(p, Buffer.from(Array.from({ length: 100 }, (_, i) => (i * 37) & 255)));
  assert.ok(listFiles(p).unreadable);
});

test('zip with a duplicate entry name still lists', () => {
  const zip = new AdmZip();
  zip.addFile('map/', Buffer.alloc(0));
  zip.addFile('mbp/', Buffer.alloc(0));
  zip.addFile('map/a.mbd', Buffer.from('a'));
  const buf = Buffer.from(zip.toBuffer().toString('latin1').split('mbp/').join('map/'), 'latin1');
  const p = path.join(tmp(), 'dup.scs');
  fs.writeFileSync(p, buf);
  assert.deepEqual(listFiles(p).files, ['map/a.mbd']);
});

test('zip end record pointing past the file is unreadable without allocating', () => {
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(0x50000000, 12); eocd.writeUInt32LE(0, 16);
  const p = path.join(tmp(), 'trunc.zip');
  fs.writeFileSync(p, Buffer.concat([Buffer.from('PK\x03\x04junk'), eocd]));
  const t = Date.now();
  assert.ok(listFiles(p).unreadable);
  assert.ok(Date.now() - t < 200, `${Date.now() - t} ms`);
});
