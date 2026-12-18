'use strict';
// Order-check helpers shared by the window (window.OrderUtil) and the Node tests (module.exports).
(function (root) {
  const KINDS = [
    ['noeffect', 'NOEFF', 'NO EFFECT'],
    ['move', 'MOVE', 'MOVE?'],
    ['overrides', 'OVR', 'OVERRIDES'],
    ['unreadable', 'LOCK', "CAN'T CHECK"],
  ];

  // Returns a new list with `id` directly above `targetId`; unchanged copy if either is missing or already above.
  function moveAbove(active, id, targetId) {
    const from = active.findIndex((m) => m.id === id), to = active.findIndex((m) => m.id === targetId);
    if (from < 0 || to < 0 || from < to) return active.slice();
    const next = active.slice(), [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    return next;
  }

  function describe(f) {
    const lines = [f.text, ...f.paths.map((p) => `  ${p}`)];
    if (f.more > 0) lines.push(`  and ${f.more} more`);
    return lines.join('\n');
  }

  // One tag per kind, most serious first; the hover text lists every finding of that kind with its shared files.
  function tagsHtml(findings, esc) {
    let html = '';
    for (const [kind, cls, label] of KINDS) {
      const group = (findings || []).filter((f) => f.kind === kind);
      if (!group.length) continue;
      const title = group.map(describe).join('\n\n');
      const move = group.find((f) => f.moveAbove);
      html += `<span class="tag ${cls}" title="${esc(title)}">${label}`
        + (move ? `<button class="moveup" data-move-above="${esc(move.moveAbove)}" title="${esc(`Move above (${move.text})`)}">↑</button>` : '')
        + '</span>';
    }
    return html;
  }

  const isProblem = (findings) => !!findings && findings.some((f) => f.kind !== 'overrides');

  const api = { moveAbove, tagsHtml, isProblem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OrderUtil = api;
})(typeof window !== 'undefined' ? window : globalThis);
