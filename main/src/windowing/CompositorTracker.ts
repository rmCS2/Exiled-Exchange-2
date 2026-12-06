import type { EventEmitter } from "events";
import { WAYLAND_BACKEND } from "../shortcuts/InputSynth";
import { LabwcTracker } from "./LabwcTracker";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// id = EE2's own shortcut string, e.g. "Ctrl + D"
export interface HotkeyDef {
  id: string;
}

/**
 * What GameWindow needs from a Wayland compositor backend.
 * Events: "focus" (boolean), "geometry" (Rect), "present" (boolean),
 * "hotkey" (string id), "modifier-up" (modifier name, optional).
 */
export interface CompositorTracker extends EventEmitter {
  bounds: Rect;
  isFocused: boolean;
  isPresent: boolean;
  cursor: { x: number; y: number };
  setShortcuts: (list: HotkeyDef[]) => void;
  start: () => Promise<void>;
  /** Optional: only backends that can see raw modifier state implement these. */
  isModifierHeld?: (name: string) => boolean;
  /** Optional: give keyboard focus back to the game window. */
  focusGame?: () => void;
}

export function createCompositorTracker(
  title: string,
): CompositorTracker | undefined {
  switch (WAYLAND_BACKEND) {
    case "labwc":
      return new LabwcTracker(title);
    default:
      return undefined;
  }
}
