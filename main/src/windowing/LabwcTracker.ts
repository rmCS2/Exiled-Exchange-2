import { EventEmitter } from "events";
import { screen } from "electron";
import type { Rect, HotkeyDef } from "./WaylandTracker";
import type { CompositorTracker } from "./CompositorTracker";

/**
 * Tracker for labwc / Tessel (wlroots).
 *
 * Skeleton only. Planned:
 *  - focus/presence: helper using wlr-foreign-toplevel-management
 *    (match app-id steam_app_2694490)
 *  - hotkeys: passive evdev listener, only reported while the game is focused
 *  - geometry: output size (fullscreen/borderless game)
 */
export class LabwcTracker extends EventEmitter implements CompositorTracker {
  bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  isFocused = false;
  isPresent = false;
  cursor = { x: 0, y: 0 };

  private shortcuts: HotkeyDef[] = [];

  constructor(private title: string) {
    super();
  }

  setShortcuts(list: HotkeyDef[]) {
    this.shortcuts = list;
    console.log(`[LabwcTracker] ${list.length} hotkeys set (not active yet)`);
  }

  async start() {
    const b = screen.getPrimaryDisplay().bounds;
    this.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
    console.log(
      `[LabwcTracker] started for "${this.title}" (skeleton: no focus/hotkey tracking yet), output`,
      this.bounds,
    );
  }
}
