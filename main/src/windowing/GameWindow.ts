import { screen } from 'electron'
import type { BrowserWindow } from 'electron'
import { EventEmitter } from 'events'
import { OverlayController, AttachEvent } from 'electron-overlay-window'
import { createCompositorTracker } from './CompositorTracker'
import type { CompositorTracker, HotkeyDef } from './CompositorTracker'
import { IS_LABWC_WAYLAND, IS_WAYLAND_HOST } from '../shortcuts/InputSynth'
import { debugLog } from '../debug'

export interface GameWindow {
  on: (event: 'active-change', listener: (isActive: boolean) => void) => this
}
export class GameWindow extends EventEmitter {
  private _isActive = false
  private _isTracking = false
  private wayland?: CompositorTracker
  private modifierUpListeners: Array<(name: string) => void> = []
  private window?: BrowserWindow
  private attachCb?: (hasAccess: boolean | undefined) => void
  private hotkeyListener?: (shortcut: string) => void
  private pendingShortcuts: HotkeyDef[] = []

  get bounds() {
    return this.wayland ? this.wayland.bounds : OverlayController.targetBounds
  }

  get isActive() {
    return this._isActive
  }

  set isActive(active: boolean) {
    if (this.isActive !== active) {
      this._isActive = active
      this.emit('active-change', this._isActive)
    }
  }

  get uiSidebarWidth() {
    // sidebar is 370px at 800x600
    const ratio = 370 / 600
    return Math.round(this.bounds.height * ratio)
  }

  attach(window: BrowserWindow | undefined, title: string) {
    if (this._isTracking) return
    this._isTracking = true
    this.window = window

    const tracker = createCompositorTracker(title)
    if (tracker) {
      this.wayland = tracker
      tracker.on('focus', (a: boolean) => {
        debugLog('[GameWindow] focus', a)
        if (a && IS_LABWC_WAYLAND) {
          // Whenever the game has focus the overlay must not capture the
          // mouse, whatever state a hotkey race left it in (invisible wall).
          window?.setIgnoreMouseEvents(true)
          window?.setFocusable(false)
        }
        this.isActive = a
      })
      tracker.on('geometry', (r) => {
        debugLog('[GameWindow] geometry', r)
        window?.setBounds(r)
      })
      tracker.on('present', (p: boolean) => {
        debugLog('[GameWindow] present', p)
        if (p) {
          window?.setIgnoreMouseEvents(true)
          window?.setAlwaysOnTop(true, 'screen-saver')
          window?.showInactive()
          // The window rule resizes the window, but on Wayland the client can end up
          // keeping its own 800x600 size. Ask again once it is mapped.
          const fit = () => {
            if (!window || window.isDestroyed()) return
            window.setBounds(tracker.bounds)
            debugLog('[GameWindow] window bounds', window.getBounds())
          }
          setTimeout(fit, 150)
          setTimeout(fit, 600)
          this.attachCb?.(true)
        } else {
          window?.hide()
        }
      })
      tracker.on('hotkey', (s: string) => this.hotkeyListener?.(s))
      tracker.on('modifier-up', (name: string) => {
        for (const cb of this.modifierUpListeners) cb(name)
      })
      tracker.setShortcuts(this.pendingShortcuts)
      tracker.start().catch((e) => {
        console.error('[CompositorTracker] failed to start', e)
      })
      return
    }

    OverlayController.events.on('focus', () => {
      this.isActive = true
    })
    OverlayController.events.on('blur', () => {
      this.isActive = false
    })
    OverlayController.attachByTitle(window, title, {
      hasTitleBarOnMac: true
    })
  }

  onAttach(cb: (hasAccess: boolean | undefined) => void) {
    if (IS_WAYLAND_HOST) {
      this.attachCb = cb
      return
    }
    OverlayController.events.on('attach', (e: AttachEvent) => {
      cb(e.hasAccess)
    })
  }

  onHotkey(cb: (shortcut: string) => void) {
    this.hotkeyListener = cb
  }

  setShortcuts(list: HotkeyDef[]) {
    this.pendingShortcuts = list
    this.wayland?.setShortcuts(list)
  }

  /** Modifier released (compositor backends that can see raw keys only). */
  onModifierUp(cb: (name: string) => void) {
    // registered before attach() creates the tracker, so keep a list
    this.modifierUpListeners.push(cb)
  }

  /** undefined when the backend can't tell. */
  isModifierHeld(name: string): boolean | undefined {
    return this.wayland?.isModifierHeld?.(name)
  }

  getCursorPoint() {
    return this.wayland ? this.wayland.cursor : screen.getCursorScreenPoint()
  }

  activateOverlay() {
    if (this.wayland) {
      this.window?.setFocusable(true)
      this.window?.setIgnoreMouseEvents(false)
      this.window?.focus()
    } else {
      OverlayController.activateOverlay()
    }
  }

  focusTarget() {
    if (this.wayland) {
      this.window?.setIgnoreMouseEvents(true)
      this.window?.setFocusable(false)
      this.wayland.focusGame?.()
    } else {
      OverlayController.focusTarget()
    }
  }

  screenshot() {
    if (this.wayland) return Buffer.alloc(0) // OCR not supported on Wayland
    return OverlayController.screenshot()
  }
}
