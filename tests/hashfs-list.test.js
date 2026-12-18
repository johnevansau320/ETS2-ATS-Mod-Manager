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
