import { BrowserWindow } from "electron";

// A 1x1 transparent window that CAN take keyboard focus. The main overlay is
// non-focusable (so KWin draws it above the game), which means it never gets
// key events; while the overlay is interactive we focus this instead.
export class InputProxy {
  private win: BrowserWindow;

  constructor() {
    this.win = new BrowserWindow({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      show: false,
      frame: false,
      transparent: true,
      focusable: true,
      skipTaskbar: true,
      hasShadow: false,
      resizable: false,
    });
    this.win.setIgnoreMouseEvents(true);
    this.win.loadURL("about:blank");
  }

  get webContents() {
    return this.win.webContents;
  }

  show() {
    if (this.win.isDestroyed()) return;
    this.win.show();
    this.win.focus();
  }

  hide() {
    if (this.win.isDestroyed() || !this.win.isVisible()) return;
    this.win.hide();
  }
}
