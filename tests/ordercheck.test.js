'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkOrder, isPatch } = require('../lib/ordercheck');

const S = (...p) => ({ files: new Set(p) });
const NAMES = new Map([['a', 'A'], ['b', 'B'], ['c', 'C'], ['big', 'Big'], ['big_fix', 'Big Fix'], ['l', 'Locked'], ['e', 'Empty']]);
const run = (active, sets, rules = []) => checkOrder(active, new Map(Object.entries(sets)), rules, NAMES);
const pick = (list, kind) => {
  const f = (list || []).find((x) => x.kind === kind);
  return f && { text: f.text, moveAbove: f.moveAbove };
};

test('higher mod overrides lower', () => {
  const { findings: f } = run(['a', 'b'], { a: S('x', 'y'), b: S('x', 'z') });
  assert.equal(f.get('a')[0].text, 'Overrides 1 file of B');
  assert.deepEqual(f.get('a')[0].paths, ['x']);
  assert.equal(f.get('b'), undefined);
});

test('override count is plural above one', () => {
  const { findings: f } = run(['a', 'b'], { a: S('x', 'y'), b: S('x', 'y', 'z') });
  assert.equal(f.get('a')[0].text, 'Overrides 2 files of B');
});

test('fully covered mod has no effect', () => {
  const { findings: f } = run(['a', 'c', 'b'], { a: S('x'), c: S('y'), b: S('x', 'y') });
  assert.equal(f.get('b')[0].kind, 'noeffect');
  assert.equal(f.get('b')[0].text, 'Has no effect: fully covered by A and 1 other');
  assert.deepEqual(f.get('b')[0].others, ['a', 'c']);
});

test('fully covered by a single mod names just that mod', () => {
  const { findings: f } = run(['a', 'b'], { a: S('x', 'y'), b: S('x') });
  assert.equal(pick(f.get('b'), 'noeffect').text, 'Has no effect: fully covered by A');
});

test('patch below its target is flagged', () => {
  const { findings: f } = run(['big', 'big_fix'], { big: S('x'), big_fix: S('x') });
  assert.deepEqual(pick(f.get('big_fix'), 'move'), { text: 'Probably belongs above Big', moveAbove: 'big' });
});

test('patch is moved above the lowest mod it changes', () => {
  const { findings: f } = run(['a', 'big', 'big_fix'], { a: S('x'), big: S('y'), big_fix: S('x', 'y', 'z') });
  assert.equal(pick(f.get('big_fix'), 'move').moveAbove, 'big');
});

test('patch already above is not flagged', () => {
  const { findings: f } = run(['big_fix', 'big'], { big: S('x'), big_fix: S('x') });
  assert.equal(pick(f.get('big_fix'), 'move'), undefined);
});

test('isPatch words', () => {
  for (const n of ['ProMods Fix', 'zz_promods_bc', 'Sound tweak', 'Add-on pack', 'promods_compatibility', 'Map PATCH v2'])
    assert.ok(isPatch(n, n), n);
  for (const n of ['Fixed Wheels', 'Prefix Trucks', 'Lizzy trailer'])
    assert.ok(!isPatch(n, n), n);
});

test('broken rule is flagged; satisfied rule is not', () => {
  const sets = { a: S('x'), b: S('y') };
  assert.deepEqual(pick(run(['b', 'a'], sets, [['a', 'b']]).findings.get('a'), 'move'),
    { text: 'Should be above B (your rule)', moveAbove: 'b' });
  assert.equal(run(['a', 'b'], sets, [['a', 'b']]).findings.get('a'), undefined);
});

test('rule wins over the patch guess on the same mod', () => {
  const { findings: f } = run(['a', 'big', 'big_fix'], { a: S('q'), big: S('x'), big_fix: S('x') }, [['big_fix', 'a']]);
  const moves = f.get('big_fix').filter((x) => x.kind === 'move');
  assert.equal(moves.length, 1);
  assert.equal(moves[0].moveAbove, 'a');
});

test('rule naming an uninstalled or inactive mod is ignored', () => {
  const { findings: f } = run(['b', 'a'], { a: S('x'), b: S('y') }, [['a', 'gone'], ['gone', 'b']]);
  assert.equal(f.size, 0);
});

test('unreadable mod gets only the grey tag', () => {
  const { findings: f } = run(['a', 'l'], { a: S('x'), l: { unreadable: 'Locked mod: its file names are hidden' } });
  assert.deepEqual(f.get('l').map((x) => [x.kind, x.text]), [['unreadable', 'Locked mod: its file names are hidden']]);
  assert.equal(f.get('a'), undefined);
});

test('missing and empty mods produce no findings', () => {
  const { findings: f } = run(['a', 'm', 'e'], { a: S('x'), e: S() });
  assert.equal(f.size, 0);
});

test('findings are sorted by severity', () => {
  const { findings: f } = run(['big', 'big_fix', 'c'], { big: S('x'), big_fix: S('x', 'y'), c: S('y', 'z') });
  assert.deepEqual(f.get('big_fix').map((x) => x.kind), ['move', 'overrides']);
});

test('summary counts', () => {
  const { summary } = run(['a', 'b', 'big', 'big_fix', 'l', 'm'],
    { a: S('x'), b: S('x'), big: S('y'), big_fix: S('y', 'z'), l: { unreadable: 'Locked mod: its file names are hidden' } });
  assert.deepEqual(summary, { checked: 5, noEffect: 1, outOfPlace: 1, unreadable: 1 });
});

test('hover paths cap at 10', () => {
  const p = Array.from({ length: 13 }, (_, i) => `def/f${i}.sii`);
  const o = run(['a', 'b'], { a: S(...p), b: S(...p, 'own') }).findings.get('a')[0];
  assert.equal(o.paths.length, 10);
  assert.equal(o.more, 3);
});

test('100 mods x 5000 paths check in under a second', () => {
  const active = [], sets = new Map();
  for (let m = 0; m < 100; m++) {
    const id = `m${m}`; active.push(id);
    sets.set(id, { files: new Set(Array.from({ length: 5000 }, (_, i) => `def/${(m * 2500 + i) % 60000}.sii`)) });
  }
  const t = Date.now();
  checkOrder(active, sets, [], new Map());
  const ms = Date.now() - t;
  assert.ok(ms < 1000, `${ms} ms`);
});
