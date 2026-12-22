import { useState } from 'react'
import type { Analysis, PriceSnapshot, Settings } from '@shared/types'
import type { BaseFinderResult } from '@shared/planner/baseFinder'
import type { CraftSession } from '@shared/session/craftSession'
import { fmtEx, fmtPct } from '../format'
import { BuyButton } from './BuyButton'

const VERDICT_LABEL: Record<CraftSession['decision']['verdict'], string> = {
  continue: 'WEITER',
  'off-plan': 'ACHTUNG',
  'stop-sell': 'STOPP',
  finished: 'FERTIG',
  bricked: 'GEBRICKT'
}

export function HomePage({
  hotkeyLabel,
  settings,
  prices,
  session,
  lastAnalysis,
  finder,
  onOpenResult,
  onOpenBases,
  onAnalyzeText,
  onStopSession,
  onReloadPrices,
  onOpenBasePlan
}: {
  hotkeyLabel: string
  settings: Settings | null
  prices: PriceSnapshot | null
  session: CraftSession | null
  lastAnalysis: Analysis | null
  finder: BaseFinderResult | null
  onOpenResult: () => void
  onOpenBases: () => void
  onAnalyzeText: (text: string) => void
  onStopSession: () => void
  onReloadPrices: () => void
  onOpenBasePlan: (baseType: string, ilvl: number) => void
}): JSX.Element {
  const [paste, setPaste] = useState('')
  const [showPaste, setShowPaste] = useState(false)

  const bestPlan = lastAnalysis?.plans.find((p) => p.id !== 'sell')
  const topBases = finder?.candidates.filter((c) => c.meetsTarget).slice(0, 3) ?? []
  const ageMin = finder ? Math.round((Date.now() - finder.fetchedAt) / 60000) : 0

  return (
    <div className="home">
      <section className="card hero">
        <h2>Item bewerten</h2>
        <p>
          Im Spiel die Maus über ein Item halten und <kbd>{hotkeyLabel}</kbd> drücken – das Overlay liest das Item, bewertet es und zeigt
          Craft-Routen mit Kosten, Trefferchance und Profit.
        </p>
        <div className="row">
          <button onClick={() => setShowPaste((v) => !v)}>{showPaste ? 'Eingabe ausblenden' : 'Item-Text einfügen …'}</button>
          <button onClick={onOpenBases}>Profitable Bases finden</button>
        </div>
        {showPaste && (
          <div className="paste">
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} placeholder="Item Class: … (Ctrl+C oder Ctrl+Alt+C im Spiel)" />
            <button className="primary" onClick={() => onAnalyzeText(paste)} disabled={!paste.trim()}>
              Analysieren
            </button>
          </div>
        )}
      </section>

      {session && session.status === 'active' && (
        <section className={`card session-card verdict-${session.decision.verdict}`}>
          <div className="card-head">
            <span className="verdict">{VERDICT_LABEL[session.decision.verdict]}</span>
            <h3>Aktive Craft-Session</h3>
            <button className="icon" title="Session beenden" onClick={onStopSession}>
              ✕
            </button>
          </div>
          <p className="card-sub">
            {session.planTitle} · {session.baseType} (ilvl {session.itemLevel})
          </p>
          <div className="kpis">
            <span>
              Schritt <strong>{Math.max(0, session.entries.length - 1)}</strong>
            </span>
            <span>
              Investiert <strong>{fmtEx(session.spentExalted, prices ?? undefined)}</strong>
            </span>
            <span>
              Bilanz{' '}
              <strong className={session.decision.realizedExalted >= 0 ? 'good' : 'bad'}>{fmtEx(session.decision.realizedExalted, prices ?? undefined)}</strong>
            </span>
          </div>
          <p className="muted small">{session.decision.headline} – Item erneut scannen, um fortzufahren.</p>
        </section>
      )}

      {lastAnalysis && (
        <section className="card">
          <div className="card-head">
            <h3>Letztes Item</h3>
            <button onClick={onOpenResult}>Öffnen</button>
          </div>
          <p className="card-sub">
            <span className={`rarity-${lastAnalysis.item.rarity.toLowerCase()}`}>{lastAnalysis.item.name || lastAnalysis.item.baseType}</span>
            {lastAnalysis.item.name && lastAnalysis.item.name !== lastAnalysis.item.baseType ? ` · ${lastAnalysis.item.baseType}` : ''} · ilvl{' '}
            {lastAnalysis.item.itemLevel}
          </p>
          <div className="kpis">
            <span>
              Wert jetzt <strong>{fmtEx(lastAnalysis.currentValueExalted, lastAnalysis.prices)}</strong>
            </span>
            {bestPlan ? (
              <>
                <span>
                  Beste Route <strong>{bestPlan.title}</strong>
                </span>
                <span>
                  EV-Profit <strong className={bestPlan.profitExalted >= 0 ? 'good' : 'bad'}>{fmtEx(bestPlan.profitExalted, lastAnalysis.prices)}</strong>
                </span>
              </>
            ) : (
              <span className="muted">{lastAnalysis.verdict ?? 'Keine Craft-Route.'}</span>
            )}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h3>Profitable Bases</h3>
          <button onClick={onOpenBases}>{finder ? 'Alle anzeigen' : 'Suchen'}</button>
        </div>
        {!finder && (
          <p className="muted small">
            Bewertet alle weißen Endgame-Bases (ilvl {settings?.baseFinderIlvl ?? 82}) mit dem Planer und kalibriert die besten mit echten Trade-Preisen.
          </p>
        )}
        {finder && topBases.length === 0 && <p className="muted small">Aktuell erreicht keine Base dein Ziel von {finder.targetProfitDivine} div.</p>}
        {topBases.length > 0 && (
          <ul className="top-bases">
            {topBases.map((c) => (
              <li key={c.baseType}>
                <button className="link-row" onClick={() => onOpenBasePlan(c.baseType, c.ilvl)} title="Plan anzeigen">
                  <span className="base-name">
                    {c.baseType} <em>{c.itemClass}</em>
                  </span>
                  <span className={`badge ${c.source === 'market' ? 'div' : 'muted-badge'}`}>{c.source === 'market' ? 'Markt' : 'Heuristik'}</span>
                  <span className="muted">{fmtPct(c.plan.successChance)}</span>
                  <strong className={c.profitExalted >= 0 ? 'good' : 'bad'}>{fmtEx(c.profitExalted, prices ?? undefined)}</strong>
                </button>
                <BuyButton baseType={c.baseType} ilvl={c.ilvl} />
              </li>
            ))}
          </ul>
        )}
        {finder && (
          <p className="muted small">
            Stand vor {ageMin} min · Liga {finder.league} · ilvl {finder.ilvl}
            {finder.running ? ` · Markt ${finder.progress.done}/${finder.progress.total} …` : ''}
          </p>
        )}
      </section>

      <section className="card status">
        <div className="card-head">
          <h3>Status</h3>
          <button onClick={onReloadPrices}>Preise neu laden</button>
        </div>
        <div className="kpis">
          <span>
            Preise{' '}
            <strong className={prices?.source === 'poe2scout' ? 'good' : 'warn'}>{prices ? (prices.source === 'poe2scout' ? 'poe2scout' : 'Offline-Fallback') : 'lade …'}</strong>
          </span>
          <span>
            Liga <strong>{prices?.league ?? '–'}</strong>
          </span>
          <span>
            1 div ≈ <strong>{prices ? `${Math.round(prices.divineInExalted)} ex` : '–'}</strong>
          </span>
          <span>
            Trade-Preise <strong>{settings?.useTrade ? 'an' : 'aus'}</strong>
          </span>
          <span>
            Zielprofit <strong>{settings?.targetProfitDivine ?? 1} div</strong>
          </span>
        </div>
        {prices?.error && <p className="bad small">poe2scout: {prices.error}</p>}
      </section>
    </div>
  )
}
