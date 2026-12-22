import { useEffect, useState } from 'react'
import type { Settings } from '@shared/types'

export function SettingsPanel({
  settings,
  onChange,
  onClose
}: {
  settings: Settings
  onChange: (patch: Partial<Settings>) => Promise<void>
  onClose: () => void
}): JSX.Element {
  const [leagues, setLeagues] = useState<string[]>([])
  const [hotkey, setHotkey] = useState(settings.hotkey)

  useEffect(() => {
    void window.overlay.getLeagues().then(setLeagues)
  }, [])

  return (
    <section className="settings">
      <label>
        Hotkey (Electron-Accelerator)
        <span className="row">
          <input value={hotkey} onChange={(e) => setHotkey(e.target.value)} />
          <button onClick={() => void onChange({ hotkey })}>Setzen</button>
        </span>
      </label>
      <label>
        Liga
        <select value={settings.league} onChange={(e) => void onChange({ league: e.target.value })}>
          <option value="auto">Automatisch (aktuelle Season)</option>
          {leagues.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label>
        Mindestprofit (Exalted)
        <input
          type="number"
          min={0}
          step={0.5}
          value={settings.minProfitExalted}
          onChange={(e) => void onChange({ minProfitExalted: Number(e.target.value) })}
        />
      </label>
      <label>
        Deckkraft {Math.round(settings.overlayOpacity * 100)} %
        <input type="range" min={0.4} max={1} step={0.02} value={settings.overlayOpacity} onChange={(e) => void onChange({ overlayOpacity: Number(e.target.value) })} />
      </label>
      <div className="row">
        <button onClick={() => void window.overlay.getPrices(true)}>Preise neu laden</button>
        <button onClick={onClose}>Schließen</button>
      </div>
    </section>
  )
}
