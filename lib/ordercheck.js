'use strict';
// The order check. active[0] is the top of the load order and wins when several mods contain the same file.
// Input sets: id -> { files: Set<lower-case path> } | { unreadable: reason }. Ids without a set (not installed) are skipped.
const PATCH_WORDS = /(^|[^a-z0-9])(fix|patch|compat|compatibility|addon|add-on|tweak)(?=$|[^a-z0-9])/i;
const isPatch = (id, name) => PATCH_WORDS.test(name || '') || PATCH_WORDS.test(id) || /^zz/i.test(id);
const ORDER = { noeffect: 0, move: 1, overrides: 2, unreadable: 3 };
const MAX_PATHS = 10;

function checkOrder(active, sets, rules, names) {
  const ids = active.filter((id) => sets.has(id));
  const n = ids.length, idx = new Map(ids.map((id, i) => [id, i]));
  const name = (id) => names.get(id) || id;
  const files = ids.map((id) => sets.get(id).files || null);

  // path -> indices of the mods that contain it, top first
  const holders = new Map();
  files.forEach((set, i) => { if (set) for (const p of set) { const h = holders.get(p); if (h) h.push(i); else holders.set(p, [i]); } });

  const pairCount = new Int32Array(n * n), pairPaths = new Map();
  const covered = new Int32Array(n), coverOwners = ids.map(() => new Set());
  for (const [p, h] of holders) {
    if (h.length < 2) continue;
    for (let a = 0; a < h.length; a++) for (let b = a + 1; b < h.length; b++) {
      const k = h[a] * n + h[b];
      if (++pairCount[k] <= MAX_PATHS) { const arr = pairPaths.get(k); if (arr) arr.push(p); else pairPaths.set(k, [p]); }
    }
    for (let b = 1; b < h.length; b++) { covered[h[b]]++; coverOwners[h[b]].add(h[0]); }
  }
  const shared = (a, b) => { const c = pairCount[a * n + b], paths = pairPaths.get(a * n + b) || []; return { paths, more: c - paths.length }; };

  const findings = new Map();
  const add = (id, f) => { const l = findings.get(id); if (l) l.push(f); else findings.set(id, [f]); };

  for (let i = 0; i < n; i++) {
    const id = ids[i];
    if (!files[i]) { add(id, { kind: 'unreadable', text: sets.get(id).unreadable, others: [], paths: [], more: 0 }); continue; }

    if (files[i].size > 0 && covered[i] === files[i].size) {
      const others = [...coverOwners[i]].sort((x, y) => x - y).map((j) => ids[j]), rest = others.length - 1;
      add(id, { kind: 'noeffect', text: `Has no effect: fully covered by ${name(others[0])}${rest > 0 ? ` and ${rest} other${rest === 1 ? '' : 's'}` : ''}`, others, paths: [], more: 0 });
    }

    for (let b = i + 1; b < n; b++) {
      const c = pairCount[i * n + b];
      if (c) add(id, { kind: 'overrides', text: `Overrides ${c} ${c === 1 ? 'file' : 'files'} of ${name(ids[b])}`, others: [ids[b]], ...shared(i, b) });
    }

    // Your rules first: move above the highest mod a broken rule names, so one move satisfies all of them.
    const broken = rules.filter(([a, b]) => a === id && idx.has(b) && idx.get(b) < i).map(([, b]) => idx.get(b));
    if (broken.length) {
      const t = Math.min(...broken);
      add(id, { kind: 'move', text: `Should be above ${name(ids[t])} (your rule)`, others: [ids[t]], paths: [], more: 0, moveAbove: ids[t] });
    } else if (isPatch(id, names.get(id))) {
      let t = -1;
      for (let a = i - 1; a >= 0 && t < 0; a--) if (pairCount[a * n + i]) t = a;
      if (t >= 0) add(id, { kind: 'move', text: `Probably belongs above ${name(ids[t])}`, others: [ids[t]], ...shared(t, i), moveAbove: ids[t] });
    }
  }

  for (const l of findings.values()) l.sort((x, y) => ORDER[x.kind] - ORDER[y.kind]);
  const has = (kind) => [...findings.values()].filter((l) => l.some((f) => f.kind === kind)).length;
  return { findings, summary: { checked: n, noEffect: has('noeffect'), outOfPlace: has('move'), unreadable: has('unreadable') } };
}

module.exports = { checkOrder, isPatch };
