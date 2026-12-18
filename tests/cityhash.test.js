'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cityHash64 } = require('../lib/cityhash');
const { cityHash64Short } = require('../lib/hashfs');

test('empty input is k2', () => assert.equal(cityHash64(Buffer.alloc(0)), 0x9ae16a3b2f90404fn));

test('matches the verified short hash for 9..16 bytes', () => {
  for (const s of ['manifests', 'manifest.sii', 'mod_icon.jpg', 'def/city.sii', '0123456789abcdef'])
    assert.equal(cityHash64(Buffer.from(s)), cityHash64Short(Buffer.from(s)), s);
});

test('handles every length branch', () => {
  for (const n of [1, 3, 7, 17, 32, 33, 64, 65, 200]) {
    const h = cityHash64(Buffer.alloc(n, 0x61));
    assert.equal(typeof h, 'bigint');
    assert.ok(h >= 0n && h < (1n << 64n));
  }
});
