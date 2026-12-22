import type { Analysis } from '@shared/types'
import type { MarketQuote } from '@shared/prices/tradeApi'
import { statLabel } from '@shared/parser/statCatalog'
import { fmtEx } from '../format'

function MarketLine({ title, quote, prices }: { title: string; quote: MarketQuote; prices: Analysis['prices'] }): JSX.Element {
  const liquid = quote.total >= 10 ? 'good' : quote.total >= 3 ? '' : 'warn'
  return (
    <div className="market-line" title={`${quote.label}
Günstigste Listings (Ex): ${quote.sample.map((v) => Math.round(v)).join(', ') || '–'}`}>
      <span className="muted">{title}</span>
      <span className="value-sm">{quote.total > 0 ? fmtEx(quote.exalted, prices) : 'keine Listings'}</span>
      <span className={`muted ${liquid}`}>{quote.total > 0 ? `${quote.total >= 100 ? '100+' : quote.total} online` : ''}</span>
      <a href={quote.url} target="_blank" rel="noreferrer" title="Suche auf pathofexile.com/trade2 öffnen">
        ↗
      </a>
    </div>
  )
}

export function ItemHeader({ analysis }: { analysis: Analysis }): JSX.Element {
  const { item, prices, currentValueExalted, potentialValueExalted, targetProfitExalted, verdict, market, marketPending } = analysis
  const rarityClass = `rarity-${item.rarity.toLowerCase()}`
  const upside = potentialValueExalted - currentValueExalted
  const hasPotential = upside >= targetProfitExalted
  const calibrated = !!market && !market.error && !!(market.success && market.success.total > 0)
  const curFromMarket = !!market?.current && market.current.total > 0
  return (
    <section className={`item ${rarityClass}`}>
      <div className="item-title">
        <div>
          <div className="item-name">{item.name}</div>
          {item.baseType !== item.name && <div className="item-base">{item.baseType}</div>}
        </div>
        <div className="item-value">
          <div className="muted">Wert jetzt {curFromMarket ? '(Trade)' : '(geschätzt)'}</div>
          <div className="value">{fmtEx(currentValueExalted, prices)}</div>
          <div className="muted" title={calibrated ? 'Auf echte Trade-Listings des Ziel-Archetyps kalibriert' : 'Heuristischer Wert, wenn alle Affixe Top-Mods (T1) wären'}>
            Potenzial: <span className={hasPotential ? 'good' : 'warn'}>{fmtEx(potentialValueExalted, prices)}</span>
          </div>
        </div>
      </div>
      <div className="item-meta">
        <span>{item.itemClass}</span>
        <span>ilvl {item.itemLevel}</span>
        {item.quality > 0 && <span>Q{item.quality}</span>}
        {item.sockets > 0 && <span>{item.sockets} Sockel</span>}
        {item.corrupted && <span className="bad">Korrumpiert</span>}
        {!item.advanced && item.rarity !== 'Normal' && item.resolved && <span className="good" title="Prefix/Suffix und Tier aus der Mod-Datenbank abgeleitet">Tiers aus Datenbank</span>}
        {!item.advanced && item.rarity !== 'Normal' && !item.resolved && <span className="warn" title="Ctrl+Alt+C im Spiel liefert Prefix/Suffix und Tier">ohne Tier-Infos</span>}
      </div>
      <div className={`market ${calibrated ? 'market-ok' : ''}`}>
        {marketPending && !market && <span className="muted">⏳ Trade-Listings werden geladen …</span>}
        {market?.error && <span className="warn">Trade-Preise nicht verfügbar: {market.error}</span>}
        {market && !market.error && !market.success && !market.current && <span className="muted">Kein Trade-Vergleich für diesen Slot.</span>}
        {market?.current && <MarketLine title="Vergleichbar jetzt" quote={market.current} prices={prices} />}
        {market?.success && <MarketLine title="Fertig gecraftet" quote={market.success} prices={prices} />}
      </div>
      {verdict && <div className="verdict">{verdict}</div>}
      {item.mods.length > 0 && (
        <ul className="mods">
          {item.mods.map((m, i) => (
            <li key={i} className={`mod mod-${m.kind}`}>
              <span className="mod-kind">{m.kind === 'prefix' ? 'P' : m.kind === 'suffix' ? 'S' : m.kind === 'implicit' ? 'I' : m.kind === 'rune' ? 'R' : '?'}</span>
              <span className="mod-text">{m.text.split('\n')[0]}</span>
              <span className="mod-tags">
                {m.tier !== undefined && <span className={`tier tier-${Math.min(m.tier, 5)}`}>T{m.tier}</span>}
                <span className="stat">{statLabel(m.stat)}</span>
                {m.fractured && <span className="fractured">fractured</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
