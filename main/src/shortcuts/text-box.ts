import { uIOhook, UiohookKey as Key } from 'uiohook-napi'
import process from 'process'
import { IS_WAYLAND_HOST, tapKey, sleep } from './InputSynth'
import type { HostClipboard } from './HostClipboard'
import type { OverlayWindow } from '../windowing/OverlayWindow'

const PLACEHOLDER_LAST = '@last'
const AUTO_CLEAR = [
  '#', // Global
  '%', // Party
  '@', // Whisper
  '$', // Trade
  '&', // Guild
  '/' // Command
]

// ms between key events on Wayland. Lower = faster chat commands, but if the
// game starts dropping Ctrl in Ctrl+V (typing a "v"), raise this.
const CHAT_KEY_DELAY = 0

type KeyName = keyof typeof Key

function tap (name: KeyName, mods: KeyName[] = []) {
  if (IS_WAYLAND_HOST) {
    void tapKey(String(name), mods.map(String), CHAT_KEY_DELAY)
  } else {
    uIOhook.keyTap(Key[name], mods.map((m) => Key[m]))
  }
}

export function typeInChat (text: string, send: boolean, clipboard: HostClipboard) {
  clipboard.restoreShortly((clipboard) => {
    const modifiers: KeyName[] = process.platform === 'darwin' ? ['Meta'] : ['Ctrl']

    if (text.startsWith(PLACEHOLDER_LAST)) {
      text = text.slice(`${PLACEHOLDER_LAST} `.length)
      clipboard.writeText(text)
      tap('Enter', modifiers)
    } else if (text.endsWith(PLACEHOLDER_LAST)) {
      text = text.slice(0, -PLACEHOLDER_LAST.length)
      clipboard.writeText(text)
      tap('Enter', modifiers)
      tap('Home')
      // press twice to focus input when using controller
      tap('Home')
      tap('Delete')
    } else {
      clipboard.writeText(text)
      tap('Enter')
      if (!AUTO_CLEAR.includes(text[0])) {
        tap('A', modifiers)
      }
    }

    tap('V', modifiers)

    if (send) {
      tap('Enter')
      // On Wayland/Proton the chat closes by itself after sending, so the
      // "restore last chat" sequence would re-send the message.
      // (verified on Path of Exile 2 only: check it on Path of Exile)
      if (!IS_WAYLAND_HOST) {
        // restore the last chat
        tap('Enter')
        tap('ArrowUp')
        tap('ArrowUp')
        tap('Escape')
      }
    }
  })
}

export function stashSearch (
  text: string,
  clipboard: HostClipboard,
  overlay: OverlayWindow
) {
  clipboard.restoreShortly((clipboard) => {
    overlay.assertGameActive()
    clipboard.writeText(text)

    const run = () => {
      tap('F', ['Ctrl'])
      tap('V', [process.platform === 'darwin' ? 'Meta' : 'Ctrl'])
      tap('Enter')
    }
    if (IS_WAYLAND_HOST) {
      // give focus a moment to return to the game first
      void sleep(100).then(run)
    } else {
      run()
    }
  })
}
