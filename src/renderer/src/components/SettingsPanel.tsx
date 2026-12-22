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
  const [sessid, setSessid] = useState(settings.poesessid ?? '')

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
      <label title="Routen, die selbst bei Erfolg weniger Profit bringen, werden ausgeblendet">
        Zielprofit bei Erfolg (Divine)
        <input
          type="number"
          min={0}
          step={0.5}
          value={settings.targetProfitDivine}
          onChange={(e) => void onChange({ targetProfitDivine: Math.max(0, Number(e.target.value) || 0) })}
        />
      </label>
      <label className="row" title="Fragt für jedes Item echte Listings auf pathofexile.com/trade2 ab (Wert jetzt + Wert des fertigen Crafts)">
        <input type="checkbox" checked={settings.useTrade} onChange={(e) => void onChange({ useTrade: e.target.checked })} />
        Trade-Preise (pathofexile.com) für die Bewertung nutzen
      </label>
      {settings.useTrade && (
        <label title="Optional. Cookie 'POESESSID' aus dem Browser – hebt das Rate-Limit der Trade-API. Wird nur lokal gespeichert.">
          POESESSID (optional)
          <span className="row">
            <input type="password" value={sessid} onChange={(e) => setSessid(e.target.value)} placeholder="leer = anonym" />
            <button onClick={() => void onChange({ poesessid: sessid.trim() || undefined })}>Speichern</button>
          </span>
        </label>
      )}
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
