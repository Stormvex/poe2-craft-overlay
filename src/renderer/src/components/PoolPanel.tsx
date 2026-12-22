import { useState } from 'react'
import type { PoolSummary, SideSummary } from '@shared/planner/modpool'
import { statLabel } from '@shared/parser/statCatalog'

const pct = (p: number): string => (p >= 0.1 ? `${Math.round(p * 100)} %` : `${(p * 100).toFixed(1)} %`)

function Side({ title, side, open }: { title: string; side: SideSummary; open: boolean }): JSX.Element {
  const good = side.good.slice(0, 12)
  return (
    <div className="pool-side">
      <div className="pool-head">
        <span className="muted">{title}</span>
        <span>{side.total} Mods möglich</span>
        <span className={side.goodChance >= 0.15 ? 'good' : side.goodChance > 0 ? 'warn' : 'bad'} title="Chance, dass der nächste Mod auf dieser Seite ein gewünschter T1–T3 ist">
          gut: {pct(side.goodChance)}
        </span>
      </div>
      {open && (
        <ul className="pool-list">
          {good.map((g, i) => (
            <li key={i}>
              <span className={`tier tier-${Math.min(g.tier, 5)}`}>T{g.tier}</span>
              <span className="pool-text">{g.text}</span>
              <span className="stat">{statLabel(g.stat)}</span>
              <span className="pool-chance">{pct(g.chance)}</span>
            </li>
          ))}
          {good.length === 0 && <li className="muted">Keine gewünschten Mods mehr offen (Gruppen belegt oder ilvl zu niedrig).</li>}
          {side.good.length > good.length && <li className="muted">… {side.good.length - good.length} weitere</li>}
        </ul>
      )}
    </div>
  )
}

export function PoolPanel({ pool }: { pool: PoolSummary }): JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <section className="pool">
      <button className="pool-toggle" onClick={() => setOpen((o) => !o)} title={`Mod-Pool aus Spieldaten ${pool.version} – alle Mods in PoE2 haben gleiches Gewicht`}>
        <span>Mod-Pool · {pool.baseType} (Drop-Lvl {pool.dropLevel})</span>
        <span className="muted">{open ? '▾' : '▸'}</span>
      </button>
      <Side title="Prefix" side={pool.prefix} open={open} />
      <Side title="Suffix" side={pool.suffix} open={open} />
    </section>
  )
}
