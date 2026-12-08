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

// On Tessel, render on the GPU by default. Set APT_SOFTWARE=1 to go back to
// software rendering if the overlay flickers or its background turns black.
const USE_GPU = IS_LABWC_WAYLAND && !process.env.APT_SOFTWARE
if (process.platform !== 'darwin' && !USE_GPU) {
  app.disableHardwareAcceleration()
}

// On Tessel the session's font DPI (e.g. 105/96 = 1.09375) becomes Chromium's
// device scale factor, so the overlay is drawn larger than the screen and
// everything lands too far right and down. Force 1:1 pixels.
if (IS_LABWC_WAYLAND) {
  app.commandLine.appendSwitch('force-device-scale-factor', '1')

  // Run the network service (and the GPU service, in software mode) inside the
  // main process to save memory. APT_SEPARATE_PROCESSES=1 turns this off.
  if (!process.env.APT_SEPARATE_PROCESSES) {
    if (!USE_GPU) app.commandLine.appendSwitch('in-process-gpu')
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
