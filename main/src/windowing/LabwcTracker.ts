import { EventEmitter } from "events";
import { execFile } from "child_process";
import { app, screen } from "electron";
import type { Rect, HotkeyDef } from "./WaylandTracker";
import type { CompositorTracker } from "./CompositorTracker";

// Proton reports PoE2 with this app-id. Override with EE2_POE_APP_ID if needed.
const POE_APP_ID = process.env.EE2_POE_APP_ID || "steam_app_2694490";
const POLL_MS = 250;

/**
 * Tracker for labwc / Tessel (wlroots).
 *
 * Step 3 (this version): focus/presence by polling `wlrctl`.
 * Planned:
 *  - hotkeys: passive evdev listener, only reported while the game is focused
 *  - cursor position near the item
 *  - replace polling with a wlr-foreign-toplevel helper if polling isn't good enough
 */
export class LabwcTracker extends EventEmitter implements CompositorTracker {
  bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  isFocused = false;
  isPresent = false;
  cursor = { x: 0, y: 0 };

  private shortcuts: HotkeyDef[] = [];
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private warnedMissing = false;

  constructor(private title: string) {
    super();
  }

  setShortcuts(list: HotkeyDef[]) {
    this.shortcuts = list;
    console.log(`[LabwcTracker] ${list.length} hotkeys set (not active yet)`);
  }

  async start() {
    this.stopped = false;
    app.once("will-quit", () => {
      this.stop();
    });
    console.log(
      `[LabwcTracker] polling wlrctl every ${POLL_MS}ms for app-id "${POE_APP_ID}" (title "${this.title}")`,
    );
    this.poll().catch(() => {});
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  // Exit code 0 = a matching toplevel exists, 1 = none.
  private async wlrctlFind(...filters: string[]): Promise<boolean> {
    return await new Promise<boolean>((resolve, reject) => {
      execFile(
        "wlrctl",
        ["toplevel", "find", ...filters],
        { timeout: 1000 },
        (err) => {
          if (!err) {
            resolve(true);
            return;
          }
          const e = err as NodeJS.ErrnoException & { code?: number | string };
          if (e.code === "ENOENT") {
            reject(err);
            return;
          }
          resolve(false); // exit 1 (not found) or a transient failure
        },
      );
    });
  }

  private async poll() {
    if (this.stopped) return;
    try {
      const present = await this.wlrctlFind(`app_id:${POE_APP_ID}`);
      const focused = present
        ? await this.wlrctlFind(`app_id:${POE_APP_ID}`, "state:focused")
        : false;
      this.apply(present, focused);
    } catch {
      if (!this.warnedMissing) {
        this.warnedMissing = true;
        console.error(
          "[LabwcTracker] `wlrctl` not found. Install it: sudo dnf install wlrctl",
        );
      }
    }
    if (!this.stopped) {
      this.timer = setTimeout(() => {
        this.poll().catch(() => {});
      }, POLL_MS);
    }
  }

  private apply(present: boolean, focused: boolean) {
    if (present && !this.isPresent) {
      // Fullscreen/borderless game: use the whole output.
      // Order matches the KDE tracker: geometry, then present.
      const b = screen.getPrimaryDisplay().bounds;
      this.bounds = { x: b.x, y: b.y, width: b.width, height: b.height };
      // Placeholder until step 5: popup opens at the centre of the output.
      this.cursor = {
        x: Math.round(b.x + b.width / 2),
        y: Math.round(b.y + b.height / 2),
      };
      this.emit("geometry", this.bounds);
      this.isPresent = true;
      this.emit("present", true);
    }
    if (focused !== this.isFocused) {
      this.isFocused = focused;
      this.emit("focus", focused);
    }
    if (!present && this.isPresent) {
      this.isPresent = false;
      this.emit("present", false);
    }
  }
}
