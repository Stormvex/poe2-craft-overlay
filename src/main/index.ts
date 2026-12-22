import { app, BrowserWindow, globalShortcut, ipcMain, screen, Tray, Menu, nativeImage, shell } from 'electron'
import { join } from 'path'
import { loadSettings, saveSettings } from './settingsStore'
import type { Analysis, Settings } from '@shared/types'
import { parseItem } from '@shared/parser/itemParser'
import { analyze } from '@shared/planner/planner'
import { fetchLeagues, getPrices } from '@shared/prices/poe2scout'
import { grabItemText } from './clipboard'

let overlay: BrowserWindow | null = null
let tray: Tray | null = null
let busy = false

function settings(): Settings {
  return loadSettings()
}

function createOverlay(): BrowserWindow {
  const win = new BrowserWindow({
    width: 520,
    height: 640,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    fullscreenable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

function showOverlayNearCursor(): void {
  if (!overlay) overlay = createOverlay()
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const [w, h] = overlay.getSize()
  const x = Math.min(Math.max(cursor.x + 24, display.workArea.x), display.workArea.x + display.workArea.width - w)
  const y = Math.min(Math.max(cursor.y - 40, display.workArea.y), display.workArea.y + display.workArea.height - h)
  overlay.setPosition(Math.round(x), Math.round(y))
  overlay.showInactive()
}

async function handleHotkey(): Promise<void> {
  if (busy) return
  busy = true
  try {
    const cfg = settings()
    overlay ??= createOverlay()
    const wasVisible = overlay.isVisible()
    overlay.webContents.send('overlay:loading')
    showOverlayNearCursor()

    // Advanced description first (prefix/suffix/tier), simple copy as fallback.
    let text = await grabItemText(true, 900)
    if (!text || !/\{\s*(Prefix|Suffix)/.test(text)) text = (await grabItemText(false)) ?? text

    const item = text ? parseItem(text) : null
    if (!item) {
      // Hotkey pressed without an item under the cursor: treat as toggle and close the overlay.
      if (wasVisible) overlay.hide()
      else overlay.webContents.send('overlay:error', 'Kein Item in der Zwischenablage. Maus über ein Item im Spiel halten und Hotkey drücken.')
      return
    }
    const prices = await getPrices(cfg.league)
    const result: Analysis = analyze(item, prices, cfg.minProfitExalted)
    overlay.webContents.send('overlay:analysis', result)
  } catch (err) {
    overlay?.webContents.send('overlay:error', String((err as Error)?.message ?? err))
  } finally {
    busy = false
  }
}

function registerHotkey(): boolean {
  globalShortcut.unregisterAll()
  return globalShortcut.register(settings().hotkey, () => void handleHotkey())
}

function createTray(): void {
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAXklEQVR4nGNgGAWDGfxHw5hy/9EwVgOwaUQ3BKtmbC7BZgCGrTgcwIjNEEYGBgYGJiYmBkIGMBHSjG4AVoswHMNAwBBGAgYw4jOACZvtxBqATTO6ASMLAAAJtREDFSwIBAAAAABJRU5ErkJggg=='
  )
  tray = new Tray(icon)
  tray.setToolTip('PoE2 Craft Overlay')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: `Hotkey: ${settings().hotkey}`, enabled: false },
      { label: 'Overlay anzeigen', click: () => showOverlayNearCursor() },
      { label: 'Preise neu laden', click: () => void getPrices(settings().league, true) },
      { type: 'separator' },
      { label: 'Beenden', click: () => app.quit() }
    ])
  )
}

ipcMain.handle('settings:get', () => settings())
ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => {
  saveSettings(patch)
  registerHotkey()
  return settings()
})
ipcMain.handle('prices:get', (_e, force?: boolean) => getPrices(settings().league, force))
ipcMain.handle('leagues:get', async () => {
  try {
    return (await fetchLeagues()).map((l) => l.value)
  } catch {
    return []
  }
})
ipcMain.handle('analyze:text', async (_e, text: string) => {
  const item = parseItem(text)
  if (!item) return null
  return analyze(item, await getPrices(settings().league), settings().minProfitExalted)
})
ipcMain.on('overlay:hide', () => overlay?.hide())

app.whenReady().then(() => {
  overlay = createOverlay()
  createTray()
  if (!registerHotkey()) console.error(`Hotkey ${settings().hotkey} konnte nicht registriert werden.`)
  void getPrices(settings().league)
  if (process.env.ELECTRON_RENDERER_URL) showOverlayNearCursor()
})

app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => {
  // keep running in the tray
})
