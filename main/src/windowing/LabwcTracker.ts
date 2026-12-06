import { EventEmitter } from "events";
import { execFile } from "child_process";
import { app, screen } from "electron";
import { uIOhook } from "uiohook-napi";
import type { UiohookMouseEvent } from "uiohook-napi";
import type { Rect, HotkeyDef } from "./WaylandTracker";
import type { CompositorTracker } from "./CompositorTracker";
import { EvdevHotkeys } from "../shortcuts/EvdevHotkeys";
import { debugLog } from "../debug";

// With no pointer position, the price check docks next to the inventory
// (right half of the screen). EE2_POPUP_SIDE=left docks it next to the stash.
const FALLBACK_X = process.env.EE2_POPUP_SIDE === "left" ? 0.25 : 0.75;

// Proton reports PoE2 with this app-id. Override with EE2_POE_APP_ID if needed.
const POE_APP_ID = process.env.EE2_POE_APP_ID || "steam_app_2694490";
const POLL_MS = 250;

/**
 * Tracker for labwc / Tessel (wlroots).
 *
 * Focus/presence: polling `wlrctl`.
 * Hotkeys: passive evdev listener (EvdevHotkeys). Shortcuts.ts decides whether
 * to act on them (only while the game is focused).
 * Planned:
 *  - cursor position near the item
 *  - replace polling with a wlr-foreign-toplevel helper if polling isn't good enough
 */
export class LabwcTracker extends EventEmitter implements CompositorTracker {
  bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  isFocused = false;
  isPresent = false;
  cursor = { x: 0, y: 0 };

  private evdev = new EvdevHotkeys();
  private cursorKnown = false;

  // The game runs under XWayland, which reports the pointer position (global
  // layout coordinates) while the pointer is over the game. uIOhook sees those
  // events, so use them as the cursor position for popup placement.
  private onMouse = (e: UiohookMouseEvent) => {
    const b = this.bounds;
    if (
      b.width > 0 &&
      (e.x < b.x || e.y < b.y || e.x >= b.x + b.width || e.y >= b.y + b.height)
    ) {
      return; // outside the output we cover: not trustworthy
    }
    if (!this.cursorKnown) debugLog("[LabwcTracker] pointer tracking active");
    this.cursorKnown = true;
    this.cursor = { x: e.x, y: e.y };
  };

  private timer?: NodeJS.Timeout;
  private stopped = false;
  private warnedMissing = false;

  constructor(private title: string) {
    super();
    this.evdev.on("hotkey", (id: string) => {
      debugLog("[LabwcTracker] hotkey", id);
      this.emit("hotkey", id);
    });
    this.evdev.on("modifier-up", (name: string) => {
      this.emit("modifier-up", name);
    });
  }

  isModifierHeld(name: string): boolean {
    return this.evdev.isModifierHeld(name);
  }

  // Closing the overlay does not hand keyboard focus back on its own here,
  // so ask the compositor to focus the game.
  focusGame() {
    execFile(
      "wlrctl",
      ["toplevel", "focus", `app_id:${POE_APP_ID}`],
      { timeout: 1000 },
      (err) => {
        if (err) console.error("[LabwcTracker] focusGame failed:", err.message);
      },
    );
  }

  setShortcuts(list: HotkeyDef[]) {
    this.evdev.setShortcuts(list);
    debugLog(`[LabwcTracker] ${list.length} hotkeys set`);
  }

  async start() {
    this.stopped = false;
    this.evdev.start();
    uIOhook.on("mousemove", this.onMouse);
    uIOhook.on("mousedown", this.onMouse);
    app.once("will-quit", () => {
      this.stop();
    });
    debugLog(
      `[LabwcTracker] polling wlrctl every ${POLL_MS}ms for app-id "${POE_APP_ID}" (title "${this.title}")`,
    );
    this.poll().catch(() => {});
  }

  stop() {
    this.stopped = true;
    this.evdev.stop();
    uIOhook.removeListener("mousemove", this.onMouse);
    uIOhook.removeListener("mousedown", this.onMouse);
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
      // Until the pointer has been seen: the price check picks its side
      // (inventory = right, stash = left) from which half the cursor is in.
      if (!this.cursorKnown) {
        this.cursor = {
          x: Math.round(b.x + b.width * FALLBACK_X),
          y: Math.round(b.y + b.height / 2),
        };
      }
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
