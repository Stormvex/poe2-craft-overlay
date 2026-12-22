import type { Analysis } from '@shared/types'
import { statLabel } from '@shared/parser/statCatalog'
import { fmtEx } from '../format'

export function ItemHeader({ analysis }: { analysis: Analysis }): JSX.Element {
  const { item, prices, currentValueExalted, potentialValueExalted, targetProfitExalted, verdict } = analysis
  const rarityClass = `rarity-${item.rarity.toLowerCase()}`
  const upside = potentialValueExalted - currentValueExalted
  const hasPotential = upside >= targetProfitExalted
  return (
    <section className={`item ${rarityClass}`}>
      <div className="item-title">
        <div>
          <div className="item-name">{item.name}</div>
          {item.baseType !== item.name && <div className="item-base">{item.baseType}</div>}
        </div>
        <div className="item-value">
          <div className="muted">Wert jetzt (geschätzt)</div>
          <div className="value">{fmtEx(currentValueExalted, prices)}</div>
          <div className="muted" title="Heuristischer Wert, wenn alle Affixe Top-Mods (T1) wären">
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
        {!item.advanced && item.rarity !== 'Normal' && <span className="warn" title="Ctrl+Alt+C im Spiel liefert Prefix/Suffix und Tier">ohne Tier-Infos</span>}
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
