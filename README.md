<img src="docs/icon.png" width="96" align="right" alt="">

# Truck Mod Manager

A compact mod manager for **Euro Truck Simulator 2** and **American Truck Simulator** on Windows. It shows every mod you have installed next to your profile's load order, so you can sort, enable and disable mods faster than in the game's own Mod Manager.

![Truck Mod Manager](docs/screenshot.png)

**New in 1.2.0:** *Check order* finds mods that override each other, mods that have no effect, and fixes or patches that sit below the mod they change. Mod names with characters such as ’ or – now show properly.

Want AI help with your load order? See [Truck Mod Manager AI](https://github.com/johnevansau320/ETS2-ATS-Mod-Manager-AI), a separate app that also reads the game log.

## Features

* **ETS2 and ATS**, with every profile (local and Steam Cloud) in a drop-down.
* **Two lists**: *Available* (all installed mods, from the mod folder and the Steam Workshop) and *Load order* (the profile's active mods, top = highest priority).
* **Sort the load order** by dragging, with ▲ ▼ / Top / Bottom, multi-select (Ctrl/Shift-click) and double-click to add or remove. **Undo / Redo** (Ctrl+Z / Ctrl+Y).
* **Version check**: mods made for an older game version are marked *Incompatible*; the ⚠ button counts the active ones and filters the list to them. The ⟳ button looks for an update (Workshop page, Workshop search or a web search).
* **Names for every mod**: from the mod's manifest, from what your other profiles saved, or from the Steam Workshop title.
* **Right-click a mod** to add it to or remove it from the load order, show it in its folder, or **delete** it: local mod files go to the Recycle Bin after you confirm (and leave this profile's load order). Workshop mods are removed by unsubscribing, so the menu opens their Workshop page instead.
* **Check order** reads the file list of every active mod and tags the load order:
  * **OVERRIDES**: this mod replaces files of a mod below it (often what you want). Hover to see which mods and files.
  * **NO EFFECT**: every file of this mod is replaced by mods above it, so it changes nothing in the game.
  * **MOVE?**: a fix, patch, compatibility or `zz` mod sits below a mod it changes, or one of your own rules is broken. The **↑** button on the tag moves it straight above that mod (Undo puts it back).
  * **CAN'T CHECK**: the mod's file names are hidden on purpose (locked mods), so it can't be compared.

  Right-click a mod and choose **Keep above…**, then click another mod, to make your own rule. The ⚑ button filters the list to mods with problems. Nothing moves unless you click, and nothing is saved until *Save load order*. Results update as you reorder. The first check reads every active mod; after that, unchanged mods are remembered. The check compares files with the same path: two mods that change the same truck from differently named files are not detected.
* **Extra mod folders** (*Folders…*) for mods kept outside the game's own mod folder.
* **Safe saving**: *Save load order* writes the profile's active-mod list only and makes a backup of `profile.sii` first. *Backup* saves a copy wherever you choose.
* **Launch** starts the game through Steam.

## Install

Download **TruckModManagerSetup-<version>.exe** from the [latest release](../../releases/latest) and run it, or use the portable zip (unzip anywhere and run `Truck Mod Manager.exe`).

The installer isn't code-signed, so Windows SmartScreen may say *Windows protected your PC*: click **More info**, then **Run anyway**.

## Use

1. Close the game (it rewrites the profile when it exits).
2. Choose **ETS2** or **ATS** and your profile.
3. Add, remove and reorder mods (click **Check order** to spot conflicts), then click **Save load order**.
4. Start the game; the Mod Manager in the game shows the new order.

If a profile is saved in the game's binary format, the app says so: set `g_save_format "2"` in the game's `config.cfg`, load the profile in the game once, then try again.

Steam Cloud profiles: the game may download the cloud copy over your change. If that happens, turn off Steam Cloud for the profile in the game, or save the load order again after the game has synced.

## Build from source

Needs Node.js 20 or later.

```
npm install
npm start            # run
npm test             # unit tests
npm run installer    # dist\ (portable) and release\ (installer)
```

## Support

Questions, problems or ideas? Use the [contact form](https://johnevansau.com/#contact) and I'll reply by email.

These apps are free and stay free. If they've made your hauls better and you'd like to say thanks, you can [buy me a coffee](https://buymeacoffee.com/johnevansau320). More apps and mods: [johnevansau.com](https://johnevansau.com).

## Licence

MIT. Not affiliated with SCS Software. Inspired by the GMC Mod Manager; no code from it is used.
