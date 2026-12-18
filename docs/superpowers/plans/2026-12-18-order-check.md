# Check order Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A *Check order* button in Truck Mod Manager that lists every active mod's files, then tags mods that override others, have no effect, look out of position, break the owner's rules, or can't be read.

**Architecture:** Main process: full CityHash64 → HashFS/ZIP/folder file lister → cached per-mod file sets (universal + matching version package) → pure `checkOrder`. The renderer sends the current order over IPC after each change and draws tags from the findings it gets back. Order helpers the renderer needs (move above) live in a small UMD file that Node tests can load.

**Tech Stack:** Electron 45, Node (system Node 24 for tests), adm-zip, `node:test` (no new dependency).

**Spec:** `docs/superpowers/specs/2026-12-18-order-check-design.md`

## Global Constraints

- No new npm dependencies. Tests: `node:test` via `npm test` = `node --test "tests/**/*.test.js"`.
- Version bump to **1.2.0** (package.json, README "New in 1.2.0").
- Never write to mod files, game files or `profile.sii` from the check. Nothing moves without a click; *Move above* is one undoable `commit()`.
- Nothing is read until **Check order** is pressed the first time in a session.
- Paths compared lower-case, forward slashes, no leading slash. Excluded from comparison: directories, `manifest.sii`, `versions.sii`, the manifest's `description_file`, `mod_icon.*`.
- Patch words (whole word, case-insensitive, in display name or file name): `fix|patch|compat|compatibility|addon|add-on|tweak`; or file name starts with `zz`.
- Tag copy: `OVERRIDES` (amber) "Overrides n files of X"; `NO EFFECT` (red) "Has no effect: fully covered by X" / "by X and N others"; `MOVE?` (blue) "Probably belongs above X" / "Should be above X (your rule)"; `CAN'T CHECK` (grey) "Locked mod: its file names are hidden". Severity order NO EFFECT, MOVE?, OVERRIDES. Hover lists up to 10 shared paths then "and N more".
- Status line: "Checked 84 mods: 2 have no effect, 1 probably out of position, 3 can't be checked."
- Rules: `settings.json` → `orderRules: { ats: [[aboveId, belowId], ...], ets2: [...] }`, by mod id; rules naming uninstalled mods are kept but ignored.
- Cache: `userData/filelists.json`, key = full path, value `{ size, mtimeMs, files | unreadable }`; folder mtime = newest mtime found while walking.
- Real mods are never committed. Real-archive tests read paths from env `TMM_REAL_SCS` (`;`-separated) and skip when unset.
- Git identity johnevansau320; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Work on branch `order-check`; do not push.

## Review Focus

1. A mod whose HashFS root directory is missing (locked) → `unreadable`, never an empty list that would make it look clean (Task 3 test `hashfs v1 without root is unreadable`).
2. A Workshop item with `universal.scs` plus `161_content.scs` → files are the union and the item never conflicts with itself (Task 4 test `version package merges into its mod`).
3. A mod changed on disk after it was cached (same path, new size/mtime) → re-read, not stale (Task 4 test `cache invalidates on size or mtime change`).
4. Active mod not installed (MISSING) and a mod with zero counted files → no findings, no crash, no "no effect" (Task 5 tests `missing and empty mods produce no findings`).
5. A mod name containing "fix" that sits *above* the mod it changes → no MOVE? tag (Task 5 test `patch already above is not flagged`).

---

### Task 1: Full CityHash64 and test runner

**Files:**
- Create: `lib/cityhash.js`, `tests/cityhash.test.js`
- Modify: `lib/hashfs.js` (use `cityHash64` for look-ups; keep `cityHash64Short` exported), `package.json` (`"test"` script)

**Interfaces:**
- Produces: `cityHash64(buf: Buffer) -> bigint` (CityHash64 v1.0.3, no seed, all lengths).

- [ ] **Step 1: Add `"test": "node --test \"tests/**/*.test.js\""` to package.json scripts and write `tests/cityhash.test.js`:**

```js
test('empty input is k2', () => assert.equal(cityHash64(Buffer.alloc(0)), 0x9ae16a3b2f90404fn));
test('matches the verified short hash for 8..16 bytes', () => {
  for (const s of ['manifest', 'manifest.sii', 'mod_icon.jpg', 'def/city.sii', '0123456789abcdef'])
    assert.equal(cityHash64(Buffer.from(s)), cityHash64Short(Buffer.from(s)));
});
test('handles every length branch', () => {
  for (const n of [1, 3, 7, 17, 32, 33, 64, 65, 200]) assert.equal(typeof cityHash64(Buffer.alloc(n, 0x61)), 'bigint');
});
```
(Lengths 0-7, 17-32, 33-64 and over 64 are proven against real archives in Task 3, where every listed child path must resolve.)

- [ ] **Step 2: Run `npm test`** — Expected: FAIL, cannot find module `../lib/cityhash`.
- [ ] **Step 3: Implement `lib/cityhash.js`** as a straight BigInt port of Google CityHash v1.0.3 `CityHash64` (HashLen0to16, HashLen17to32, HashLen33to64, the 64-byte loop with WeakHashLen32WithSeeds), masking to 64 bits after every multiply/add. Switch `readFileFromHashFs` to `cityHash64`.
- [ ] **Step 4: Run `npm test`** — Expected: 3 pass.
- [ ] **Step 5: Commit** `Full CityHash64 for HashFS look-ups; npm test`.

### Task 2: File list for folders and ZIP mods

**Files:**
- Create: `lib/filelist.js`, `tests/filelist.test.js`

**Interfaces:**
- Produces: `listFiles(target: string) -> { files: string[] } | { unreadable: string }`. Files only (no directories), forward slashes, no leading slash, original case. Dispatches on: directory → walk; first 4 bytes `SCS#` → `listHashFs` (Task 3); else ZIP.

- [ ] **Step 1: Write tests** (fixtures created in `fs.mkdtempSync(os.tmpdir())`, ZIP built with adm-zip):

```js
test('folder lists nested files with forward slashes', () => { /* a/def/x.sii, a/manifest.sii */
  assert.deepEqual(listFiles(dir).files.sort(), ['def/x.sii', 'manifest.sii']); });
test('zip lists entries, not directories', () => { /* entries 'def/', 'def/x.sii', 'sound/a.bank' */
  assert.deepEqual(listFiles(zipPath).files.sort(), ['def/x.sii', 'sound/a.bank']); });
test('damaged file is unreadable', () => { /* 100 random bytes, .scs */
  assert.ok(listFiles(badPath).unreadable); });
```
- [ ] **Step 2: Run `npm test`** — Expected: FAIL, module not found.
- [ ] **Step 3: Implement `listFiles`** (ZIP via `new AdmZip(file).getEntries()`, skip `isDirectory`; any throw → `{ unreadable: 'Damaged or unsupported mod file' }`).
- [ ] **Step 4: Run `npm test`** — Expected: all pass.
- [ ] **Step 5: Commit** `File lists for folder and ZIP mods`.

### Task 3: File list for HashFS v1 and v2

**Files:**
- Modify: `lib/hashfs.js` (add `listHashFs`), `lib/filelist.js` (call it)
- Create: `tests/helpers/hashfs-v1.js` (writes a v1 archive from `{ path: Buffer }`, directories auto-generated), `tests/hashfs-list.test.js`

**Interfaces:**
- Consumes: `cityHash64` (Task 1).
- Produces: `listHashFs(file: string) -> { files: string[] } | { unreadable: string }`.

Format facts the implementer needs:
- v1: entry 32 bytes = hash u64, offset u64, flags u32 (bit0 directory, bit1 compressed), crc u32, size u32, csize u32. Directory data = text, one child name per line; subdirectory names start with `*`.
- v2: entry 16 bytes = hash u64, metadata index u32, metadata count u16, flags u16 (bit0 directory). A directory's metadata block has type `0x81` (same 5-word layout as plain `0x80`, so read it with the existing code path). Its data (inflate if compressed) = count u32, then `count` u8 name lengths, then the names concatenated; subdirectory names start with `/`.
- Root = path `""` (hash `0x9ae16a3b2f90404f`); child path = `parent ? parent + '/' + name : name`.
- Root missing, or a listed child directory missing → `{ unreadable: 'Locked mod: its file names are hidden' }`. Walk iteratively with a visited set (guard against loops).

- [ ] **Step 1: Write tests:**

```js
test('hashfs v1 lists nested files', () => {
  const f = writeV1({ 'manifest.sii': b, 'def/vehicle/truck.sii': b, 'sound/x.bank': b });
  assert.deepEqual(listFiles(f).files.sort(), ['def/vehicle/truck.sii', 'manifest.sii', 'sound/x.bank']); });
test('hashfs v1 without root is unreadable', () => {
  const f = writeV1({ 'def/a.sii': b }, { omitRoot: true });
  assert.match(listFiles(f).unreadable, /Locked/); });
test('real archives list and every path resolves', { skip: !process.env.TMM_REAL_SCS }, () => {
  for (const p of process.env.TMM_REAL_SCS.split(';')) {
    const r = listFiles(p);
    assert.ok(r.files?.length > 0 || r.unreadable, p);
    if (r.files) for (const f of r.files.slice(0, 50)) assert.notEqual(readFileFromHashFs(p, f, 64 << 20), null, f);
  } });
```
- [ ] **Step 2: Run `npm test`** — Expected: the two v1 tests FAIL.
- [ ] **Step 3: Implement `listHashFs`** and wire it into `listFiles`.
- [ ] **Step 4: Run `npm test`, then with real archives:** `$env:TMM_REAL_SCS = "<ATS dir>\base_cfg.scs;<a v2 mod from the owner's mod folder>;<a v1 mod if found>"; npm test` — Expected: all pass; note in the ledger which archive versions were exercised (count of files per archive), never the paths in committed files.
- [ ] **Step 5: Commit** `File lists for HashFS v1/v2 mods`.

### Task 4: Per-mod file sets with cache

**Files:**
- Create: `lib/modfiles.js`, `tests/modfiles.test.js`
- Modify: `lib/scan.js` (`manifestInfo` also returns `descriptionFile` from `description_file`)

**Interfaces:**
- Consumes: `listFiles` (Tasks 2-3); `matches(ver, pattern)` from `lib/compat.js`; mod objects from `scanMods` (`file`, `versions: [{package, compat}]`, `descriptionFile`).
- Produces:
  - `class FileListCache { constructor(jsonPath); get(target) -> {files}|{unreadable}; save(); }` — reads/stats, re-lists on size or mtime change, drops entries whose path no longer exists on `save()`.
  - `modFileSet(mod, gameVersion: string|null, cache) -> { files: Set<string> } | { unreadable: string }` — lower-cased, exclusions applied; adds the first version package (versions.sii order) whose `compat` matches `gameVersion`, found in `path.dirname(mod.file)` as `<package>.scs`, `<package>.zip` or folder `<package>`; universal unreadable → unreadable.

- [ ] **Step 1: Write tests:**

```js
test('exclusions and lower-casing', () => { /* folder: Manifest.sii, mod_icon.jpg, desc.txt (descriptionFile), DEF/A.sii */
  assert.deepEqual([...modFileSet(mod, null, cache).files], ['def/a.sii']); });
test('version package merges into its mod', () => { /* universal.zip {def/a.sii}, 161_content.zip {def/b.sii}, versions [{package:'161_content', compat:['1.61.*']}] */
  assert.deepEqual([...modFileSet(mod, '1.61.2', cache).files].sort(), ['def/a.sii', 'def/b.sii']);
  assert.deepEqual([...modFileSet(mod, '1.58.0', cache).files], ['def/a.sii']); });
test('unknown game version reads universal only', () => { assert.deepEqual([...modFileSet(mod, null, cache).files], ['def/a.sii']); });
test('cache invalidates on size or mtime change', () => { /* list, rewrite zip with extra entry, list again */
  assert.equal(modFileSet(mod, null, cache).files.size, 2); });
test('cache survives save and reload', () => { cache.save(); const c2 = new FileListCache(json); /* get() returns same files without re-listing: spy via a counter injected as 2nd ctor arg `lister` */ });
```
(`FileListCache` takes an optional second argument `lister = listFiles` so the test can count calls.)
- [ ] **Step 2: Run `npm test`** — Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`** — Expected: all pass.
- [ ] **Step 5: Commit** `Per-mod file sets with version packages and cache`.

### Task 5: The order check

**Files:**
- Create: `lib/ordercheck.js`, `tests/ordercheck.test.js`

**Interfaces:**
- Produces: `checkOrder(active: string[], sets: Map<string, {files:Set<string>}|{unreadable:string}>, rules: [string,string][], names: Map<string,string>) -> { findings: Map<string, Finding[]>, summary: { checked, noEffect, outOfPlace, unreadable } }`
  - `Finding = { kind: 'noeffect'|'move'|'overrides'|'unreadable', text: string, others: string[], paths: string[] (≤10), more: number, moveAbove?: string }`, sorted noeffect, move, overrides, unreadable. One finding per kind per mod, except `overrides` which gets one per overridden mod.
  - `isPatch(id, name) -> boolean` exported for tests.
  - Ids in `active` with no entry in `sets` (missing) are skipped entirely.

Rules from the spec, in code terms (`active[0]` is the top/winner):
- owner(path) = first id in `active` whose set has it. For each lower mod B sharing paths with higher A: A gets `overrides` "Overrides n files of {name B}" ("1 file" when n = 1).
- `noeffect`: readable, ≥1 file, every file owned by a higher mod; `others` = those owners in order; text "Has no effect: fully covered by X" or "… by X and N others".
- `move` (patch): `isPatch` and shares files with any mod above it → X = the lowest such mod (largest index < P's); text "Probably belongs above X", `moveAbove: X`.
- `move` (rule `[A, B]`): both active, index(A) > index(B) → on A, "Should be above B (your rule)", `moveAbove: B`. If a mod has both, keep the rule finding.
- `unreadable`: text = the unreadable reason; excluded from all other steps.

- [ ] **Step 1: Write tests** (sets built with a helper `S(...paths)`):

```js
test('higher mod overrides lower', () => {               // active ['a','b'], a{x,y} b{x,z}
  assert.equal(f.get('a')[0].text, 'Overrides 1 file of B'); assert.equal(f.get('b'), undefined); });
test('fully covered mod has no effect', () => {           // a{x} c{y} b{x,y} active [a,c,b]
  assert.equal(f.get('b')[0].text, 'Has no effect: fully covered by A and 1 others'); });
test('patch below its target is flagged', () => {         // active ['big','big_fix'] both {x}
  assert.deepEqual(pick(f.get('big_fix'), 'move'), { text: 'Probably belongs above Big', moveAbove: 'big' }); });
test('patch already above is not flagged', () => {        // active ['big_fix','big']
  assert.equal(pick(f.get('big_fix'), 'move'), undefined); });
test('isPatch words', () => {
  for (const n of ['ProMods Fix', 'zz_promods_bc', 'Sound tweak', 'Add-on pack']) assert.ok(isPatch(n, n));
  for (const n of ['Fixed Wheels', 'Prefix Trucks']) assert.ok(!isPatch(n, n)); });
test('broken rule is flagged; satisfied rule is not', () => { /* rules [['a','b']], active [b,a] then [a,b] */ });
test('rule naming an uninstalled mod is ignored', () => { /* rules [['a','gone']] */ });
test('unreadable mod gets only the grey tag', () => { /* sets.set('l', {unreadable:'Locked mod: its file names are hidden'}) */ });
test('missing and empty mods produce no findings', () => { /* 'm' not in sets; 'e' with empty Set */ });
test('summary counts', () => { assert.deepEqual(summary, { checked: 4, noEffect: 1, outOfPlace: 1, unreadable: 1 }); });
test('hover paths cap at 10', () => { /* 13 shared */ assert.equal(o.paths.length, 10); assert.equal(o.more, 3); });
```
- [ ] **Step 2: Run `npm test`** — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with one pass building `owner: Map<path, index>` (avoid O(n²·files)).
- [ ] **Step 4: Run `npm test`** — Expected: all pass. Also time a synthetic run: 100 mods × 5,000 paths must finish under 1 s (add as a test with `assert.ok(ms < 1000)`).
- [ ] **Step 5: Commit** `Order check: overrides, no effect, patches, rules`.

### Task 6: Main process wiring

**Files:**
- Modify: `main.js`, `preload.js`

**Interfaces:**
- Consumes: Tasks 4-5.
- Produces (IPC, exposed on `window.api`):
  - `checkOrder(game, activeIds: string[]) -> { findings: {[id]: Finding[]}, summary }` — channel `check-order`. First call for a game reads file sets for all active, installed mods (progress events `check-progress` `{ done, total, name }`, yielding with `await new Promise(setImmediate)` between mods); later calls reuse the in-memory sets and only list mods not yet read. Cache saved after each read pass. Uses the mods from the last `mods` scan (keep `lastScan[game]` in main.js) and `gameVersion`.
  - `onCheckProgress(cb)` — `ipcRenderer.on('check-progress', (_e, p) => cb(p))`.
  - `orderRules(game) -> [string,string][]` (`order-rules`), `setOrderRules(game, rules)` (`set-order-rules`), stored as in Global Constraints.
  - A rescan (`mods` handler) clears the in-memory sets for that game.

- [ ] **Step 1: Write `tests/rules-store.test.js`** for a small pure helper `lib/settings.js`: `readRules(settingsObj, game)`, `writeRules(settingsObj, game, rules) -> new settingsObj` (keeps `folders`).
- [ ] **Step 2: Run `npm test`** — Expected: FAIL.
- [ ] **Step 3: Implement `lib/settings.js`, the IPC handlers and preload entries.**
- [ ] **Step 4: Run `npm test`** — Expected: all pass. Then `npm start`, and in DevTools console: `await api.checkOrder('ats', [<two active ids>])` returns findings and a summary.
- [ ] **Step 5: Commit** `IPC for order check and rules`.

### Task 7: Renderer: button, tags, Problems filter, Move above, rules

**Files:**
- Create: `renderer/orderutil.js` (UMD: `module.exports` in Node, `window.OrderUtil` in the page), `tests/orderutil.test.js`
- Modify: `renderer/index.html`, `renderer/app.js`, `renderer/styles.css`

**Interfaces:**
- Consumes: Task 6 API; `Finding` shape (Task 5).
- Produces: `OrderUtil.moveAbove(active: {id,name}[], id, targetId) -> {id,name}[]` (unchanged array copy if either id is missing or already above); `OrderUtil.tagHtml(finding, esc) -> string`; `OrderUtil.isProblem(findings) -> boolean` (any noeffect/move/unreadable).

- [ ] **Step 1: Write `tests/orderutil.test.js`:**

```js
test('moveAbove places the mod directly above the target', () =>
  assert.deepEqual(ids(moveAbove(L('a','b','c'), 'c', 'b')), ['a','c','b']));
test('moveAbove leaves an already-above mod alone', () =>
  assert.deepEqual(ids(moveAbove(L('c','a','b'), 'c', 'b')), ['c','a','b']));
test('tagHtml escapes and lists paths', () => {
  const h = tagHtml({ kind: 'overrides', text: 'Overrides 12 files of <X>', others: ['x'], paths: ['def/a.sii'], more: 11 }, esc);
  assert.match(h, /class="tag OVR"/); assert.match(h, /&lt;X&gt;/); assert.match(h, /and 11 more/); });
test('isProblem ignores plain overrides', () => assert.equal(isProblem([{ kind: 'overrides' }]), false));
```
- [ ] **Step 2: Run `npm test`** — Expected: FAIL.
- [ ] **Step 3: Implement orderutil.js, then the UI:**
  - `index.html`: `<script src="orderutil.js">` before app.js; button `#check` "Check order" next to `#save`; toggle `#problems` beside `#incompat` (title "Show only mods with order problems").
  - `app.js`: `state.findings = null` (null = never checked). `#check` click → subscribe progress → status "Reading mod 12 of 84…" → `api.checkOrder` → store → render → status summary text (Global Constraints). After `commit()`, `undo()`, `redo()`: if `state.findings` is not null, re-run `api.checkOrder` (debounced 150 ms; never during a drag). `modRow` for active rows appends `tagHtml` for each finding; a `move` tag carries a `↑` button `data-move-above="<id>"` that does `commit(OrderUtil.moveAbove(...))`. `#problems` toggles `state.onlyProblems` filter (like `onlyBad`). `loadGame`/rescan reset `state.findings = null`.
  - Context menu on the load order (single mod): **Keep above…** (click mode only; the spec's optional pick-from-a-list is left out) → choose mode: status "Click the mod it should stay above (Esc cancels)", next click on an active row adds `[id, clicked]` via `setOrderRules` and re-checks; existing rules for this mod appear as **Remove rule: keep above {name}**.
  - `styles.css`: `.tag.OVR {background:#5c4310;color:#ffd08a}`, `.tag.NOEFF {background:#6b2a20;color:#ffc4b2}`, `.tag.MOVE {background:#1d3f66;color:#a9d1ff}`, `.tag.LOCK {background:#3a3f47;color:#c5ccd6}`; `#problems.on` like `#incompat.on`.
- [ ] **Step 4: Run `npm test`** — Expected: all pass. `npm start` on the owner's ATS profile: press Check order, confirm tags render, Move above moves one step and Ctrl+Z restores it, a rule persists across restart, Problems filter works, no console errors. Screenshot cropped to the app window, using a profile view without personal names (or crop the profile selector out).
- [ ] **Step 5: Commit** `Check order UI: tags, Problems filter, Move above, Keep above rules`.

### Task 8: Version and README

**Files:**
- Modify: `package.json` (1.2.0), `README.md`

- [ ] **Step 1:** README: feature bullet **Check order** (what each tag means, that nothing moves without a click, that locked mods can't be checked, and that clashes between differently named files are not detected) and "New in 1.2.0".
- [ ] **Step 2: Run `npm test`** — Expected: all pass.
- [ ] **Step 3: Commit** `Truck Mod Manager 1.2.0: Check order`.
