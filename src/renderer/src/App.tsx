import { useEffect, useState } from 'react'
import type { Analysis, PriceSnapshot, Settings } from '@shared/types'
import type { BaseFinderResult } from '@shared/planner/baseFinder'
import type { CraftSession } from '@shared/session/craftSession'
import { ItemHeader } from './components/ItemHeader'
import { PoolPanel } from './components/PoolPanel'
import { PlanList } from './components/PlanList'
import { SettingsPanel } from './components/SettingsPanel'
import { SessionPanel } from './components/SessionPanel'
import { HomePage } from './components/HomePage'
import { BaseFinderPanel } from './components/BaseFinderPanel'

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'result'; analysis: Analysis }

type View = 'home' | 'bases' | 'result'

export default function App(): JSX.Element {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [view, setView] = useState<View>('home')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [prices, setPrices] = useState<PriceSnapshot | null>(null)
  const [session, setSession] = useState<CraftSession | null>(null)
  const [finder, setFinder] = useState<BaseFinderResult | null>(null)
  const [showSettings, setShowSettings] = useState(false)

  useEffect(() => {
    void window.overlay.getSettings().then(setSettings)
    void window.overlay.getPrices().then(setPrices)
    void window.overlay.getSession().then(setSession)
    void window.overlay.getBaseFinder().then(setFinder)
    const offs = [
      window.overlay.onLoading(() => {
        setState({ kind: 'loading' })
        setView('result')
      }),
      window.overlay.onAnalysis((analysis) => {
        setState({ kind: 'result', analysis })
        setPrices(analysis.prices)
        setSession(analysis.session ?? null)
        setView('result')
      }),
      window.overlay.onError((message) => {
        setState({ kind: 'error', message })
        setView('result')
      }),
      window.overlay.onBaseFinder(setFinder),
      window.overlay.onNavigate((v) => setView(v))
    ]
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') window.overlay.hide()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      offs.forEach((off) => off())
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const hotkeyLabel = settings?.hotkey.replace('CommandOrControl', 'Ctrl') ?? 'Ctrl+E'

  const startSession = async (planId: string): Promise<void> => {
    if (state.kind !== 'result') return
    const next = await window.overlay.startSession(state.analysis, planId)
    setSession(next)
    setState({ kind: 'result', analysis: { ...state.analysis, session: next, sessionMismatch: undefined } })
  }

  const stopSession = async (): Promise<void> => {
    await window.overlay.stopSession()
    setSession(null)
    if (state.kind === 'result') setState({ kind: 'result', analysis: { ...state.analysis, session: undefined, sessionMismatch: undefined } })
  }

  const addCost = async (currency: string, amount: number): Promise<void> => {
    const next = await window.overlay.addSessionCost(currency, amount)
    if (next) setSession(next)
    if (state.kind === 'result' && next) setState({ kind: 'result', analysis: { ...state.analysis, session: next } })
  }

  const reloadPrices = async (): Promise<void> => {
    // Main re-publishes the analysis of the last hotkey item via onAnalysis once prices are back.
    const next = await window.overlay.reloadPrices()
    setPrices(next)
    if (state.kind === 'result') setState({ kind: 'result', analysis: { ...state.analysis, prices: next } })
  }

  const showAnalysis = (analysis: Analysis | null, errorMessage: string): void => {
    if (analysis) {
      setState({ kind: 'result', analysis })
      setPrices(analysis.prices)
      setSession(analysis.session ?? null)
    } else setState({ kind: 'error', message: errorMessage })
    setView('result')
  }

  const analyzePaste = async (text: string): Promise<void> => {
    if (!text.trim()) return
    setState({ kind: 'loading' })
    setView('result')
    showAnalysis(await window.overlay.analyzeText(text), 'Text konnte nicht als Item gelesen werden.')
  }

  const openBasePlan = async (baseType: string, ilvl: number): Promise<void> => {
    setState({ kind: 'loading' })
    setView('result')
    showAnalysis(await window.overlay.analyzeBase(baseType, ilvl), `Base „${baseType}“ nicht in den Spieldaten.`)
  }

  const runFinder = async (ilvl: number, force: boolean): Promise<void> => {
    if (settings && settings.baseFinderIlvl !== ilvl) setSettings(await window.overlay.setSettings({ baseFinderIlvl: ilvl as Settings['baseFinderIlvl'] }))
    setFinder(await window.overlay.runBaseFinder({ ilvl, force }))
  }

  const lastAnalysis = state.kind === 'result' ? state.analysis : null
  const activePrices = lastAnalysis?.prices ?? prices

  const tab = (v: View, label: string, disabled = false): JSX.Element => (
    <button className={`tab${view === v ? ' active' : ''}`} disabled={disabled} onClick={() => setView(v)}>
      {label}
    </button>
  )

  return (
    <div className="overlay" style={{ opacity: settings?.overlayOpacity ?? 0.96 }}>
      <header className="titlebar">
        <span className="brand">PoE2 Craft Overlay</span>
        <nav className="tabs">
          {tab('home', 'Start')}
          {tab('bases', 'Bases')}
          {tab('result', 'Item', state.kind === 'idle')}
        </nav>
        <span className="hint">{hotkeyLabel} · Esc</span>
        <button className="icon" title="Einstellungen" onClick={() => setShowSettings((v) => !v)}>
          ⚙
        </button>
        <button className="icon" title="Schließen" onClick={() => window.overlay.hide()}>
          ✕
        </button>
      </header>

      {showSettings && settings && (
        <SettingsPanel
          settings={settings}
          onChange={async (patch) => setSettings(await window.overlay.setSettings(patch))}
          onClose={() => setShowSettings(false)}
        />
      )}

      <main className="content">
        {view === 'home' && (
          <HomePage
            hotkeyLabel={hotkeyLabel}
            settings={settings}
            prices={activePrices}
            session={session}
            lastAnalysis={lastAnalysis}
            finder={finder}
            onOpenResult={() => setView('result')}
            onOpenBases={() => setView('bases')}
            onAnalyzeText={(t) => void analyzePaste(t)}
            onStopSession={() => void stopSession()}
            onReloadPrices={() => void reloadPrices()}
            onOpenBasePlan={(b, i) => void openBasePlan(b, i)}
          />
        )}
        {view === 'bases' && (
          <BaseFinderPanel
            result={finder}
            prices={activePrices}
            settings={settings}
            onRun={(ilvl, force) => void runFinder(ilvl, force)}
            onOpenPlan={(b, i) => void openBasePlan(b, i)}
          />
        )}
        {view === 'result' && state.kind === 'idle' && (
          <div className="empty">
            <p>Noch kein Item analysiert.</p>
            <button onClick={() => setView('home')}>Zur Startseite</button>
          </div>
        )}
        {view === 'result' && state.kind === 'loading' && <div className="empty">Lese Item & Preise …</div>}
        {view === 'result' && state.kind === 'error' && (
          <div className="empty error">
            <p>{state.message}</p>
            <button onClick={() => setView('home')}>Zur Startseite</button>
          </div>
        )}
        {view === 'result' && state.kind === 'result' && (
          <>
            {state.analysis.sessionMismatch && (
              <div className="session-mismatch">
                Aktive Session: „{state.analysis.sessionMismatch.planTitle}“ auf {state.analysis.sessionMismatch.baseType} – dieses Item gehört nicht dazu.
                <button onClick={() => void stopSession()}>Session beenden</button>
              </div>
            )}
            {state.analysis.session && <SessionPanel session={state.analysis.session} analysis={state.analysis} onStop={() => void stopSession()} onAddCost={(c, n) => void addCost(c, n)} />}
            <ItemHeader analysis={state.analysis} />
            {state.analysis.pool && <PoolPanel pool={state.analysis.pool} />}
            {!(state.analysis.session && state.analysis.session.status === 'active') && <PlanList analysis={state.analysis} onStartSession={(id) => void startSession(id)} />}
          </>
        )}
      </main>

      {activePrices && (
        <footer className="statusbar">
          <span>
            Preise: {activePrices.source === 'poe2scout' ? 'poe2scout' : <span className="warn">Offline-Fallback</span>} · Liga {activePrices.league} · 1 div ≈{' '}
            {Math.round(activePrices.divineInExalted)} ex
          </span>
          {activePrices.source !== 'poe2scout' && (
            <button className="link" onClick={() => void reloadPrices()} title={activePrices.error ?? 'poe2scout nicht erreichbar'}>
              ↻ neu laden
            </button>
          )}
          {activePrices.error && <div className="statusbar-error">poe2scout: {activePrices.error}</div>}
        </footer>
      )}
    </div>
  )
}
