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
