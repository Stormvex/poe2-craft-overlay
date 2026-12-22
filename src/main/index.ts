import { app, BrowserWindow, globalShortcut, ipcMain, net, screen, Tray, Menu, nativeImage, shell } from 'electron'
import { join } from 'path'
import { loadSettings, saveSettings } from './settingsStore'
import type { Analysis, Settings } from '@shared/types'
import { parseItem } from '@shared/parser/itemParser'
import { analyze } from '@shared/planner/planner'
import { SCOUT_HEADERS, fetchLeagues, getPrices, parseJsonResponse, setPriceFetcher } from '@shared/prices/poe2scout'
import { grabItemText } from './clipboard'
import { addManualCost, advanceSession, matchesSession, startSession, type CraftSession } from '@shared/session/craftSession'
import { loadSession, saveSession } from './sessionStore'
import { getMarket, getWhiteBaseBuyUrl } from './trade'
import type { MarketData } from '@shared/prices/tradeApi'
import { analyzeBase, getBaseFinder, runBaseFinder } from './baseFinder'

let overlay: BrowserWindow | null = null
let tray: Tray | null = null
let busy = false
let session: CraftSession | null = null
let analysisSeq = 0

function setSession(next: CraftSession | null): void {
  session = next
  saveSession(next)
}

type Item = NonNullable<ReturnType<typeof parseItem>>
type Prices = Awaited<ReturnType<typeof getPrices>>

function inActiveSession(item: Item): boolean {
  return !!session && session.status === 'active' && matchesSession(session, item)
}

function analyzeWithSession(item: Item, prices: Prices, cfg: Settings, market?: MarketData): Analysis {
  if (inActiveSession(item)) {
    const result = advanceSession(session as CraftSession, item, prices, cfg.targetProfitDivine, market)
    setSession(result.session)
    return result.analysis
  }
  const result = analyze(item, prices, cfg.targetProfitDivine, market)
  if (session && session.status === 'active') result.sessionMismatch = { planTitle: session.planTitle, baseType: session.baseType }
  return result
}

/**
 * Sends a fast heuristic analysis first and a market-calibrated one as soon as the trade site answered.
 * Items in an active session are evaluated once (with market data) so the session log is not advanced twice.
 */
let lastItem: Item | null = null

async function publishAnalysis(item: Item, prices: Prices, cfg: Settings): Promise<void> {
  const seq = ++analysisSeq
  lastItem = item
  if (!inActiveSession(item)) {
    const quick = analyze(item, prices, cfg.targetProfitDivine)
    if (session && session.status === 'active') quick.sessionMismatch = { planTitle: session.planTitle, baseType: session.baseType }
    quick.marketPending = cfg.useTrade
    send('overlay:analysis', quick)
    if (!cfg.useTrade) return
  }
  try {
    const market = await getMarket(item, prices, cfg)
    if (seq !== analysisSeq) return // a newer hotkey press superseded this lookup
    send('overlay:analysis', analyzeWithSession(item, prices, cfg, market))
  } catch (err) {
    console.error('[main] analysis failed', err)
    send('overlay:error', String((err as Error)?.message ?? err))
  }
}

// Never let a stray exception take the whole tray app down.
process.on('uncaughtException', (err) => console.error('[main] uncaughtException', err))
process.on('unhandledRejection', (reason) => console.error('[main] unhandledRejection', reason))

function settings(): Settings {
  return loadSettings()
}

function ensureOverlay(): BrowserWindow {
  if (!overlay || overlay.isDestroyed()) overlay = createOverlay()
  return overlay
}

function send(channel: string, payload?: unknown): void {
  const win = ensureOverlay()
  if (win.webContents.isDestroyed()) return
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', () => {
      if (!win.webContents.isDestroyed()) win.webContents.send(channel, payload)
    })
    return
  }
  win.webContents.send(channel, payload)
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

  win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 2) console.error(`[renderer] ${message} (${sourceId}:${line})`)
  })
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('[renderer gone]', details)
    if (details.reason !== 'clean-exit' && !win.isDestroyed()) win.webContents.reload()
  })
  win.on('unresponsive', () => console.error('[renderer unresponsive]'))
  win.on('closed', () => {
    overlay = null
  })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

function showOverlayNearCursor(): void {
  const win = ensureOverlay()
  const cursor = screen.getCursorScreenPoint()
  const display = screen.getDisplayNearestPoint(cursor)
  const [w, h] = win.getSize()
  const x = Math.min(Math.max(cursor.x + 24, display.workArea.x), display.workArea.x + display.workArea.width - w)
  const y = Math.min(Math.max(cursor.y - 40, display.workArea.y), display.workArea.y + display.workArea.height - h)
  win.setPosition(Math.round(x), Math.round(y))
  win.showInactive()
}

async function handleHotkey(): Promise<void> {
  if (busy) return
  busy = true
  try {
    const cfg = settings()
    const win = ensureOverlay()
    const wasVisible = win.isVisible()
    send('overlay:loading')
    showOverlayNearCursor()

    // Advanced description first (prefix/suffix/tier), simple copy as fallback.
    let text = await grabItemText(true, 900)
    if (!text || !/\{\s*(Prefix|Suffix)/.test(text)) text = (await grabItemText(false)) ?? text

    const item = text ? parseItem(text) : null
    if (!item) {
      // Hotkey pressed without an item under the cursor: treat as toggle and close the overlay.
      if (wasVisible && !win.isDestroyed()) win.hide()
      else send('overlay:error', 'Kein Item in der Zwischenablage. Maus über ein Item im Spiel halten und Hotkey drücken.')
      return
    }
    const prices = await getPrices(cfg.league)
    // Not awaited: the market lookup may take a few seconds and must not block the next hotkey press.
    void publishAnalysis(item, prices, cfg)
  } catch (err) {
    console.error('[main] hotkey failed', err)
    try {
      send('overlay:error', String((err as Error)?.message ?? err))
    } catch (inner) {
      console.error('[main] could not report error to overlay', inner)
    }
  } finally {
    busy = false
  }
}

function registerHotkey(): boolean {
  globalShortcut.unregisterAll()
  try {
    return globalShortcut.register(settings().hotkey, () => void handleHotkey())
  } catch (err) {
    console.error('[main] hotkey registration failed', err)
    return false
  }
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
      {
        label: 'Startseite anzeigen',
        click: () => {
          showOverlayNearCursor()
          send('overlay:navigate', 'home')
        }
      },
      {
        label: 'Base-Finder öffnen',
        click: () => {
          showOverlayNearCursor()
          send('overlay:navigate', 'bases')
        }
      },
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
    return (await fetchLeagues()).leagues.map((l) => l.value)
  } catch {
    return []
  }
})
ipcMain.handle('analyze:text', async (_e, text: string) => {
  const item = parseItem(text)
  if (!item) return null
  const cfg = settings()
  const prices = await getPrices(cfg.league)
  return analyzeWithSession(item, prices, cfg, await getMarket(item, prices, cfg))
})
ipcMain.handle('prices:reload', async () => {
  const cfg = settings()
  const prices = await getPrices(cfg.league, true)
  if (lastItem) void publishAnalysis(lastItem, prices, cfg)
  return prices
})
ipcMain.handle('session:get', () => session)
ipcMain.handle('session:start', async (_e, analysis: Analysis, planId: string) => {
  const prices = await getPrices(settings().league)
  setSession(startSession(analysis, planId, prices))
  return session
})
ipcMain.handle('session:stop', () => {
  if (session) setSession({ ...session, status: 'closed' })
  const closed = session
  setSession(null)
  return closed
})
ipcMain.handle('session:addCost', async (_e, currency: string, amount: number) => {
  if (!session) return null
  setSession(addManualCost(session, currency, amount, await getPrices(settings().league)))
  return session
})
ipcMain.on('overlay:hide', () => {
  if (overlay && !overlay.isDestroyed()) overlay.hide()
})
ipcMain.handle('basefinder:get', () => getBaseFinder())
ipcMain.handle('basefinder:run', async (_e, opts: { ilvl: number; force?: boolean }) => {
  const cfg = settings()
  const prices = await getPrices(cfg.league)
  return runBaseFinder(opts, prices, cfg, (r) => send('basefinder:update', r))
})
ipcMain.handle('basefinder:buy', async (_e, baseType: string, ilvl: number) => {
  const cfg = settings()
  const url = await getWhiteBaseBuyUrl(baseType, ilvl, cfg.league, cfg)
  await shell.openExternal(url)
  return url
})
ipcMain.handle('basefinder:analyze', async (_e, baseType: string, ilvl: number) => {
  const cfg = settings()
  const prices = await getPrices(cfg.league)
  const analysis = await analyzeBase(baseType, ilvl, prices, cfg)
  if (analysis && session && session.status === 'active') analysis.sessionMismatch = { planTitle: session.planTitle, baseType: session.baseType }
  return analysis
})

app.whenReady().then(() => {
  // Chromium network stack: proper TLS/HTTP2 fingerprint, system proxy, passes CDN bot checks that reject Node's fetch.
  setPriceFetcher(async (url) => parseJsonResponse(await net.fetch(url, { headers: SCOUT_HEADERS }), url))
  session = loadSession()
  ensureOverlay()
  createTray()
  if (!registerHotkey()) console.error(`Hotkey ${settings().hotkey} konnte nicht registriert werden.`)
  void getPrices(settings().league)
  if (process.env.ELECTRON_RENDERER_URL) showOverlayNearCursor()
})

app.on('will-quit', () => globalShortcut.unregisterAll())
app.on('window-all-closed', () => {
  // keep running in the tray
})
