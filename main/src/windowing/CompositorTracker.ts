import type { EventEmitter } from "events";
import { WAYLAND_BACKEND } from "../shortcuts/InputSynth";
import { WaylandTracker } from "./WaylandTracker";
import type { Rect, HotkeyDef } from "./WaylandTracker";
import { LabwcTracker } from "./LabwcTracker";

/**
 * What GameWindow needs from a Wayland compositor backend.
 * Events: "focus" (boolean), "geometry" (Rect), "present" (boolean),
 * "hotkey" (string id).
 */
export interface CompositorTracker extends EventEmitter {
  bounds: Rect;
  isFocused: boolean;
  isPresent: boolean;
  cursor: { x: number; y: number };
  setShortcuts(list: HotkeyDef[]): void;
  start(): Promise<void>;
}

export function createCompositorTracker(
  title: string,
): CompositorTracker | undefined {
  switch (WAYLAND_BACKEND) {
    case "kde":
      return new WaylandTracker(title);
    case "labwc":
      return new LabwcTracker(title);
    default:
      return undefined;
  }
}
