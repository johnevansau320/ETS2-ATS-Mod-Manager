// Reading / writing SCS profile.sii files (plain text or "ScsC" encrypted).
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');

const KEY = Buffer.from([
  0x2a, 0x5f, 0xcb, 0x17, 0x91, 0xd2, 0x2f, 0xb6, 0x02, 0x45, 0xb3, 0xd8, 0x36, 0x9e, 0xd0, 0xb2,
  0xc2, 0x73, 0x71, 0x56, 0x3f, 0xbf, 0x1f, 0x3c, 0x9e, 0xdf, 0x6b, 0x11, 0x82, 0x5a, 0x5d, 0x0a,
]);

function readSii(file) {
  const b = fs.readFileSync(file);
  const sig = b.slice(0, 4).toString('latin1');
  if (sig === 'ScsC') {
    const iv = b.slice(36, 52);
    const d = crypto.createDecipheriv('aes-256-cbc', KEY, iv);
    d.setAutoPadding(false);
    const enc = b.slice(56);
    const dec = Buffer.concat([d.update(enc.slice(0, enc.length - (enc.length % 16))), d.final()]);
    return zlib.inflateSync(dec).toString('utf8');
  }
  if (sig.startsWith('3nK')) {
    throw new Error('This profile uses the binary "3nK" format. Set g_save_format "2" in config.cfg and re-save in game.');
  }
  return b.toString('utf8').replace(/^\uFEFF/, '');
}

// SII strings escape quotes and backslashes, and write non-ASCII text as UTF-8 byte codes (\xe2\x80\x99 for ’).
function unescapeSii(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    const hex = s[i] === '\\' && s[i + 1] === 'x' && /^[0-9a-fA-F]{2}$/.test(s.slice(i + 2, i + 4)) ? s.slice(i + 2, i + 4) : null;
    if (hex) { bytes.push(parseInt(hex, 16)); i += 3; }
    else if (s[i] === '\\' && (s[i + 1] === '"' || s[i + 1] === '\\')) { bytes.push(s.charCodeAt(++i)); }
    else bytes.push(...Buffer.from(s[i] + ((s.charCodeAt(i) & 0xfc00) === 0xd800 ? s[++i] : ''), 'utf8'));
  }
  const out = Buffer.from(bytes).toString('utf8');
  // Earlier versions of this app saved byte codes with doubled backslashes (Allan\\\\xe2…),
  // which read back as the literal text Allan\\xe2…. Decode those runs once more when they form valid UTF-8.
  return out.replace(/(?:\\x[0-9a-fA-F]{2})+/g, (run) => {
    const b = Buffer.from(run.split('\\x').slice(1).map((h) => parseInt(h, 16)));
    const t = b.toString('utf8');
    return b.every((x) => x >= 0x80) && !t.includes('\uFFFD') ? t : run;
  });
}
const escapeSii = (s) => [...Buffer.from(s, 'utf8')].map((b) => (b > 0x7e || b < 0x20 ? '\\x' + b.toString(16).padStart(2, '0')
  : b === 0x22 || b === 0x5c ? '\\' + String.fromCharCode(b) : String.fromCharCode(b))).join('');

// Returns [{ id, name }] in FILE order (index 0 first).
function parseActiveMods(text) {
  const out = [];
  const re = /^\s*active_mods\[(\d+)\]:\s*"((?:[^"\\]|\\.)*)"/gm;
  let m;
  while ((m = re.exec(text))) {
    const raw = unescapeSii(m[2]);
    const bar = raw.indexOf('|');
    out[Number(m[1])] = bar < 0 ? { id: raw, name: raw } : { id: raw.slice(0, bar), name: raw.slice(bar + 1) };
  }
  return out.filter(Boolean);
}

function parseProfileName(text) {
  const m = /^\s*profile_name:\s*"((?:[^"\\]|\\.)*)"/m.exec(text);
  return m ? unescapeSii(m[1]) : null;
}

// Replaces the active_mods block; always writes plain-text SII (the game reads it fine).
function writeActiveMods(text, mods) {
  const lines = text.split(/\r?\n/).filter((l) => !/^\s*active_mods(\[\d+\])?:/.test(l));
  const block = [` active_mods: ${mods.length}`, ...mods.map((m, i) => ` active_mods[${i}]: "${escapeSii(m.id + '|' + m.name)}"`)];
  let at = lines.findIndex((l) => /^\s*profile_name:/.test(l));
  if (at < 0) at = lines.findIndex((l) => /^\s*\w+\s*:\s*\w+\s*\{/.test(l));
  lines.splice(at + 1, 0, ...block);
  return lines.join('\r\n');
}

module.exports = { readSii, parseActiveMods, parseProfileName, writeActiveMods, unescapeSii };
