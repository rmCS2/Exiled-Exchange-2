import { Rectangle, Point, screen } from "electron";
import { uIOhook, UiohookMouseEvent } from "uiohook-napi";
import type { OverlayWindow } from "./OverlayWindow";
import type { ServerEvents } from "../server";
import type { GameWindow } from "./GameWindow";
import { IS_LABWC_WAYLAND } from "../shortcuts/InputSynth";
import { debugLog } from "../debug";

export class WidgetAreaTracker {
  private holdKey!: string;
  private from!: Point;
  private area!: Rectangle;
  private closeThreshold!: number;
  // labwc: the popup is shown while the hold key (Ctrl/Alt) is held and closes
  // when it is released. Raw mouse tracking isn't available there.
  private holdTracking = false;
  constructor(
    private server: ServerEvents,
    private overlay: OverlayWindow,
    private poeWindow?: GameWindow,
  ) {
    if (IS_LABWC_WAYLAND) {
      this.poeWindow?.onModifierUp((name) => {
        if (this.holdTracking && name === this.holdKey) {
          debugLog(`[WidgetAreaTracker] ${name} released, closing popup`);
          this.closeOnRelease();
        }
      });
    }
    this.server.onEventAnyClient("OVERLAY->MAIN::track-area", (opts) => {
      this.holdKey = opts.holdKey;

      if (IS_LABWC_WAYLAND) {
        this.removeListeners();
        this.holdTracking = true;
        const held = this.poeWindow?.isModifierHeld(this.holdKey);
        debugLog(
          `[WidgetAreaTracker] popup tracked, hold key ${this.holdKey} held: ${String(held)}`,
        );
        // already released by the time the popup arrived: close right away
        if (held === false) {
          this.closeOnRelease();
        }
        return;
      }

      if (process.platform === "win32") {
        this.closeThreshold = opts.closeThreshold * opts.dpr;
        this.from = screen.dipToScreenPoint(opts.from);
        // NOTE: bug in electron accepting only integers
        this.area = screen.dipToScreenRect(null, roundRect(opts.area));
      } else if (process.platform === "linux") {
        this.closeThreshold = opts.closeThreshold * opts.dpr;

        const display = screen.getDisplayNearestPoint(opts.from);
        const scaleX = (value: number) =>
          scaleNumberByDisplay(
            value,
            display.bounds.x,
            display.nativeOrigin.x,
            display.scaleFactor,
          );
        const scaleY = (value: number) =>
          scaleNumberByDisplay(
            value,
            display.bounds.y,
            display.nativeOrigin.y,
            display.scaleFactor,
          );

        // scale coordinates using the display scale factor.
        this.from = {
          x: scaleX(opts.from.x),
          y: scaleY(opts.from.y),
        };

        this.area = roundRect({
          x: scaleX(opts.area.x),
          y: scaleY(opts.area.y),
          width: opts.area.width * display.scaleFactor,
          height: opts.area.height * display.scaleFactor,
        });
      } else {
        this.closeThreshold = opts.closeThreshold;
        this.from = opts.from;
        this.area = opts.area;
      }

      this.removeListeners();
      uIOhook.addListener("mousemove", this.handleMouseMove);
      uIOhook.addListener("mousedown", this.handleMouseDown);
    });
  }

  private closeOnRelease() {
    this.holdTracking = false;
    if (this.overlay.isInteractable) return;
    this.server.sendEventTo("broadcast", {
      name: "MAIN->OVERLAY::hide-exclusive-widget",
      payload: undefined,
    });
  }

  removeListeners() {
    this.holdTracking = false;
    uIOhook.removeListener("mousemove", this.handleMouseMove);
    uIOhook.removeListener("mousedown", this.handleMouseDown);
  }

  private readonly handleMouseMove = (e: UiohookMouseEvent) => {
    const modifier = e.ctrlKey ? "Ctrl" : e.altKey ? "Alt" : undefined;
    if (!this.overlay.isInteractable && modifier !== this.holdKey) {
      const distance = Math.hypot(e.x - this.from.x, e.y - this.from.y);
      if (distance > this.closeThreshold) {
        this.server.sendEventTo("broadcast", {
          name: "MAIN->OVERLAY::hide-exclusive-widget",
          payload: undefined,
        });
        this.removeListeners();
      }
    } else if (isPointInsideRect(e, this.area)) {
      this.overlay.assertOverlayActive();
    } else if (this.overlay.isInteractable) {
      this.removeListeners();
      this.overlay.assertGameActive();
    }
  };

  private readonly handleMouseDown = (e: UiohookMouseEvent) => {
    if (isPointInsideRect(e, this.area)) {
      this.removeListeners();
      this.overlay.assertOverlayActive();
    }
  };
}

function isPointInsideRect(point: Point, rect: Rectangle) {
  return (
    point.x > rect.x &&
    point.x < rect.x + rect.width &&
    point.y > rect.y &&
    point.y < rect.y + rect.height
  );
}

function roundRect(rect: Rectangle) {
  // NOTE: bug in electron accepting only integers
  return {
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}
function scaleNumberByDisplay(
  value: number,
  boundValue: number,
  nativeValue: number,
  scaleFactor: number,
) {
  return (value - boundValue + nativeValue) * scaleFactor;
}
