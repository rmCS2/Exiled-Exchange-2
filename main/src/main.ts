'use strict'

import { app } from 'electron'
import { uIOhook } from 'uiohook-napi'
import os from 'node:os'
import { startServer, eventPipe, server } from './server'
import { Logger } from './RemoteLogger'
import { GameWindow } from './windowing/GameWindow'
import { OverlayWindow } from './windowing/OverlayWindow'
import { GameConfig } from './host-files/GameConfig'
import { Shortcuts } from './shortcuts/Shortcuts'
import { AppUpdater } from './AppUpdater'
import { AppTray } from './AppTray'
import { OverlayVisibility } from './windowing/OverlayVisibility'
import { GameLogWatcher } from './host-files/GameLogWatcher'
import { HttpProxy } from './proxy'
import { IS_LABWC_WAYLAND } from './shortcuts/InputSynth'

if (!app.requestSingleInstanceLock()) {
  app.exit()
}

// APT_GPU=1 (Tessel only): experiment with hardware rendering instead of the
// software compositor, which could lower CPU and memory use.
const TRY_GPU = IS_LABWC_WAYLAND && !!process.env.APT_GPU
if (process.platform !== 'darwin' && !TRY_GPU) {
  app.disableHardwareAcceleration()
}

// On Tessel the session's font DPI (e.g. 105/96 = 1.09375) becomes Chromium's
// device scale factor, so the overlay is drawn larger than the screen and
// everything lands too far right and down. Force 1:1 pixels.
if (IS_LABWC_WAYLAND) {
  app.commandLine.appendSwitch('force-device-scale-factor', '1')

  // Run the GPU and network services inside the main process instead of as two
  // extra processes (saves a few tens of MB). Set APT_SEPARATE_PROCESSES=1 to
  // turn this off if it causes flicker or crashes.
  if (!process.env.APT_SEPARATE_PROCESSES && !TRY_GPU) {
    app.commandLine.appendSwitch('in-process-gpu')
    app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2')
  }
}
app.enableSandbox()

let tray: AppTray

app.on('ready', async () => {
  tray = new AppTray(eventPipe)
  const logger = new Logger(eventPipe)
  const gameLogWatcher = new GameLogWatcher(eventPipe, logger)
  const gameConfig = new GameConfig(eventPipe, logger)
  const poeWindow = new GameWindow()
  const appUpdater = new AppUpdater(eventPipe)
  const _httpProxy = new HttpProxy(server, logger)

  setTimeout(
    async () => {
      const overlay = new OverlayWindow(eventPipe, logger, poeWindow)
      new OverlayVisibility(eventPipe, overlay, gameConfig)
      const shortcuts = await Shortcuts.create(logger, overlay, poeWindow, gameConfig, eventPipe)
      eventPipe.onEventAnyClient('CLIENT->MAIN::update-host-config', (cfg) => {
        overlay.updateOpts(cfg.overlayKey, cfg.windowTitle)
        shortcuts.updateActions(cfg.shortcuts, cfg.stashScroll, cfg.logKeys, cfg.restoreClipboard, cfg.language)
        gameLogWatcher.restart(cfg.clientLog ?? '')
        gameConfig.readConfig(cfg.gameConfig ?? '')
        appUpdater.checkAtStartup()
        tray.overlayKey = cfg.overlayKey
      })
      uIOhook.start()
      const port = await startServer(appUpdater, logger)
      // TODO: move up (currently crashes)
      logger.write(`info ${os.type()} ${os.release} / v${app.getVersion()}`)
      overlay.loadAppPage(port)
      tray.serverPort = port
    },
    // fixes(linux): window is black instead of transparent
    process.platform === 'linux' ? 1000 : 0
  )
})
