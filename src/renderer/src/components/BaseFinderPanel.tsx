import { useState } from 'react'
import type { PriceSnapshot, Settings } from '@shared/types'
import { BASE_FINDER_ILVLS, type BaseCandidate, type BaseFinderResult } from '@shared/planner/baseFinder'
import type { Slot } from '@shared/planner/valuation'
import { fmtEx, fmtPct } from '../format'
import { BuyButton } from './BuyButton'

const SLOT_LABEL: Record<Slot, string> = { weapon: 'Waffen', armour: 'Rüstung', jewellery: 'Schmuck', other: 'Sonstige' }
const PAGE = 25

export function BaseFinderPanel({
  result,
  prices,
  settings,
  onRun,
  onOpenPlan
}: {
  result: BaseFinderResult | null
  prices: PriceSnapshot | null
  settings: Settings | null
  onRun: (ilvl: number, force: boolean) => void
  onOpenPlan: (baseType: string, ilvl: number) => void
}): JSX.Element {
  const [ilvl, setIlvl] = useState<number>(result?.ilvl ?? settings?.baseFinderIlvl ?? 82)
  const [slot, setSlot] = useState<Slot | 'all'>('all')
  const [onlyTarget, setOnlyTarget] = useState(true)
  const [limit, setLimit] = useState(PAGE)

  const px = prices ?? undefined
  const all = result?.candidates ?? []
  const filtered = all.filter((c) => (slot === 'all' || c.slot === slot) && (!onlyTarget || c.meetsTarget))
  const shown = filtered.slice(0, limit)
  const ageMin = result ? Math.round((Date.now() - result.fetchedAt) / 60000) : 0
  const marketCount = all.filter((c) => c.source === 'market').length
  const stale = !!result && (result.ilvl !== ilvl || result.targetProfitDivine !== (settings?.targetProfitDivine ?? result.targetProfitDivine))

  return (
    <div className="finder">
      <section className="card">
        <div className="card-head">
          <h3>Base-Finder</h3>
          <span className="muted small">weiße Bases · Essenz-Route · EV nach Base-Kaufpreis</span>
        </div>
        <div className="finder-controls">
          <label>
            ilvl
            <select value={ilvl} onChange={(e) => setIlvl(Number(e.target.value))}>
              {BASE_FINDER_ILVLS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            Slot
            <select value={slot} onChange={(e) => setSlot(e.target.value as Slot | 'all')}>
              <option value="all">Alle</option>
              <option value="weapon">Waffen</option>
              <option value="armour">Rüstung</option>
              <option value="jewellery">Schmuck</option>
            </select>
          </label>
          <label className="check" title="Nur Bases, deren Profit bei Erfolg den Zielprofit erreicht">
            <input type="checkbox" checked={onlyTarget} onChange={(e) => setOnlyTarget(e.target.checked)} />≥ Ziel
          </label>
          <span className="spacer" />
          <button className="primary" disabled={result?.running} onClick={() => onRun(ilvl, false)}>
            {result ? 'Suchen' : 'Starten'}
          </button>
          <button disabled={result?.running} title="Cache ignorieren und Trade-Preise neu abfragen" onClick={() => onRun(ilvl, true)}>
            ↻
          </button>
        </div>
        {result && (
          <p className="muted small finder-status">
            {result.candidates.length} Bases bewertet · Liga {result.league} · ilvl {result.ilvl} · Ziel {result.targetProfitDivine} div ·{' '}
            {result.running ? (
              <span className="warn">
                Markt-Kalibrierung {result.progress.done}/{result.progress.total} …
              </span>
            ) : result.progress.total > 0 ? (
              <span>{marketCount} mit Marktdaten</span>
            ) : (
              <span>ohne Marktdaten (Trade-Preise aus)</span>
            )}{' '}
            · Stand vor {ageMin} min
            {stale && <span className="warn"> · Einstellungen geändert – neu suchen</span>}
          </p>
        )}
        {!result && (
          <p className="muted small">
            Alle Endgame-Bases (Drop-Level 65+, Schmuck 50+) werden als weißes Item mit ilvl {ilvl} durch den Planer geschickt. Die besten 5 pro Slot werden
            anschließend mit echten Listings kalibriert: Kaufpreis der Base und Verkaufspreis des fertigen Items. Anonym dauert das etwa 2 Minuten.
          </p>
        )}
      </section>

      {result && filtered.length === 0 && (
        <div className="empty">
          <p className="muted">Keine Base erfüllt die Filter{onlyTarget ? ' – „≥ Ziel“ abwählen, um alle zu sehen' : ''}.</p>
        </div>
      )}

      {shown.length > 0 && (
        <ol className="bases">
          {shown.map((c, i) => (
            <BaseRow key={`${c.baseType}-${c.ilvl}`} rank={i + 1} c={c} prices={px} onOpen={() => onOpenPlan(c.baseType, c.ilvl)} />
          ))}
        </ol>
      )}
      {filtered.length > shown.length && (
        <button className="more" onClick={() => setLimit((l) => l + PAGE)}>
          {filtered.length - shown.length} weitere anzeigen
        </button>
      )}
    </div>
  )
}

function BaseRow({ rank, c, prices, onOpen }: { rank: number; c: BaseCandidate; prices?: PriceSnapshot; onOpen: () => void }): JSX.Element {
  const market = c.source === 'market'
  return (
    <li className={`base${c.meetsTarget ? '' : ' below'}${market ? ' market' : ''}`}>
      <div className="base-head">
        <span className="rank">{rank}</span>
        <span className="base-name">
          {c.baseType} <em>{c.itemClass}</em>
          <em> · {SLOT_LABEL[c.slot]} · Drop {c.dropLevel}</em>
        </span>
        <span className={`badge ${market ? 'div' : 'muted-badge'}`} title={market ? 'Mit echten Trade-Listings kalibriert' : 'Heuristische Schätzung'}>
          {market ? 'Markt' : 'Heuristik'}
        </span>
        <strong className={`profit ${c.profitExalted >= 0 ? 'good' : 'bad'}`} title="Erwartungswert nach Craft-Kosten und Base-Kaufpreis">
          {fmtEx(c.profitExalted, prices)}
        </strong>
      </div>
      <div className="base-route muted">{c.plan.title}</div>
      <div className="base-numbers">
        <span title="Kaufpreis einer weißen Base (zweitgünstigstes Listing)">
          Base{' '}
          <strong>{c.basePriceExalted === undefined ? '–' : c.baseListings ? fmtEx(c.basePriceExalted, prices) : 'nicht gelistet'}</strong>
        </span>
        <span title="Erwartete Craft-Kosten inkl. Wiederholungen">
          Craft <strong>{fmtEx(c.plan.totalCostExalted, prices)}</strong>
        </span>
        <span title="Chance, dass der Craft das Ziel erreicht">
          Chance <strong>{fmtPct(c.plan.successChance)}</strong>
        </span>
        <span title="Verkaufswert bei Erfolg">
          Erfolg{' '}
          {c.successUrl ? (
            <a href={c.successUrl} target="_blank" rel="noreferrer">
              <strong>{fmtEx(c.plan.successValueExalted, prices)}</strong>
              {c.successListings !== undefined && <em> ({c.successListings})</em>}
            </a>
          ) : (
            <strong>{fmtEx(c.plan.successValueExalted, prices)}</strong>
          )}
        </span>
        <span title="Profit, falls der Craft trifft (nach Base-Kaufpreis)">
          Profit bei Erfolg <strong className={c.profitOnSuccessExalted >= 0 ? 'good' : 'bad'}>{fmtEx(c.profitOnSuccessExalted, prices)}</strong>
        </span>
        <span className="spacer" />
        <BuyButton baseType={c.baseType} ilvl={c.ilvl} />
        <button className="small" onClick={onOpen}>
          Plan
        </button>
      </div>
      {c.error && <div className="bad small">Trade: {c.error}</div>}
    </li>
  )
}
