'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseActiveMods, writeActiveMods, unescapeSii } = require('../lib/sii');

const PROFILE = 'SiiNunit\r\n{\r\nuser_profile : _nameless.1 {\r\n profile_name: "Demo"\r\n active_mods: 1\r\n'
  + ' active_mods[0]: "mod_workshop_package.00000001|Allan\\xe2\\x80\\x99s America \\"16K\\""\r\n}\r\n}';

test('\\x byte codes in names decode as UTF-8', () => {
  assert.equal(parseActiveMods(PROFILE)[0].name, 'Allan\u2019s America "16K"');
  assert.equal(unescapeSii('Caf\\xc3\\xa9'), 'Caf\u00e9');
});
test('saving writes non-ASCII back as \\x byte codes, as the game does', () => {
  const out = writeActiveMods(PROFILE, parseActiveMods(PROFILE));
  assert.match(out, /active_mods\[0\]: "mod_workshop_package\.00000001\|Allan\\xe2\\x80\\x99s America \\"16K\\""/);
  assert.deepEqual(parseActiveMods(out), parseActiveMods(PROFILE));
});
test('manifest names decode too', () => {
  const { manifestInfo } = require('../lib/scan');
  assert.equal(manifestInfo(Buffer.from('display_name: "Allan\\xe2\\x80\\x99s Map"\n')).name, 'Allan\u2019s Map');
});
test('names damaged by earlier saves (doubled backslashes) are repaired', () => {
  assert.equal(unescapeSii('Allan\\\\xe2\\\\x80\\\\x99s'), 'Allan\u2019s');
  assert.equal(unescapeSii('C:\\\\x1'), 'C:\\x1');   // not a byte code: left alone
});
