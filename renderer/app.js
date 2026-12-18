'use strict';
const $ = (s) => document.querySelector(s);
const state = {
  game: 'ets2', profiles: [], profile: null,
  mods: new Map(),          // id -> installed mod info
  active: [],               // [{id,name}] in UI order: index 0 = TOP = highest priority
  saved: '',                // serialized active list as last loaded/saved
  selA: new Set(), selV: new Set(), lastA: null, lastV: null,
  undo: [], redo: [],
  onlyBad: false, gameVersion: null,
  findings: null,           // order check results by mod id; null = not checked since the mods were loaded
  onlyProblems: false, rules: [], pickRuleFor: null, checkToken: 0,
};
const isBad = (id) => state.mods.get(id)?.compatInfo?.status === 'bad';
const isProblem = (id) => OrderUtil.isProblem(state.findings?.[id]);

const key = (a) => a.map((m) => m.id).join('\n');
const dirty = () => key(state.active) !== state.saved;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function status(msg, err) { const s = $('#status'); s.textContent = msg; s.className = 'status-text' + (err ? ' err' : ''); $('.status').classList.toggle('err', !!err); }

// ---------- data loading ----------
async function loadGame() {
  status('Scanning mods and profiles…');
  const [profiles, mods, gv] = await Promise.all([api.profiles(state.game), api.mods(state.game), api.gameVersion(state.game)]);
  state.profiles = profiles; state.gameVersion = gv;
  state.mods = new Map(mods.map((m) => [m.id, m]));
  state.rules = await api.orderRules(state.game);
  resetCheck();
  const sel = $('#profile');
  sel.innerHTML = profiles.length
    ? profiles.map((p, i) => `<option value="${i}">${esc(p.name)} — ${esc(p.source)}</option>`).join('')
    : '<option value="">No profiles found</option>';
  if (profiles.length) await loadProfile(0);
  else { state.profile = null; state.active = []; state.saved = ''; render(); status(`No ${state.game.toUpperCase()} profiles found. ${mods.length} mods installed.`, true); }
}

async function loadProfile(i) {
  const p = state.profiles[i];
  state.profile = p;
  try {
    const r = await api.loadProfile(p.file);
    state.active = r.active.slice().reverse();   // file order is bottom-up
    state.saved = key(state.active);
    state.undo = []; state.redo = []; state.selA.clear(); state.selV.clear();
    resetCheck();
    render();
    status(`${p.name}: ${state.active.length} active, ${state.mods.size} installed.`);
  } catch (e) { state.active = []; render(); status(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true); }
}

// ---------- editing ----------
function commit(next) {
  state.undo.push(state.active); state.redo = [];
  if (state.undo.length > 100) state.undo.shift();
  state.active = next; render(); recheckSoon();
}
function activate(ids, at) {
  const have = new Set(state.active.map((m) => m.id));
  const add = ids.filter((id) => !have.has(id)).map((id) => ({ id, name: state.mods.get(id)?.name || id }));
  if (!add.length) return;
  const next = state.active.slice();
  next.splice(at ?? 0, 0, ...add);
  commit(next);
}
function deactivate(ids) {
  const s = new Set(ids);
  commit(state.active.filter((m) => !s.has(m.id)));
  ids.forEach((id) => state.selA.delete(id));
}
function moveSelected(mode) {
  const sel = state.selA; if (!sel.size) return;
  const a = state.active.slice(), picked = a.filter((m) => sel.has(m.id)), rest = a.filter((m) => !sel.has(m.id));
  if (mode === 'top') return commit([...picked, ...rest]);
  if (mode === 'bottom') return commit([...rest, ...picked]);
  const d = mode === 'up' ? -1 : 1, idx = a.map((m, i) => (sel.has(m.id) ? i : -1)).filter((i) => i >= 0);
  if ((d < 0 && idx[0] === 0) || (d > 0 && idx[idx.length - 1] === a.length - 1)) return;
  const order = d < 0 ? idx : idx.slice().reverse();
  for (const i of order) [a[i], a[i + d]] = [a[i + d], a[i]];
  commit(a);
}
function undo() { if (state.undo.length) { state.redo.push(state.active); state.active = state.undo.pop(); render(); recheckSoon(); } }
function redo() { if (state.redo.length) { state.undo.push(state.active); state.active = state.redo.pop(); render(); recheckSoon(); } }

// ---------- order check ----------
function resetCheck() { state.findings = null; state.onlyProblems = false; state.checkToken++; state.pickRuleFor = null; }
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function checkSummary(s) {
  return `Checked ${plural(s.checked, 'mod', 'mods')}: ${s.noEffect} ${s.noEffect === 1 ? 'has' : 'have'} no effect, `
    + `${s.outOfPlace} probably out of position, ${s.unreadable} can't be checked.`;
}
async function runCheck() {
  const token = ++state.checkToken;
  api.onCheckProgress((p) => { if (token === state.checkToken && p.done < p.total) status(`Reading mod ${p.done + 1} of ${p.total}…`); });
  const sent = key(state.active);
  try {
    const r = await api.checkOrder(state.game, state.active.map((m) => m.id));
    if (token !== state.checkToken) return;                // a newer check or another profile took over
    if (key(state.active) !== sent) return runCheck();     // reordered while reading: these results are for the old order
    state.findings = r.findings; render(); status(checkSummary(r.summary));
  } catch (e) { if (token === state.checkToken) status(`Check failed: ${e.message}`, true); }
}
let recheckTimer = null;
function recheckSoon() {
  if (state.findings === null) return;                     // never checked: nothing to keep up to date
  clearTimeout(recheckTimer); recheckTimer = setTimeout(runCheck, 150);
}
async function addRule(above, below) {
  const rules = state.rules.filter(([a, b]) => !((a === above && b === below) || (a === below && b === above)));
  state.rules = await api.setOrderRules(state.game, [...rules, [above, below]]);
  const nm = (id) => state.mods.get(id)?.name || id;
  status(`Rule saved: keep ${nm(above)} above ${nm(below)}.`);
  if (state.findings !== null) runCheck();
}
async function removeRule(above, below) {
  state.rules = await api.setOrderRules(state.game, state.rules.filter(([a, b]) => !(a === above && b === below)));
  status('Rule removed.');
  if (state.findings !== null) runCheck();
}

// ---------- rendering ----------
function modRow(m, opts) {
  const info = state.mods.get(m.id);
  const missing = opts.active && !info;
  const name = info?.name || m.name || m.id;
  const icon = info?.iconData ? `style="background-image:url('${info.iconData}')"` : '';
  const sub = [info?.version && `v${info.version}`, info?.author, info?.hashfs && 'metadata not read (HashFS)'].filter(Boolean).join('  ·  ') || m.id;
  const bad = info?.compatInfo?.status === 'bad';
  const tag = (missing ? '<span class="tag MISSING">MISSING</span>' : `${bad ? `<span class="tag BAD" title="${esc(info.compatInfo.note)}">INCOMPATIBLE</span>` : ''}<span class="tag ${info.source}" title="${esc(info.compatInfo?.note || '')}">${info.source === 'STEAM' ? 'WORKSHOP' : 'FILE'}</span>`)
    + `<button class="find ${bad || missing ? 'show' : ''}" title="Find an updated version">⟳</button>`;
  const order = opts.active && state.findings ? OrderUtil.tagsHtml(state.findings[m.id], esc) : '';
  const pos = opts.active ? `<div class="pos">${opts.n}</div>` : '';
  return `<li class="mod ${missing ? 'missing' : ''} ${opts.cls || ''}" draggable="true" data-id="${esc(m.id)}" title="${esc(m.id)}">${pos}<div class="ico" ${icon}>${icon ? '' : '▣'}</div><div class="info"><div class="title">${esc(name)}</div><div class="sub">${esc(sub)}</div></div><div class="right">${order}${tag}</div></li>`;
}

function render() {
  const aq = $('#activeSearch').value.toLowerCase(), vq = $('#availSearch').value.toLowerCase(), src = $('#srcFilter').value;
  const activeIds = new Set(state.active.map((m) => m.id));
  const nm = (m) => (state.mods.get(m.id)?.name || m.name || m.id);

  const act = state.active.map((m, i) => ({ m, n: i + 1 })).filter(({ m }) => (!aq || (nm(m) + m.id).toLowerCase().includes(aq)) && (!state.onlyBad || isBad(m.id)) && (!state.onlyProblems || isProblem(m.id)));
  $('#activeList').innerHTML = act.length
    ? act.map(({ m, n }) => modRow(m, { active: true, n, cls: state.selA.has(m.id) ? 'sel' : '' })).join('')
    : `<li class="empty">${state.active.length ? 'No matches' : 'No active mods'}</li>`;

  const avail = [...state.mods.values()]
    .filter((m) => (!src || m.source === src) && (!vq || (m.name + m.id).toLowerCase().includes(vq)) && (!state.onlyBad || isBad(m.id)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  $('#availList').innerHTML = avail.length
    ? avail.map((m) => modRow(m, { cls: (state.selV.has(m.id) ? 'sel ' : '') + (activeIds.has(m.id) ? 'is-active' : '') })).join('')
    : '<li class="empty">No mods found</li>';

  $('#activeCount').textContent = `(${state.active.length})`;
  $('#availCount').textContent = `(${avail.length}/${state.mods.size})`;
  const badActive = state.active.filter((m) => isBad(m.id)).length;
  const bb = $('#incompat');
  bb.textContent = `⚠ ${badActive}`; bb.classList.toggle('warn', badActive > 0); bb.classList.toggle('on', state.onlyBad);
  const pb = $('#problems'), probs = state.active.filter((m) => isProblem(m.id)).length;
  pb.hidden = state.findings === null; pb.textContent = `⚑ ${probs}`;
  pb.classList.toggle('warn', probs > 0); pb.classList.toggle('on', state.onlyProblems);
  document.body.classList.toggle('picking', !!state.pickRuleFor);
  $('#ver').textContent = state.gameVersion ? `game ${state.gameVersion}` : '';
  const d = dirty();
  $('#dirty').hidden = !d; $('#save').disabled = !d || !state.profile;
  $('#undo').disabled = !state.undo.length; $('#redo').disabled = !state.redo.length;
  state.shownAvail = avail.map((m) => m.id);
}

// ---------- selection & events ----------
function clickSelect(e, which) {
  const li = e.target.closest('.mod'); if (!li) return;
  const id = li.dataset.id, set = which === 'A' ? state.selA : state.selV;
  const order = [...li.parentElement.querySelectorAll('.mod')].map((x) => x.dataset.id);
  if (e.shiftKey && state['last' + which]) {
    const a = order.indexOf(state['last' + which]), b = order.indexOf(id);
    if (!e.ctrlKey) set.clear();
    order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => set.add(x));
  } else if (e.ctrlKey) { set.has(id) ? set.delete(id) : set.add(id); state['last' + which] = id; }
  else { set.clear(); set.add(id); state['last' + which] = id; }
  render();
}

// "Find update" menu: Workshop mods link straight to their page; everything can be searched.
function openFindMenu(btn) {
  const li = btn.closest('.mod'), id = li.dataset.id, info = state.mods.get(id);
  const entry = state.active.find((m) => m.id === id);
  const mod = { workshopId: info?.workshopId, name: info?.name || entry?.name || id };
  const items = [];
  if (info?.workshopId) items.push(['page', 'Open Workshop page']);
  items.push(['workshop', 'Search Steam Workshop'], ['web', 'Search the web']);
  const menu = $('#findMenu');
  menu.innerHTML = items.map(([k, label]) => `<button data-kind="${k}">${label}</button>`).join('');
  menu.hidden = false;
  const r = btn.getBoundingClientRect();
  menu.style.top = `${Math.min(r.bottom + 2, innerHeight - menu.offsetHeight - 4)}px`;
  menu.style.left = `${Math.max(4, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 4))}px`;
  menu.onclick = (e) => { const k = e.target.dataset.kind; if (k) { api.findUpdate(k, state.game, mod); menu.hidden = true; } };
}
document.addEventListener('click', (e) => { if (!e.target.closest('.find')) $('#findMenu').hidden = true; $('#ctxMenu').hidden = true; });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  $('#ctxMenu').hidden = true; $('#findMenu').hidden = true;
  if (state.pickRuleFor) { state.pickRuleFor = null; render(); status('Rule cancelled.'); }
});
window.addEventListener('blur', () => { $('#ctxMenu').hidden = true; });

// Right-click menu on a mod: the clicked mod, or the whole selection when the clicked mod is part of it.
function openContextMenu(e, which) {
  const li = e.target.closest('.mod'); if (!li) return;
  e.preventDefault();
  $('#findMenu').hidden = true;
  const set = which === 'A' ? state.selA : state.selV;
  if (!set.has(li.dataset.id)) { set.clear(); set.add(li.dataset.id); state['last' + which] = li.dataset.id; render(); }
  const ids = [...set];
  const infos = ids.map((id) => state.mods.get(id)).filter(Boolean);
  const files = infos.filter((m) => m.source === 'FILE');
  const one = ids.length === 1 ? state.mods.get(ids[0]) : null;
  const items = [];
  if (which === 'A') items.push(['remove', ids.length === 1 ? 'Remove from load order' : `Remove ${ids.length} from load order`]);
  else if (ids.some((id) => !state.active.some((m) => m.id === id))) items.push(['add', ids.length === 1 ? 'Add to load order' : `Add ${ids.length} to load order`]);
  if (which === 'A' && ids.length === 1) {
    items.push(['keepabove', 'Keep above…']);
    for (const [a, b] of state.rules) if (a === ids[0]) items.push([`unrule:${b}`, `Remove rule: keep above ${state.mods.get(b)?.name || b}`]);
  }
  if (one?.file) items.push(['reveal', 'Show in folder']);
  if (one?.workshopId) items.push(['page', 'Open Workshop page (unsubscribe there)']);
  if (files.length) items.push(['delete', files.length === 1 ? 'Delete mod file…' : `Delete ${files.length} mod files…`, 'danger']);
  if (!files.length && infos.some((m) => m.source === 'STEAM')) items.push(['', 'Workshop mods are removed by unsubscribing', 'note']);
  const menu = $('#ctxMenu');
  menu.innerHTML = items.map(([k, label, cls]) => (k ? `<button data-act="${k}" class="${cls || ''}">${esc(label)}</button>` : `<div class="menu-note">${esc(label)}</div>`)).join('');
  menu.hidden = false;
  menu.style.top = `${Math.max(4, Math.min(e.clientY, innerHeight - menu.offsetHeight - 4))}px`;
  menu.style.left = `${Math.max(4, Math.min(e.clientX, innerWidth - menu.offsetWidth - 4))}px`;
  menu.onclick = async (ev) => {
    const act = ev.target.dataset.act; if (!act) return;
    menu.hidden = true;
    if (act === 'remove') deactivate(ids);
    else if (act === 'add') activate(ids, 0);
    else if (act === 'reveal') api.reveal(one.file);
    else if (act === 'page') api.findUpdate('page', state.game, { workshopId: one.workshopId, name: one.name });
    else if (act === 'delete') deleteMods(files.map((m) => m.id));
    else if (act === 'keepabove') { state.pickRuleFor = ids[0]; render(); status(`Click the mod ${state.mods.get(ids[0])?.name || ids[0]} should stay above (Esc cancels).`); }
    else if (act.startsWith('unrule:')) removeRule(ids[0], act.slice(7));
  };
}

async function deleteMods(ids) {
  let r;
  try { r = await api.deleteMods(state.game, ids); } catch (e) { return status(`Delete failed: ${e.message}`, true); }
  if (r.cancelled || (!r.deleted.length && !r.failed.length)) return;
  const gone = new Set(r.deleted);
  gone.forEach((id) => { state.selA.delete(id); state.selV.delete(id); });
  // the mod can no longer load: take it out of this profile's load order too (saved with "Save load order")
  const inOrder = state.active.filter((m) => gone.has(m.id)).length;
  if (inOrder) commit(state.active.filter((m) => !gone.has(m.id)));
  await rescanMods();
  const msg = `Moved ${r.deleted.length} mod file${r.deleted.length === 1 ? '' : 's'} to the Recycle Bin.`
    + (inOrder ? ` Removed from this load order: save to keep the change.` : '')
    + (r.failed.length ? ` Could not delete: ${r.failed.map((f) => f.name).join(', ')} (${r.failed[0].error}).` : '');
  status(msg, r.failed.length > 0);
}

function wireList(listEl, which) {
  listEl.addEventListener('click', (e) => {
    const mv = e.target.closest('.moveup');
    if (mv) { e.stopPropagation(); return commit(OrderUtil.moveAbove(state.active, mv.closest('.mod').dataset.id, mv.dataset.moveAbove)); }
    if (state.pickRuleFor) {
      const li = e.target.closest('.mod'), above = state.pickRuleFor;
      if (which !== 'A' || !li || li.dataset.id === above) return;
      state.pickRuleFor = null; render();
      return addRule(above, li.dataset.id);
    }
    const f = e.target.closest('.find');
    if (f) { e.stopPropagation(); return openFindMenu(f); }
    clickSelect(e, which);
  });
  listEl.addEventListener('contextmenu', (e) => openContextMenu(e, which));
  listEl.addEventListener('dblclick', (e) => {
    const li = e.target.closest('.mod'); if (!li) return;
    which === 'A' ? deactivate([li.dataset.id]) : activate([li.dataset.id], 0);
  });
  listEl.addEventListener('dragstart', (e) => {
    const li = e.target.closest('.mod'); if (!li) return;
    const set = which === 'A' ? state.selA : state.selV;
    if (!set.has(li.dataset.id)) { set.clear(); set.add(li.dataset.id); render(); }
    const ids = which === 'A' ? state.active.filter((m) => set.has(m.id)).map((m) => m.id) : [...set];
    e.dataTransfer.setData('text/plain', JSON.stringify({ from: which, ids }));
    e.dataTransfer.effectAllowed = 'move';
  });
  listEl.addEventListener('dragover', (e) => {
    e.preventDefault(); listEl.classList.add('over');
    listEl.querySelectorAll('.drop-before,.drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
    if (which === 'A') { const t = dropTarget(e); if (t.li) t.li.classList.add(t.after ? 'drop-after' : 'drop-before'); }
  });
  listEl.addEventListener('dragleave', (e) => { if (e.target === listEl) listEl.classList.remove('over'); });
  listEl.addEventListener('drop', (e) => {
    e.preventDefault(); listEl.classList.remove('over');
    let d; try { d = JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return; }
    if (which === 'A') {
      const t = dropTarget(e); let at = t.li ? state.active.findIndex((m) => m.id === t.li.dataset.id) + (t.after ? 1 : 0) : state.active.length;
      if (d.from === 'V') { activate(d.ids, at); }
      else {
        const s = new Set(d.ids), before = state.active.slice(0, at).filter((m) => s.has(m.id)).length;
        const moved = state.active.filter((m) => s.has(m.id)), rest = state.active.filter((m) => !s.has(m.id));
        rest.splice(at - before, 0, ...moved); commit(rest);
      }
    } else if (d.from === 'A') deactivate(d.ids);
  });
  listEl.addEventListener('dragend', () => { listEl.classList.remove('over'); render(); });
}
function dropTarget(e) {
  const li = e.target.closest('.mod'); if (!li) return { li: null };
  const r = li.getBoundingClientRect(); return { li, after: e.clientY > r.top + r.height / 2 };
}

wireList($('#activeList'), 'A'); wireList($('#availList'), 'V');
$('#availSearch').oninput = render; $('#activeSearch').oninput = render; $('#srcFilter').onchange = render;
$('#up').onclick = () => moveSelected('up'); $('#down').onclick = () => moveSelected('down');
$('#top').onclick = () => moveSelected('top'); $('#bottom').onclick = () => moveSelected('bottom');
$('#removeSel').onclick = () => deactivate([...state.selA]);
$('#addAll').onclick = () => activate(state.shownAvail, 0);
$('#incompat').onclick = () => { state.onlyBad = !state.onlyBad; render(); };
$('#problems').onclick = () => { state.onlyProblems = !state.onlyProblems; render(); };
$('#check').onclick = () => { status('Checking load order…'); runCheck(); };
$('#undo').onclick = undo; $('#redo').onclick = redo;
$('#reload').onclick = () => (dirty() && !confirm('Discard unsaved changes?')) || loadGame();
$('#profile').onchange = (e) => (dirty() && !confirm('Discard unsaved changes?') ? (e.target.value = state.profiles.indexOf(state.profile)) : loadProfile(+e.target.value));
async function showFolders(list) {
  list = list || await api.folders(state.game);
  $('#foldersGame').textContent = `(${state.game.toUpperCase()})`;
  $('#foldersList').innerHTML = list.length
    ? list.map((d) => `<li><span title="${esc(d)}">${esc(d)}</span><button data-dir="${esc(d)}">Remove</button></li>`).join('')
    : '<li><span class="sub">No extra folders yet.</span></li>';
}
async function rescanMods() {
  const mods = await api.mods(state.game);
  state.mods = new Map(mods.map((m) => [m.id, m]));
  resetCheck();
  render(); status(`${state.mods.size} mods installed.`);
}
$('#folders').onclick = async () => { await showFolders(); $('#foldersDlg').showModal(); };
$('#closeFolders').onclick = () => $('#foldersDlg').close();
$('#addFolder').onclick = async () => { await showFolders(await api.addFolder(state.game)); await rescanMods(); };
$('#foldersList').onclick = async (e) => {
  const d = e.target.dataset.dir; if (!d) return;
  await showFolders(await api.removeFolder(state.game, d)); await rescanMods();
};
$('#launch').onclick = () => api.launch(state.game);
$('#backup').onclick = async () => {
  if (!state.profile) return;
  const f = await api.backup(state.profile.file, state.profile.name);
  status(f ? `Backup saved: ${f}` : 'Backup cancelled.');
};
$('#gameSeg').onclick = (e) => {
  const g = e.target.dataset.game; if (!g || g === state.game) return;
  if (dirty() && !confirm('Discard unsaved changes?')) return;
  state.game = g; document.querySelectorAll('#gameSeg button').forEach((b) => b.classList.toggle('on', b.dataset.game === g)); loadGame();
};
$('#save').onclick = async () => {
  try {
    const r = await api.saveProfile(state.profile.file, state.active.slice().reverse());
    state.saved = key(state.active); render(); status(`Saved. Backup: ${r.backup}`);
  } catch (e) { status(`Save failed: ${e.message}`, true); }
};
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input')) return;
  if (e.ctrlKey && e.key === 'z') undo(); else if (e.ctrlKey && e.key === 'y') redo();
  else if (e.ctrlKey && e.key === 's') { e.preventDefault(); if (!$('#save').disabled) $('#save').click(); }
  else if (e.key === 'Delete') deactivate([...state.selA]);
});
window.addEventListener('beforeunload', (e) => { if (dirty()) e.returnValue = ''; });

loadGame();
