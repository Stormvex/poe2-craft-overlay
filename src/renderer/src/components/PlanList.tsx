import { useState } from 'react'
import type { Analysis, CraftPlan } from '@shared/types'
import { fmtAmount, fmtEx, fmtPct } from '../format'

export function PlanList({ analysis, onStartSession }: { analysis: Analysis; onStartSession?: (planId: string) => void }): JSX.Element {
  const [open, setOpen] = useState(0)
  const [showRejected, setShowRejected] = useState(false)
  const { plans, prices, targetProfitExalted, rejected = [] } = analysis
  const craftable = plans.filter((p) => p.id !== 'sell')
  return (
    <section className="plans">
      <div className="plans-head muted">
        {craftable.length > 0
          ? `${craftable.length} Route${craftable.length > 1 ? 'n' : ''} mit ≥ ${fmtEx(targetProfitExalted, prices)} Profit bei Erfolg`
          : `Keine Route mit ≥ ${fmtEx(targetProfitExalted, prices)} Profit bei Erfolg`}
      </div>
      {plans.map((plan, i) => (
        <PlanCard key={plan.id} plan={plan} prices={prices} expanded={open === i} best={i === 0 && plan.id !== 'sell'} onToggle={() => setOpen(open === i ? -1 : i)} onStart={onStartSession} />
      ))}
      {rejected.length > 0 && (
        <div className="rejected">
          <button className="link" onClick={() => setShowRejected((v) => !v)}>
            {showRejected ? '▾' : '▸'} {rejected.length} geprüfte Route{rejected.length > 1 ? 'n' : ''} unter deinem Ziel (zum Vergleich)
          </button>
          {showRejected &&
            rejected.map((plan, i) => (
              <PlanCard key={plan.id} plan={plan} prices={prices} expanded={open === 100 + i} best={false} onToggle={() => setOpen(open === 100 + i ? -1 : 100 + i)} onStart={onStartSession} />
            ))}
        </div>
      )}
    </section>
  )
}

function PlanCard({
  plan,
  prices,
  expanded,
  best,
  onToggle,
  onStart
}: {
  plan: CraftPlan
  prices: Analysis['prices']
  expanded: boolean
  best: boolean
  onToggle: () => void
  onStart?: (planId: string) => void
}): JSX.Element {
  const isSell = plan.id === 'sell'
  const evClass = plan.profitExalted > 0 ? 'good' : plan.profitExalted < 0 ? 'bad' : ''
  const div = prices.divineInExalted
  const divineUpside = div > 0 && plan.profitOnSuccessExalted >= div
  return (
    <article className={`plan ${expanded ? 'expanded' : ''} ${best ? 'best' : ''}`}>
      <button className="plan-head" onClick={onToggle}>
        <div className="plan-title">
          {best && <span className="badge">Empfohlen</span>}
          {!isSell && divineUpside && <span className="badge div">Divine-Upside</span>}
          {plan.title}
        </div>
        {!isSell && (
          <div className="plan-numbers">
            <span title="Verkaufswert, wenn der Craft sein Ziel erreicht">
              Bei Erfolg <strong className="good">{fmtEx(plan.successValueExalted, prices)}</strong>
            </span>
            <span title="Geschätzte Chance, das Ziel zu erreichen">Chance {fmtPct(plan.successChance)}</span>
            <span title="Erwartete Gesamtkosten (inkl. erwarteter Wiederholungen)">Kosten {fmtEx(plan.totalCostExalted, prices)}</span>
            <span className={`profit ${evClass}`} title="Erwartungswert: wahrscheinlichkeitsgewichteter Profit gegenüber Verkauf im Ist-Zustand">
              EV {plan.profitExalted >= 0 ? '+' : ''}
              {fmtEx(plan.profitExalted, prices)}
            </span>
          </div>
        )}
      </button>
      {expanded && (
        <div className="plan-body">
          <p className="muted">{plan.summary}</p>
          {!isSell && onStart && (
            <button className="primary" onClick={() => onStart(plan.id)}>
              ▶ Session starten – Schritt für Schritt begleiten
            </button>
          )}
          {!isSell && (
            <p className="plan-kpis">
              <span>
                <strong>Profit bei Erfolg:</strong> <span className="good">+{fmtEx(plan.profitOnSuccessExalted, prices)}</span>
              </span>
              <span>
                <strong>Ziel:</strong> {plan.goal}
              </span>
              <span>
                <strong>Konfidenz:</strong> {Math.round(plan.confidence * 100)} %
              </span>
            </p>
          )}
          <ol className="steps">
            {plan.steps.map((s) => (
              <li key={s.index}>
                <div className="step-title">
                  {s.title}
                  {s.expectedExalted > 0 && <span className="step-cost">{fmtEx(s.expectedExalted, prices)}</span>}
                </div>
                <div className="step-desc">{s.description}</div>
                {s.cost.length > 0 && (
                  <div className="step-currency">
                    {s.cost.map((c) => (
                      <span key={c.currency} className="chip">
                        {fmtAmount(c.amount)}× {prices.prices[c.currency]?.name ?? c.currency}
                        <em> ({fmtEx((prices.prices[c.currency]?.exalted ?? 0) * c.amount, prices)})</em>
                      </span>
                    ))}
                  </div>
                )}
                {s.note && <div className="step-note">ℹ {s.note}</div>}
              </li>
            ))}
          </ol>
          {plan.warnings.length > 0 && (
            <ul className="warnings">
              {plan.warnings.map((w, i) => (
                <li key={i}>⚠ {w}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </article>
  )
}
