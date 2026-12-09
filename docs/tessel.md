# Awakened PoE Trade on Tessel DE

This branch (`poe1-tessel`) runs [Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade)
(APT) on [Tessel DE](https://github.com/GloriousEggroll/tessel-desktop) (compositor
`tessel-wc`, a labwc fork) with **Path of Exile 1** under Steam/Proton.

It is a port of the Tessel support first built for Exiled Exchange 2 (the Path of
Exile 2 fork of APT), based on APT `master` (v3.30.103) and meant to follow its stable releases.
The same repository also holds the Path of Exile 2 versions: `poe2-tessel` (Exiled
Exchange 2 on Tessel) and `poe2-kde-wayland` (Exiled Exchange 2 on KDE Wayland).
Releases for this branch are tagged `poe1-v...`.

Tested on Nobara 44 with Tessel, Path of Exile 1 on Steam/Proton.

## What works

- Price check hotkey (hold to show, closes when the hold key is released)
- Locked price check and the Shift+Space overlay (clickable); Esc or Shift+Space closes it
- Overlay aligned on top of the game, click-through while idle, game refocused when it closes
- Tray only (no taskbar entry); settings and hotkeys persist (AppImage)

## Requirements

- `wlrctl` (finds the game window and its focus)
- `wl-clipboard` (`wl-paste`, `wl-copy`)
- `ydotool` with `ydotoold` running, for example as a user service (sends Ctrl+C to the game)
- your user in the `input` group; global hotkeys are read from `/dev/input`
  (`sudo usermod -aG input $USER`, then log out and back in)

## Install

1. Get the AppImage from the [Releases](https://github.com/rmCS2/poe-trade-tessel-wayland/releases)
   page (`poe1-v3.30-0.1` or newer). Builds of the latest commit are also on the GitHub
   **Actions** tab (latest "Build AppImage (Tessel)" run, under Artifacts).
2. `chmod +x Awakened*.AppImage` and run it. If it complains about `libfuse`, run it
   with `--appimage-extract-and-run`.
3. Add the window rule below, then start Path of Exile.

Settings are saved in `~/.config/awakened-poe-trade/apt-data/config.json`.

### Build from source

```
cd renderer && npm ci && npm run build
cd ../main && npm ci && npm run build
npx electron-builder build --linux AppImage --publish never
```

For development, run `npm run dev` in `renderer/` and in `main/`. Dev mode does
not save settings.

## Window rule (required)

Wayland apps cannot place or stack their own windows, so tessel-wc has to do it.
Add this inside `<labwc_config>` in `~/.config/tessel-wc/rc.xml`, then run
`tessel-wc --reconfigure`:

```xml
<windowRules>
  <windowRule identifier="awakened-poe-trade" matchOnce="true"
              serverDecoration="no" skipTaskbar="yes"
              skipWindowSwitcher="yes" fixedPosition="yes">
    <action name="MoveTo" x="0" y="0"/>
    <action name="ResizeTo" width="2560" height="1440"/>
    <action name="ToggleAlwaysOnTop"/>
  </windowRule>
</windowRules>
```

Change `x`, `y`, `width` and `height` to the monitor the game runs on. Merge the
`<windowRule>` into an existing `<windowRules>` block if you have one. The overlay's
app-id should be `awakened-poe-trade`; check with `wlrctl toplevel list` while APT is
running (`skipTaskbar` hides it from that list once the rule is active, so check first).

The game's app-id is expected to be `steam_app_238960` (Path of Exile on Steam under
Proton). If you run the standalone client or another launcher, look it up with
`wlrctl toplevel list` and set `APT_GAME_APP_ID`.

## Known limitations

- **Hotkeys are not blocked.** They are read passively, so the game also receives
  them. Pick hotkeys that are not bound in the game.
- **Popup position.** The price check docks beside the inventory (right) or stash
  (left) panel, chosen by which half of the screen the cursor is in. Tessel gives
  no way to read the cursor, so APT assumes the inventory side (`APT_POPUP_SIDE=left`
  for the stash side). Turn off the price check setting that shows the cursor
  circle, because it marks that assumed spot.
- The overlay covers the primary display; the game's own position is not read.
- OCR (heist gems) is not supported on Wayland.
- Releasing the hold key closes the popup. Moving the mouse into it with the hold
  key held (stock behaviour) is not available.
- Chat commands: after sending, APT does not run its "restore the last chat"
  key sequence on Wayland. That was needed to avoid re-sending messages in Path of
  Exile 2; check what Path of Exile 1 does.
- The UI is about 9% smaller than with the session's own font DPI (see below);
  raise the font size in the settings if you want it bigger.

## Troubleshooting

| Problem | Check |
| --- | --- |
| Hotkeys do nothing | In the terminal, look for `[EvdevHotkeys] reading /dev/input/...`. A "no permission" message means you are not in the `input` group. |
| Price check shows nothing, or the item text is wrong | `ydotoold` must be running and `wl-paste` installed. Run with `APT_DEBUG=1` and look for `copy-item: clipboard N chars`. |
| APT in the taskbar, overlay misplaced | The window rule is missing, not loaded (`tessel-wc --reconfigure`), or the identifier does not match the app-id. |
| Can't click the game | The overlay is capturing the mouse. Press Shift+Space twice. Electron below 43 does not support click-through on Wayland. |
| Overlay never appears | `wlrctl` is missing, or the game's app-id is not `steam_app_238960` (set `APT_GAME_APP_ID`). |

## Environment variables

- `APT_DEBUG=1` prints verbose hotkey, focus and overlay logs.
- `APT_POPUP_SIDE=left|right` side the price check docks to (default right).
- `APT_GAME_APP_ID` overrides the game's app-id (default `steam_app_238960`).
- `APT_WAYLAND_BACKEND=labwc|none` overrides desktop detection.
- `APT_SEPARATE_PROCESSES=1` runs the GPU and network services as separate
  processes again (they are merged into the main process to save memory).
- `APT_GPU=1` (experimental) turns hardware rendering on; check for flicker or a
  missing overlay first.

## Updating from upstream

Merge APT's stable branch (`master`), which is updated when a release is made:

```
git remote -v | grep upstream || git remote add upstream https://github.com/SnosMe/awakened-poe-trade.git
git fetch upstream --tags
git log --oneline HEAD..upstream/master    # empty = nothing new
git merge upstream/master
```

Where conflicts can appear:

- `main/package.json`, `main/package-lock.json`: keep our `electron` (43.x), take
  upstream's for the rest, then run `npm install` in `main/` to rebuild the lockfile.
- `main/electron-builder.yml`: keep our `appImage` block and the removed
  `artifactBuildCompleted` line.
- `main/src/` files we edit (`Shortcuts.ts`, `GameWindow.ts` and `OverlayWindow.ts`
  most likely; also `main.ts`, `AppUpdater.ts`, `HostClipboard.ts`, `text-box.ts`,
  `WidgetAreaTracker.ts`): keep both sides' changes.
- If upstream edits the AppRun patch or its test (both deleted here), keep them deleted.

## Differences from stock APT

- The AppImage is not forced onto X11. Stock APT patches `AppRun` to append
  `--ozone-platform=x11` and checks for it at build time; both were removed
  (`main/build/app-builder-lib+26.8.1.patch`, `apprun-patch.test.mjs`).
- Electron is pinned to 43.x: `setIgnoreMouseEvents` (click-through) does nothing on
  Wayland in Electron 40.
- On Tessel, Chromium would otherwise take the session's font DPI as its scale
  factor and draw the overlay too large, so a scale factor of 1 is forced.

## Notes for developers

- `main/src/windowing/LabwcTracker.ts`: game focus/presence by polling `wlrctl`,
  hotkeys via `shortcuts/EvdevHotkeys.ts`, `focusGame()` via `wlrctl toplevel focus`.
- `main/src/windowing/CompositorTracker.ts`: backend interface and factory.
- `main/src/shortcuts/InputSynth.ts`: key presses through `ydotoold`.
