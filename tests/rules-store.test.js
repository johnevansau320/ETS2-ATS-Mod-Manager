'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readRules, writeRules } = require('../lib/settings');

test('no rules yet reads as an empty list', () => assert.deepEqual(readRules({}, 'ats'), []));

test('writeRules keeps other settings and other games', () => {
  const before = { folders: { ats: ['D:/x'] }, orderRules: { ets2: [['p', 'q']] } };
  const after = writeRules(before, 'ats', [['a', 'b']]);
  assert.deepEqual(after, { folders: { ats: ['D:/x'] }, orderRules: { ets2: [['p', 'q']], ats: [['a', 'b']] } });
  assert.deepEqual(before.orderRules, { ets2: [['p', 'q']] });
  assert.deepEqual(readRules(after, 'ats'), [['a', 'b']]);
});

test('malformed rules are dropped on read', () => {
  assert.deepEqual(readRules({ orderRules: { ats: [['a', 'b'], ['a'], 'x', ['c', 'c'], ['d', 'e']] } }, 'ats'), [['a', 'b'], ['d', 'e']]);
});
