'use strict';
// CityHash64 v1.0.3 (Google), the variant SCS HashFS archives use for path look-ups. BigInt port, all lengths.
const M = (1n << 64n) - 1n;
const k0 = 0xc3a5c85c97cb3127n, k1 = 0xb492b66fbe98f273n, k2 = 0x9ae16a3b2f90404fn, k3 = 0xc949d7c7509e6557n;
const KMUL = 0x9ddfea08eb382d69n;

const add = (...v) => v.reduce((a, b) => (a + b) & M, 0n);
const mul = (a, b) => (a * b) & M;
const rot = (v, s) => (s === 0 ? v : ((v >> BigInt(s)) | (v << BigInt(64 - s))) & M);
const shiftMix = (v) => v ^ (v >> 47n);
function hashLen16(u, v) {
  let a = mul(u ^ v, KMUL); a ^= a >> 47n;
  let b = mul(v ^ a, KMUL); b ^= b >> 47n;
  return mul(b, KMUL);
}

function hashLen0to16(s, len) {
  if (len > 8) {
    const a = s.readBigUInt64LE(0), b = s.readBigUInt64LE(len - 8);
    return hashLen16(a, rot(add(b, BigInt(len)), len)) ^ b;
  }
  if (len >= 4) {
    const a = BigInt(s.readUInt32LE(0));
    return hashLen16(add(BigInt(len), (a << 3n) & M), BigInt(s.readUInt32LE(len - 4)));
  }
  if (len > 0) {
    const y = BigInt(s[0] + (s[len >> 1] << 8)), z = BigInt(len + (s[len - 1] << 2));
    return mul(shiftMix(mul(y, k2) ^ mul(z, k3)), k2);
  }
  return k2;
}

function hashLen17to32(s, len) {
  const f = (o) => s.readBigUInt64LE(o);
  const a = mul(f(0), k1), b = f(8), c = mul(f(len - 8), k2), d = mul(f(len - 16), k0);
  return hashLen16(add(rot((a - b) & M, 43), rot(c, 30), d), (add(a, rot(b ^ k3, 20), BigInt(len)) - c) & M);
}

function weak32(s, o, a, b) {
  const w = s.readBigUInt64LE(o), x = s.readBigUInt64LE(o + 8), y = s.readBigUInt64LE(o + 16), z = s.readBigUInt64LE(o + 24);
  a = add(a, w);
  b = rot(add(b, a, z), 21);
  const c = a;
  a = add(a, x, y);
  b = add(b, rot(a, 44));
  return [add(a, z), add(b, c)];
}

function hashLen33to64(s, len) {
  const f = (o) => s.readBigUInt64LE(o);
  let z = f(24), a = add(f(0), mul(add(BigInt(len), f(len - 16)), k0));
  let b = rot(add(a, z), 52), c = rot(a, 37);
  a = add(a, f(8)); c = add(c, rot(a, 7)); a = add(a, f(16));
  const vf = add(a, z), vs = add(b, rot(a, 31), c);
  a = add(f(16), f(len - 32)); z = f(len - 8);
  b = rot(add(a, z), 52); c = rot(a, 37);
  a = add(a, f(len - 24)); c = add(c, rot(a, 7)); a = add(a, f(len - 16));
  const wf = add(a, z), ws = add(b, rot(a, 31), c);
  const r = shiftMix(add(mul(add(vf, ws), k2), mul(add(wf, vs), k0)));
  return mul(shiftMix(add(mul(r, k0), vs)), k2);
}

function cityHash64(s) {
  const len = s.length;
  if (len <= 16) return hashLen0to16(s, len);
  if (len <= 32) return hashLen17to32(s, len);
  if (len <= 64) return hashLen33to64(s, len);
  const f = (o) => s.readBigUInt64LE(o);
  let x = f(len - 40), y = add(f(len - 16), f(len - 56));
  let z = hashLen16(add(f(len - 48), BigInt(len)), f(len - 24));
  let v = weak32(s, len - 64, BigInt(len), z);
  let w = weak32(s, len - 32, add(y, k1), x);
  x = add(mul(x, k1), f(0));
  let left = (len - 1) & ~63, o = 0;
  do {
    x = mul(rot(add(x, y, v[0], f(o + 8)), 37), k1);
    y = mul(rot(add(y, v[1], f(o + 48)), 42), k1);
    x ^= w[1];
    y = add(y, v[0], f(o + 40));
    z = mul(rot(add(z, w[0]), 33), k1);
    v = weak32(s, o, mul(v[1], k1), add(x, w[0]));
    w = weak32(s, o + 32, add(z, w[1]), add(y, f(o + 16)));
    [z, x] = [x, z];
    o += 64; left -= 64;
  } while (left !== 0);
  return hashLen16(add(hashLen16(v[0], w[0]), mul(shiftMix(y), k1), z), add(hashLen16(v[1], w[1]), x));
}

module.exports = { cityHash64 };
