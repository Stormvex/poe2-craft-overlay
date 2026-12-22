import { useEffect, useState } from 'react'
import type { Analysis, Settings } from '@shared/types'
import { ItemHeader } from './components/ItemHeader'
import { PlanList } from './components/PlanList'
import { SettingsPanel } from './components/SettingsPanel'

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
            <ItemHeader analysis={state.analysis} />
            <PlanList analysis={state.analysis} />
          </>
        )}
      </main>

      {state.kind === 'result' && (
        <footer className="statusbar">
          Preise: {state.analysis.prices.source === 'poe2scout' ? 'poe2scout' : 'Offline-Fallback'} · Liga {state.analysis.prices.league} · 1 div ≈{' '}
          {Math.round(state.analysis.prices.divineInExalted)} ex
        </footer>
      )}
    </div>
  )
}
