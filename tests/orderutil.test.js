'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { moveAbove, tagsHtml, isProblem } = require('../renderer/orderutil');

const L = (...ids) => ids.map((id) => ({ id, name: id.toUpperCase() }));
const ids = (a) => a.map((m) => m.id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

test('moveAbove places the mod directly above the target', () =>
  assert.deepEqual(ids(moveAbove(L('a', 'b', 'c'), 'c', 'b')), ['a', 'c', 'b']));

test('moveAbove leaves an already-above mod alone', () =>
  assert.deepEqual(ids(moveAbove(L('c', 'a', 'b'), 'c', 'b')), ['c', 'a', 'b']));

test('moveAbove with an unknown id returns an unchanged copy', () => {
  const a = L('a', 'b');
  const r = moveAbove(a, 'x', 'a');
  assert.deepEqual(ids(r), ['a', 'b']);
  assert.notEqual(r, a);
});

test('tagsHtml escapes and lists paths', () => {
  const h = tagsHtml([{ kind: 'overrides', text: 'Overrides 12 files of <X>', others: ['x'], paths: ['def/a.sii'], more: 11 }], esc);
  assert.match(h, /class="tag OVR"/);
  assert.match(h, /&lt;X&gt;/);
  assert.match(h, /def\/a\.sii/);
  assert.match(h, /and 11 more/);
});

test('tagsHtml shows one tag per kind, most serious first', () => {
  const h = tagsHtml([
    { kind: 'move', text: 'Probably belongs above Big', others: ['big'], paths: [], more: 0, moveAbove: 'big' },
    { kind: 'overrides', text: 'Overrides 1 file of A', others: ['a'], paths: ['x'], more: 0 },
    { kind: 'overrides', text: 'Overrides 2 files of B', others: ['b'], paths: ['y', 'z'], more: 0 },
  ], esc);
  assert.equal((h.match(/class="tag OVR"/g) || []).length, 1);
  assert.match(h, /Overrides 1 file of A[\s\S]*Overrides 2 files of B/);
  assert.ok(h.indexOf('tag MOVE') < h.indexOf('tag OVR'));
  assert.match(h, /data-move-above="big"/);
});

test('labels for every kind', () => {
  const k = (kind) => tagsHtml([{ kind, text: 't', others: [], paths: [], more: 0 }], esc);
  assert.match(k('noeffect'), /NO EFFECT/);
  assert.match(k('move'), /MOVE\?/);
  assert.match(k('overrides'), /OVERRIDES/);
  assert.match(k('unreadable'), /CAN'T CHECK/);
});

test('isProblem ignores plain overrides', () => {
  assert.equal(isProblem([{ kind: 'overrides' }]), false);
  assert.equal(isProblem(undefined), false);
  for (const kind of ['noeffect', 'move', 'unreadable']) assert.equal(isProblem([{ kind: 'overrides' }, { kind }]), true);
});
