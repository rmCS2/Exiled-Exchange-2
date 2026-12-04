import { EventEmitter } from "events";
import fs from "fs/promises";
import path from "path";
import { app } from "electron";
import * as dbus from "dbus-next";

const SERVICE = "org.exiled.ExiledExchange2";
const OBJECT = "/Tracker";
const IFACE = "org.exiled.ExiledExchange2.Tracker";
const SCRIPT_NAME = "exiled-exchange-2-tracker";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
// id = our internal shortcut string ("Ctrl + D"), qt = KWin format ("Ctrl+D")
export interface HotkeyDef {
  id: string;
  qt: string;
}

class TrackerInterface extends dbus.interface.Interface {
  constructor(private tracker: WaylandTracker) {
    super(IFACE);
  }
  Geometry(x: number, y: number, width: number, height: number) {
    this.tracker.setGeometry({ x, y, width, height });
  }
  Focus(active: boolean) {
    this.tracker.setFocus(active);
  }
  Present(present: boolean) {
    this.tracker.setPresent(present);
  }
  Hello(msg: string) {
    console.log("[WaylandTracker] kwin script says:", msg);
  }
  Hotkey(id: string, x: number, y: number) {
    this.tracker.onHotkey(id, x, y);
  }
}
TrackerInterface.configureMembers({
  methods: {
    Geometry: { inSignature: "iiii" },
    Focus: { inSignature: "b" },
    Present: { inSignature: "b" },
    Hello: { inSignature: "s" },
    Hotkey: { inSignature: "sii" },
  },
});

function buildKwinScript(title: string, shortcuts: HotkeyDef[]) {
  return `
var SERVICE = ${JSON.stringify(SERVICE)};
var OBJECT = ${JSON.stringify(OBJECT)};
var IFACE = ${JSON.stringify(IFACE)};
var TITLE = ${JSON.stringify(title)};
var SHORTCUTS = ${JSON.stringify(shortcuts)};
var poe = null;

function isPoe(w) {
  return w.caption === TITLE || String(w.resourceClass) === "steam_app_2694490";
}
function sendGeom(w) {
  var g = w.frameGeometry;
  callDBus(SERVICE, OBJECT, IFACE, "Geometry",
    Math.round(g.x), Math.round(g.y), Math.round(g.width), Math.round(g.height));
}
function sendFocus(a) { callDBus(SERVICE, OBJECT, IFACE, "Focus", !!a); }
function sendPresent(p) { callDBus(SERVICE, OBJECT, IFACE, "Present", !!p); }

function adopt(w) {
  if (poe === w) return;
  poe = w;
  w.frameGeometryChanged.connect(function () { if (poe === w) sendGeom(w); });
  w.activeChanged.connect(function () { if (poe === w) sendFocus(w.active); });
  sendPresent(true);
  sendGeom(w);
  sendFocus(w.active);
}
function consider(w) {
  if (isPoe(w)) {
    adopt(w);
  } else {
    w.captionChanged.connect(function () { if (isPoe(w)) adopt(w); });
  }
}

var list = workspace.windowList();
for (var i = 0; i < list.length; i++) consider(list[i]);
workspace.windowAdded.connect(consider);
workspace.windowRemoved.connect(function (w) {
  if (w !== poe) return;
  poe = null;
  var all = workspace.windowList();
  for (var i = 0; i < all.length; i++) {
    if (all[i] !== w && isPoe(all[i])) { adopt(all[i]); return; }
  }
  sendFocus(false);
  sendPresent(false);
});

for (var s = 0; s < SHORTCUTS.length; s++) {
  (function (def, idx) {
    registerShortcut("exiled-exchange-2-hk-" + idx, "Exiled Exchange 2: " + def.id, def.qt, function () {
      var p = workspace.cursorPos;
      callDBus(SERVICE, OBJECT, IFACE, "Hotkey", def.id, Math.round(p.x), Math.round(p.y));
    });
  })(SHORTCUTS[s], s);
}
callDBus(SERVICE, OBJECT, IFACE, "Hello", "script loaded (" + SHORTCUTS.length + " hotkeys)");
`;
}

export class WaylandTracker extends EventEmitter {
  bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  isFocused = false;
  isPresent = false;
  cursor = { x: 0, y: 0 };

  private shortcuts: HotkeyDef[] = [];
  private bus?: dbus.MessageBus;
  private startPromise?: Promise<void>;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private title: string) {
    super();
  }

  setGeometry(r: Rect) {
    this.bounds = r;
    this.emit("geometry", r);
  }
  setFocus(a: boolean) {
    this.isFocused = a;
    this.emit("focus", a);
  }
  setPresent(p: boolean) {
    this.isPresent = p;
    this.emit("present", p);
  }
  onHotkey(id: string, x: number, y: number) {
    console.log("[WaylandTracker] hotkey", id);
    this.cursor = { x, y };
    this.emit("hotkey", id);
  }

  start() {
    if (!this.startPromise) this.startPromise = this.doStart();
    return this.startPromise;
  }

  setShortcuts(list: HotkeyDef[]) {
    this.shortcuts = list;
    if (!this.startPromise) return; // start() will use the stored list
    this.chain = this.chain
      .then(() => this.startPromise)
      .then(() => this.reload())
      .catch((e) => console.error("[WaylandTracker] reload failed", e));
  }

  private async doStart() {
    this.bus = dbus.sessionBus();
    await this.bus.requestName(SERVICE, 0);
    this.bus.export(OBJECT, new TrackerInterface(this));
    await this.reload();
    app.once("will-quit", () => void this.stop());
  }

  private async scripting() {
    const obj = await this.bus!.getProxyObject("org.kde.KWin", "/Scripting");
    return obj.getInterface("org.kde.kwin.Scripting");
  }

  // KWin does not drop the actions a script registered when it is unloaded,
  // so remove stale ones explicitly before loading a fresh set.
  private async clearStaleActions() {
    try {
      const obj = await this.bus!.getProxyObject(
        "org.kde.kglobalaccel",
        "/kglobalaccel",
      );
      const iface = obj.getInterface("org.kde.KGlobalAccel");
      for (let i = 0; i < 40; i++) {
        try {
          await iface.unregister("kwin", `exiled-exchange-2-hk-${i}`);
        } catch {
          /* not registered */
        }
      }
    } catch (e) {
      console.warn("[WaylandTracker] could not clear old shortcuts", e);
    }
  }

  private async reload() {
    const scripting = await this.scripting();
    try {
      await scripting.unloadScript(SCRIPT_NAME);
    } catch {
      /* not loaded */
    }
    await this.clearStaleActions();

    const file = path.join(app.getPath("userData"), "kwin-poe-tracker.js");
    await fs.writeFile(file, buildKwinScript(this.title, this.shortcuts));

    const reply = await this.bus!.call(
      new dbus.Message({
        destination: "org.kde.KWin",
        path: "/Scripting",
        interface: "org.kde.kwin.Scripting",
        member: "loadScript",
        signature: "ss",
        body: [file, SCRIPT_NAME],
      }),
    );
    const id = reply?.body[0] as number;
    const scriptObj = await this.bus!.getProxyObject(
      "org.kde.KWin",
      `/Scripting/Script${id}`,
    );
    await scriptObj.getInterface("org.kde.kwin.Script").run();
    console.log(
      `[WaylandTracker] KWin script loaded, id ${id}, ${this.shortcuts.length} hotkeys`,
    );
  }

  async stop() {
    try {
      const scripting = await this.scripting();
      await scripting.unloadScript(SCRIPT_NAME);
    } catch {
      /* ignore */
    }
    this.bus?.disconnect();
  }
}
