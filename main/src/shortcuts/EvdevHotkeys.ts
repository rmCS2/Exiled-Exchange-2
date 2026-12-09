import { EventEmitter } from "events";
import { spawn } from "child_process";
import type { ChildProcess } from "child_process";
import fs from "fs";
import { NAME_TO_EVDEV } from "./InputSynth";
import type { HotkeyDef } from "../windowing/CompositorTracker";
import { debugLog } from "../debug";

/**
 * Passive global hotkeys for compositors without a shortcut API (labwc).
 *
 * Reads keyboard events from /dev/input/event* (needs the `input` group).
 * It never grabs the keyboard, so the game still receives every key. It only
 * reports "hotkey" events; whether to act on them (e.g. only while the game
 * is focused) is decided by the caller.
 *
 * Each device is read through `cat`, because a blocking read on a Node file
 * stream would tie up one of libuv's few worker threads per keyboard.
 */

const EV_KEY = 1;
const EV_REP = 0x100000; // bit 20 of the EV capability mask: real keyboards
// struct input_event: timeval (16 bytes on 64-bit, 8 on 32-bit), u16 type,
// u16 code, s32 value
const EVENT_SIZE = process.arch === "x64" || process.arch === "arm64" ? 24 : 16;
const RESCAN_MS = 3000;

const MODIFIER_CODES: Record<number, string> = {
  29: "Ctrl",
  97: "Ctrl",
  42: "Shift",
  54: "Shift",
  56: "Alt",
  100: "Alt",
  125: "Meta",
  126: "Meta",
};

interface Binding {
  id: string;
  code: number;
  mods: Set<string>;
}

interface Device {
  proc: ChildProcess;
  held: Set<number>;
}

function listKeyboards(): Array<{ name: string; path: string }> {
  let text: string;
  try {
    text = fs.readFileSync("/proc/bus/input/devices", "utf8");
  } catch {
    return [];
  }
  const found: Array<{ name: string; path: string }> = [];
  for (const block of text.split("\n\n")) {
    const name = /^N: Name="(.*)"/m.exec(block)?.[1] ?? "";
    const handlers = /^H: Handlers=(.*)$/m.exec(block)?.[1];
    const ev = /^B: EV=([0-9a-f]+)/im.exec(block)?.[1];
    if (!handlers || !ev || !/\bkbd\b/.test(handlers)) continue;
    if (!(parseInt(ev, 16) & EV_REP)) continue;
    if (/ydotool/i.test(name)) continue; // our own virtual keyboard
    const event = /\b(event\d+)\b/.exec(handlers)?.[1];
    if (event) found.push({ name, path: `/dev/input/${event}` });
  }
  return found;
}

export class EvdevHotkeys extends EventEmitter {
  private bindings: Binding[] = [];
  private devices = new Map<string, Device>();
  private timer?: NodeJS.Timeout;
  private stopped = true;
  private warnedPermission = false;

  setShortcuts(list: HotkeyDef[]) {
    const bindings: Binding[] = [];
    for (const def of list) {
      const parts = def.id.split(" + ");
      const key = parts[parts.length - 1];
      const code = NAME_TO_EVDEV[key];
      if (code === undefined || key in { Ctrl: 1, Shift: 1, Alt: 1, Meta: 1 }) {
        console.warn(`[EvdevHotkeys] unsupported hotkey "${def.id}", skipped`);
        continue;
      }
      bindings.push({ id: def.id, code, mods: new Set(parts.slice(0, -1)) });
    }
    this.bindings = bindings;
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.scan();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    for (const dev of this.devices.values()) dev.proc.kill();
    this.devices.clear();
  }

  private scan() {
    if (this.stopped) return;
    for (const kb of listKeyboards()) {
      if (!this.devices.has(kb.path)) this.open(kb.path, kb.name);
    }
    this.timer = setTimeout(() => {
      this.scan();
    }, RESCAN_MS);
  }

  private open(path: string, name: string) {
    const proc = spawn("cat", [path], { stdio: ["ignore", "pipe", "pipe"] });
    const dev: Device = { proc, held: new Set() };
    this.devices.set(path, dev);
    debugLog(`[EvdevHotkeys] reading ${path} (${name})`);

    let pending = Buffer.alloc(0);
    proc.stdout?.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      let off = 0;
      while (pending.length - off >= EVENT_SIZE) {
        const type = pending.readUInt16LE(off + EVENT_SIZE - 8);
        const code = pending.readUInt16LE(off + EVENT_SIZE - 6);
        const value = pending.readInt32LE(off + EVENT_SIZE - 4);
        off += EVENT_SIZE;
        if (type === EV_KEY) this.onKey(dev, code, value);
      }
      pending = pending.subarray(off);
    });

    proc.stderr?.on("data", (d: Buffer) => {
      const msg = d.toString();
      if (/permission denied/i.test(msg) && !this.warnedPermission) {
        this.warnedPermission = true;
        console.error(
          "[EvdevHotkeys] no permission to read /dev/input. Add yourself to the input group (sudo usermod -aG input $USER), then log out and back in.",
        );
      }
    });

    proc.on("close", () => {
      // device unplugged, or we were stopped; a rescan reopens it if it is back
      if (this.devices.get(path) === dev) this.devices.delete(path);
    });
    proc.on("error", (e) => {
      console.error("[EvdevHotkeys] failed to run cat", e);
      if (this.devices.get(path) === dev) this.devices.delete(path);
    });
  }

  /** True while any physical key of this modifier ("Ctrl", "Shift", ...) is down. */
  isModifierHeld(name: string): boolean {
    for (const d of this.devices.values()) {
      for (const k of d.held) if (MODIFIER_CODES[k] === name) return true;
    }
    return false;
  }

  private onKey(dev: Device, code: number, value: number) {
    if (value === 0) {
      dev.held.delete(code);
      const mod = MODIFIER_CODES[code];
      // emitted once the last key of that modifier (left or right) is up
      if (mod && !this.isModifierHeld(mod)) this.emit("modifier-up", mod);
      return;
    }
    if (value !== 1) return; // ignore auto-repeat (2)
    dev.held.add(code);
    if (code in MODIFIER_CODES) return;

    const mods = new Set<string>();
    for (const d of this.devices.values()) {
      for (const k of d.held) {
        const m = MODIFIER_CODES[k];
        if (m) mods.add(m);
      }
    }
    for (const b of this.bindings) {
      if (b.code !== code || b.mods.size !== mods.size) continue;
      let same = true;
      for (const m of b.mods) if (!mods.has(m)) same = false;
      if (same) {
        this.emit("hotkey", b.id);
        return;
      }
    }
  }
}
