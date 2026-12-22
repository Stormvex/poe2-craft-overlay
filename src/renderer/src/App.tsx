import { useEffect, useState } from 'react'
import type { Analysis, Settings } from '@shared/types'
import { ItemHeader } from './components/ItemHeader'
import { PoolPanel } from './components/PoolPanel'
import { PlanList } from './components/PlanList'
import { SettingsPanel } from './components/SettingsPanel'
import { SessionPanel } from './components/SessionPanel'

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'result'; analysis: Analysis }

export default function App(): JSX.Element {
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [settings, setSettings] = useState<Settings | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [paste, setPaste] = useState('')

  useEffect(() => {
    void window.overlay.getSettings().then(setSettings)
    const offs = [
      window.overlay.onLoading(() => setState({ kind: 'loading' })),
      window.overlay.onAnalysis((analysis) => setState({ kind: 'result', analysis })),
      window.overlay.onError((message) => setState({ kind: 'error', message }))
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

  const startSession = async (planId: string): Promise<void> => {
    if (state.kind !== 'result') return
    const session = await window.overlay.startSession(state.analysis, planId)
    setState({ kind: 'result', analysis: { ...state.analysis, session, sessionMismatch: undefined } })
  }

  const stopSession = async (): Promise<void> => {
    await window.overlay.stopSession()
    if (state.kind === 'result') setState({ kind: 'result', analysis: { ...state.analysis, session: undefined, sessionMismatch: undefined } })
  }

  const addCost = async (currency: string, amount: number): Promise<void> => {
    const session = await window.overlay.addSessionCost(currency, amount)
    if (state.kind === 'result' && session) setState({ kind: 'result', analysis: { ...state.analysis, session } })
  }

  const reloadPrices = async (): Promise<void> => {
    // Main re-publishes the analysis of the last hotkey item via onAnalysis once prices are back.
    const prices = await window.overlay.reloadPrices()
    if (state.kind === 'result') setState({ kind: 'result', analysis: { ...state.analysis, prices } })
  }

  const analyzePaste = async (): Promise<void> => {
    if (!paste.trim()) return
    setState({ kind: 'loading' })
    const analysis = await window.overlay.analyzeText(paste)
    setState(analysis ? { kind: 'result', analysis } : { kind: 'error', message: 'Text konnte nicht als Item gelesen werden.' })
  }

  return (
    <div className="overlay" style={{ opacity: settings?.overlayOpacity ?? 0.96 }}>
      <header className="titlebar">
        <span className="brand">PoE2 Craft Overlay</span>
        <span className="hint">{settings?.hotkey.replace('CommandOrControl', 'Ctrl')} · Esc schließt</span>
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
        {state.kind === 'idle' && (
          <div className="empty">
            <p>
              Im Spiel die Maus über ein Item halten und <kbd>{settings?.hotkey.replace('CommandOrControl', 'Ctrl')}</kbd> drücken.
            </p>
            <p className="muted">Oder Item-Text (Ctrl+C / Ctrl+Alt+C im Spiel) hier einfügen:</p>
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} placeholder="Item Class: …" />
            <button onClick={() => void analyzePaste()}>Analysieren</button>
          </div>
        )}
        {state.kind === 'loading' && <div className="empty">Lese Item & Preise …</div>}
        {state.kind === 'error' && (
          <div className="empty error">
            <p>{state.message}</p>
            <button onClick={() => setState({ kind: 'idle' })}>Zurück</button>
          </div>
        )}
        {state.kind === 'result' && (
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

      {state.kind === 'result' && (
        <footer className="statusbar">
          <span>
            Preise: {state.analysis.prices.source === 'poe2scout' ? 'poe2scout' : <span className="warn">Offline-Fallback</span>} · Liga {state.analysis.prices.league} · 1 div ≈{' '}
            {Math.round(state.analysis.prices.divineInExalted)} ex
          </span>
          {state.analysis.prices.source !== 'poe2scout' && (
            <button className="link" onClick={() => void reloadPrices()} title={state.analysis.prices.error ?? 'poe2scout nicht erreichbar'}>
              ↻ neu laden
            </button>
          )}
          {state.analysis.prices.error && <div className="statusbar-error">poe2scout: {state.analysis.prices.error}</div>}
        </footer>
      )}
    </div>
  )
}
