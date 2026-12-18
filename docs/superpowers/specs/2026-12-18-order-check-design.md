# Check order: mod conflicts and out-of-position mods

Status: approved by the owner 2026-12-18 (design as proposed in conversation). Target: Truck Mod Manager 1.2.0.

## Why

Sorting a long load order is trial and error today: a mod can silently have no effect because a mod higher in the
list replaces its files, and a fix or patch can sit below the mod it is meant to fix. The owner wants the app to read
the active load order and point at these problems before the game is started, so the order can be fixed in the app.

## What the owner sees

- A **Check order** button next to *Save load order*. The first check takes a few seconds (it reads the file list of
  every active mod) and shows progress in the status line. After that the results stay up to date by themselves
  while mods are dragged, added or removed, because the file lists are kept and only the order is re-evaluated.
- Tags on mods in the *Load order* list, alongside the existing INCOMPATIBLE tag:
  - **amber OVERRIDES**, e.g. "Overrides 12 files of Sound Fixes Pack". Informational: replacing files is often
    the point of a mod.
  - **red NO EFFECT**, "Has no effect: fully covered by X" (or "by X and 2 others"): every file of the mod is replaced
    by mods above it, so the mod changes nothing.
  - **blue MOVE?**, "Probably belongs above X", with a **Move above** button on the tag (see *Out of position*).
  - **grey CAN'T CHECK**: the mod's file names cannot be read (locked or damaged archive).
- Hovering a tag (title text, as the INCOMPATIBLE tag does) lists the other mods involved, which mod wins, and up to
  10 of the shared file paths (then "and N more").
- The status line sums up: "Checked 84 mods: 2 have no effect, 1 probably out of position, 3 can't be checked."
- A **Problems** toggle, like the existing incompatible-mods button, shows only mods tagged NO EFFECT, MOVE? or
  CAN'T CHECK (my call: a long map-mod list can carry many amber tags, and this keeps the real problems findable).
- Nothing in the load order moves unless the owner clicks **Move above** (one undoable step, like a drag) and nothing
  is saved unless they click *Save load order*, as today.

## How the game decides (the facts the check rests on)

- The profile's `active_mods` list is the load order; the top of the list in the app (`state.active[0]`) is the
  highest priority. When two mods contain the same file path, the higher one wins.
- A mod is a ZIP file, a HashFS ("SCS#") archive v1 or v2, or a folder (unpacked Workshop "universal" folder).
  Workshop items may also hold version-specific packages listed in `versions.sii` (separate archives next to the
  universal one); the game loads the one whose `compatible_versions` match the game version on top of the universal
  package. Both count as one mod: its files are the union, and a mod never conflicts with itself. If the game
  version is unknown, only the universal package is read. (`workshopVersions` in `lib/scan.js` already finds them.)

## Reading a mod's file list (new `lib/filelist.js`)

`listFiles(modFile) -> { files: string[] } | { unreadable: string }`, forward slashes, no leading slash. Names are
looked up exactly as the archive lists them; they are lower-cased only when comparing mods.

- **Folder**: walk it.
- **ZIP**: the entry names (adm-zip, already a dependency).
- **HashFS**: start at the root directory (path `""`) and walk the directory entries, which list the names of their
  children. v1: a directory's data is text, one name per line, subdirectories prefixed with `*`. v2: the entry table
  marks directories, and a directory's data is a count, then that many name lengths (bytes), then the names;
  subdirectory names are prefixed with `/`. Look-ups use CityHash64 of the path, so `cityHash64Short` in
  `lib/hashfs.js` must become a full CityHash64 (any length, including 0 for the root) and be checked against the
  current short-input results.
  If the root or a listed directory cannot be found, the mod is **unreadable** ("Locked mod: its file names are
  hidden") rather than treated as empty.
- **Left out of the comparison**: directories, `manifest.sii`, `versions.sii`, the description file named in the
  manifest (`description_file`), and `mod_icon.*`.
- **Cache**: in `userData/filelists.json`, keyed by full path + size + modified time (for a folder, the newest
  modified time found while walking). An unchanged mod is not read again; a cache entry for a file that no longer
  exists is dropped.
- Work runs in the main process off the UI thread (a worker or chunked async), reporting "Reading mod 12 of 84";
  one huge mod (ProMods size) must not freeze the window.

## The check (new `lib/ordercheck.js`, pure, unit tested)

The file lists stay in the main process (they can hold hundreds of thousands of paths). The renderer sends the
current order over IPC (`check-order`) and gets back only the findings. It asks again after each change to the load
order (after a drop, not during a drag). Active mods that are not installed (already tagged MISSING) are skipped.

`checkOrder(active: string[], lists: Map<id, string[] | {unreadable}>, rules: Rule[], mods: Map<id, info>)
-> Map<id, Finding[]>`

1. **Overrides**: for every file path, the owner is the highest active mod that has it. For each pair (higher A,
   lower B) that share paths, A gets *Overrides n files of B*. Shown on A.
2. **No effect**: a readable mod with at least one counted file, all of which are owned by higher mods, gets
   *Has no effect: fully covered by …* (the mods that own its files).
3. **Out of position**: a mod P looks like a patch when its display name or file name matches
   `fix|patch|compat|compatibility|addon|add-on|tweak` as a word, or its file name starts with `zz`. If P shares
   files with a mod X that is **above** P, P gets *Probably belongs above X* (X = the lowest such mod, so one move
   fixes it), with **Move above** placing P directly above X.
4. **Owner's rules**: a rule says "A stays above B". If both are active and A is below B, A gets *Should be above B
   (your rule)* with **Move above**. Rules are kept per game in `settings.json` (`orderRules: { ats: [[A, B], ...] }`)
   by mod id.
5. **Can't check**: unreadable mods get the grey tag and are left out of steps 1-3.

One tag per kind per mod; a mod with several findings shows the most serious first (NO EFFECT, MOVE?, OVERRIDES).

## Rules UI

Right-click a mod in the load order: **Keep above…** then click the other mod (Esc cancels), or choose from a list
of the active mods. Right-click shows **Remove rule: keep above X** for existing rules. Rules naming a mod that is
no longer installed are kept (the mod may come back) but ignored.

## Goals, non-goals, anti-goals

- Goals: file-level overrides, fully covered mods, patch heuristic, owner's rules, results that follow the order live.
- Non-goals (later, if wanted): conflicts between definition files that change the same truck, engine or cargo under
  different file names (needs SII parsing and decryption); a built-in list of rules for well-known mods (ProMods and
  map combinations); checking against the base game's own files; mods that are installed but not active.
- Anti-goals: changing the load order or the profile without a click; slowing down start-up (nothing is read until
  **Check order** is pressed the first time in a session); red warnings for ordinary overrides.

## Approaches considered

1. **File lists + order logic in the app (chosen)**: works offline, uses what the app already reads, no upkeep.
   Cannot know intent, so out-of-position is a heuristic plus the owner's rules.
2. **Curated rule list for known mods**: accurate for the mods it covers, but needs constant updating as mods change;
   left for later.
3. **Definition-level analysis** (parse every SII file): catches the deepest conflicts but is much more work and slow
   on big mods; a possible second step built on the same file lists.

## Testing

`node:test` (no new dependency), with `npm test`.
- `ordercheck.js`: plain lists for overrides, full cover, partial cover, patch above/below, rules, unreadable mods.
- `filelist.js`: ZIP and folder fixtures made by the test; CityHash64 against known values for lengths 0, 1-7, 8-16,
  17-32, 33-64 and over 64; HashFS v1/v2 against real `.scs` files from the owner's mod folders when present
  (skipped otherwise; real mods are never committed).
- Manual check on the owner's ATS profile, reporting what it finds before anything is released.

## Left to the builder

Exact tag colours and wording within the style above; worker vs chunked async; how the progress is shown; whether the
**Move above** button sits on the tag or in the hover panel.
