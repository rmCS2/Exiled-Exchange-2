# Exiled Exchange 2 on Tessel DE

This branch (`tessel-support`) runs Exiled Exchange 2 (EE2) on
[Tessel DE](https://github.com/GloriousEggroll/tessel-desktop) (compositor
`tessel-wc`, a labwc fork) with Path of Exile 2 under Steam/Proton.

Tested on Nobara 44 with Tessel, PoE2 running through XWayland, one
2560x1440 monitor plus a second one. This branch is Tessel only: the KDE Wayland
support (KWin script, D-Bus) lives on the `wayland-support` branch.

## What works

- Price check hotkey (hold to show, closes when the hold key is released)
- Locked price check and the Shift+Space overlay (clickable), Esc/Shift+Space to close
- Overlay aligned on top of the game, click-through while idle
- Tray only (no taskbar entry), settings and hotkeys persist (packaged build)

## Requirements

- `wlrctl` (focus/presence of the game window)
- `wl-clipboard` (`wl-paste`, `wl-copy`)
- `ydotool` with `ydotoold` running (sends Ctrl+C to the game), for example as a
  user service
- your user in the `input` group (global hotkeys are read from `/dev/input`;
  log out and back in after `sudo usermod -aG input $USER`)

## Window rule (required)

Wayland apps cannot place or stack their own windows, so tessel-wc has to do it.
Add this inside `<labwc_config>` in `~/.config/tessel-wc/rc.xml`, then run
`tessel-wc --reconfigure`:

```xml
<windowRules>
  <windowRule identifier="exiled-exchange-2" matchOnce="true"
              serverDecoration="no" skipTaskbar="yes"
              skipWindowSwitcher="yes" fixedPosition="yes">
    <action name="MoveTo" x="0" y="0"/>
    <action name="ResizeTo" width="2560" height="1440"/>
    <action name="ToggleAlwaysOnTop"/>
  </windowRule>
</windowRules>
```

Change `x`, `y`, `width` and `height` to the monitor PoE2 runs on. Check the
overlay's app-id with `wlrctl toplevel list` (it should be `exiled-exchange-2`).
Merge the `<windowRule>` into an existing `<windowRules>` block if you have one.

## Known limitations

- **Hotkeys are not blocked.** They are read passively from evdev, so the game
  also receives them. Pick hotkeys that are not bound in PoE2 (with WASD
  movement, the default Ctrl+D moves the character).
- The price check docks beside the inventory (right) or stash (left) panel,
  depending on which half of the screen the cursor was in. Tessel gives no way
  to read the cursor, so EE2 assumes the inventory side. Set
  `EE2_POPUP_SIDE=left` to use the stash side instead. The small cursor circle
  (price check setting "show cursor") marks that assumed spot, so turn it off.
- The overlay covers the primary display; the game's own position is not read.
- OCR/screenshots are not supported on Wayland.
- Releasing the hold key closes the popup. Moving the mouse into it with the
  hold key held (stock behaviour) is not available.

## Settings and debugging

- `EE2_DEBUG=1` prints verbose hotkey/focus/overlay logs.
- `EE2_POPUP_SIDE=left|right` chooses the side the price check docks to (default right).
- `EE2_SEPARATE_PROCESSES=1` runs the GPU/network services as separate processes
  again (EE2 merges them into the main process on Tessel to save memory).
- `EE2_GPU=1` (experimental) turns hardware rendering on. Check for flicker, a
  black or missing overlay, or crashes before relying on it.
- `EE2_POE_APP_ID` overrides the game's app-id (default `steam_app_2694490`).
- `EE2_WAYLAND_BACKEND=labwc|none` overrides desktop detection.
- Dev mode (`npm run dev`) does not save settings; use the AppImage.
- EE2 forces a device scale factor of 1 on Tessel. Without it Chromium picked up
  the session's font DPI (1.09375 here) and drew the overlay about 9% too large,
  so the price check overlapped the inventory. The UI is now 9% smaller than
  before: raise the font size in the settings (about 17 instead of 16) if you
  want it as big as it was.

## Notes for developers

- `main/src/windowing/LabwcTracker.ts`: focus/presence by polling `wlrctl`,
  hotkeys via `shortcuts/EvdevHotkeys.ts`, `focusGame()` via `wlrctl toplevel focus`.
- `main/src/windowing/CompositorTracker.ts`: backend interface and factory.
- Electron is pinned to 43.x: `setIgnoreMouseEvents` (click-through) is a no-op
  on Wayland in Electron 40.
- The AppImage is not forced to X11 (`--ozone-platform=x11` was removed).
