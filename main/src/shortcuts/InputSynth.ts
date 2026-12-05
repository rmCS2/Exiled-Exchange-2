import { spawn, ChildProcess } from "child_process";
import fs from "fs";

export type WaylandBackend = "kde" | "labwc" | null;

function detectWaylandBackend(): WaylandBackend {
  if (process.platform !== "linux" || !process.env.WAYLAND_DISPLAY) return null;

  // Manual override, e.g. EE2_WAYLAND_BACKEND=labwc (or "none" to disable)
  const forced = (process.env.EE2_WAYLAND_BACKEND || "").toLowerCase();
  if (forced === "kde" || forced === "labwc") return forced;
  if (forced === "none") return null;

  // KDE detection is unchanged from the original wayland-support branch.
  if ((process.env.XDG_CURRENT_DESKTOP || "").toUpperCase().includes("KDE")) {
    return "kde";
  }
  const desktop = [
    process.env.XDG_CURRENT_DESKTOP,
    process.env.XDG_SESSION_DESKTOP,
  ]
    .join(":")
    .toUpperCase();
  if (desktop.includes("TESSEL") || desktop.includes("LABWC")) return "labwc";
  return null;
}

export const WAYLAND_BACKEND = detectWaylandBackend();
export const IS_KDE_WAYLAND = WAYLAND_BACKEND === "kde";
export const IS_LABWC_WAYLAND = WAYLAND_BACKEND === "labwc";
// Any supported Wayland desktop: use for things that don't depend on the
// compositor (Wayland clipboard, ydotool input).
export const IS_WAYLAND_HOST = WAYLAND_BACKEND !== null;

// Linux input-event codes (linux/input-event-codes.h)
export const NAME_TO_EVDEV: Record<string, number> = {
  Ctrl: 29, Shift: 42, Alt: 56, Meta: 125,
  Escape: 1, Enter: 28, Space: 57, Tab: 15, Backspace: 14, Delete: 111,
  Home: 102, End: 107, PageUp: 104, PageDown: 109,
  ArrowUp: 103, ArrowDown: 108, ArrowLeft: 105, ArrowRight: 106,
  A: 30, B: 48, C: 46, D: 32, E: 18, F: 33, G: 34, H: 35, I: 23, J: 36,
  K: 37, L: 38, M: 50, N: 49, O: 24, P: 25, Q: 16, R: 19, S: 31, T: 20,
  U: 22, V: 47, W: 17, X: 45, Y: 21, Z: 44,
  "1": 2, "2": 3, "3": 4, "4": 5, "5": 6, "6": 7, "7": 8, "8": 9, "9": 10, "0": 11,
  F1: 59, F2: 60, F3: 61, F4: 62, F5: 63, F6: 64, F7: 65, F8: 66, F9: 67,
  F10: 68, F11: 87, F12: 88,
};

const DEFAULT_DELAY = 30;
let pendingDelay = DEFAULT_DELAY;
let pending: Array<{ code: number; down: boolean }> = [];
let waiters: Array<() => void> = [];
let scheduled = false;
let chain: Promise<void> = Promise.resolve();

// ydotoold listens on a Unix DATAGRAM socket, which Node can't open directly.
// A tiny long-lived python3 helper forwards our 24-byte input_event structs
// (one datagram each) so there's no process spawn or pacing per command.
const HELPER_PY = `
import socket, sys
s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
s.connect(sys.argv[1])
r = sys.stdin.buffer
while True:
    b = r.read(24)
    if len(b) < 24:
        break
    s.send(b)
`;

let helper: ChildProcess | undefined;
let helperBroken = false;
let loggedPath = false;

function findSocket(): string | undefined {
  const candidates = [
    process.env.YDOTOOL_SOCKET,
    process.env.XDG_RUNTIME_DIR
      ? `${process.env.XDG_RUNTIME_DIR}/.ydotool_socket`
      : undefined,
    "/tmp/.ydotool_socket",
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

function getHelper(): ChildProcess | undefined {
  if (helperBroken) return undefined;
  if (helper && helper.exitCode === null && helper.stdin?.writable) {
    return helper;
  }
  const sock = findSocket();
  if (!sock) {
    console.log("[InputSynth] no ydotoold socket found, using slow path");
    helperBroken = true;
    return undefined;
  }
  const child = spawn("python3", ["-u", "-c", HELPER_PY, sock], {
    stdio: ["pipe", "ignore", "inherit"],
  });
  child.on("error", (e) => {
    console.log("[InputSynth] helper failed:", e.message);
    helperBroken = true;
    helper = undefined;
  });
  child.on("exit", () => {
    if (helper === child) helper = undefined;
  });
  child.stdin?.on("error", () => {});
  helper = child;
  if (!loggedPath) {
    console.log("[InputSynth] fast path via", sock);
    loggedPath = true;
  }
  return child;
}

// struct input_event on 64-bit Linux: timeval (16) + type u16 + code u16 + value i32.
// One datagram = one event, so every key event is followed by its own SYN_REPORT.
function eventBuffer(events: Array<{ code: number; down: boolean }>) {
  const buf = Buffer.alloc(events.length * 2 * 24);
  let off = 0;
  for (const e of events) {
    buf.writeUInt16LE(1, off + 16); // EV_KEY
    buf.writeUInt16LE(e.code, off + 18);
    buf.writeInt32LE(e.down ? 1 : 0, off + 20);
    off += 48; // the second 24 bytes stay zero = EV_SYN / SYN_REPORT / 0
  }
  return buf;
}

function sendViaHelper(
  events: Array<{ code: number; down: boolean }>,
): Promise<boolean> {
  return new Promise((resolve) => {
    const h = getHelper();
    if (!h || !h.stdin) return resolve(false);
    h.stdin.write(eventBuffer(events), (err) => resolve(!err));
  });
}

function sendViaSpawn(
  events: Array<{ code: number; down: boolean }>,
  delay: number,
) {
  const args = events.map((e) => `${e.code}:${e.down ? 1 : 0}`);
  return new Promise<void>((resolve) => {
    const child = spawn(
      "ydotool",
      ["key", "--key-delay", String(delay), ...args],
      { stdio: ["ignore", "ignore", "inherit"] },
    );
    child.on("error", (e) => {
      console.error("[InputSynth] ydotool failed:", e.message);
      resolve();
    });
    child.on("exit", () => resolve());
  });
}

// Everything queued in the same JS tick goes out as ONE batch, and batches
// never overlap, so the game sees clean, ordered sequences.
function flush() {
  scheduled = false;
  const events = pending;
  const done = waiters;
  const delay = pendingDelay;
  pendingDelay = DEFAULT_DELAY;
  pending = [];
  waiters = [];
  const finish = () => done.forEach((f) => f());
  if (events.length === 0) {
    finish();
    return;
  }
  chain = chain.then(async () => {
    if (delay <= 0) {
      const ok = await sendViaHelper(events);
      if (!ok) await sendViaSpawn(events, 5); // fall back
    } else {
      await sendViaSpawn(events, delay);
    }
    finish();
  });
}

function push(name: string, down: boolean) {
  const code = NAME_TO_EVDEV[name];
  if (code === undefined) {
    console.warn("[InputSynth] unknown key name:", name);
    return;
  }
  pending.push({ code, down });
  if (!scheduled) {
    scheduled = true;
    process.nextTick(flush);
  }
}

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Tap `name` while `mods` are held. Keys queued in the same tick are sent as
 * one batch; the fastest `delay` requested in that batch is used.
 * delay 0 = fast path (no pacing at all).
 */
export function tapKey(
  name: string,
  mods: string[] = [],
  delay = DEFAULT_DELAY,
): Promise<void> {
  pendingDelay = Math.min(pendingDelay, delay);
  for (const m of mods) push(m, true);
  push(name, true);
  push(name, false);
  for (const m of [...mods].reverse()) push(m, false);
  return new Promise<void>((resolve) => waiters.push(resolve));
}

// Start the helper at launch so the first command isn't delayed by Python startup
if (IS_WAYLAND_HOST) getHelper();
