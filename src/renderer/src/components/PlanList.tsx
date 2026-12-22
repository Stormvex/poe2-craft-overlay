import { useState } from 'react'
import type { Analysis, CraftPlan } from '@shared/types'
import { fmtAmount, fmtEx } from '../format'

export function PlanList({ analysis }: { analysis: Analysis }): JSX.Element {
  const [open, setOpen] = useState(0)
  const { plans, prices } = analysis
  return (
    <section className="plans">
      {plans.map((plan, i) => (
        <PlanCard key={plan.id} plan={plan} prices={prices} expanded={open === i} best={i === 0 && plan.id !== 'sell'} onToggle={() => setOpen(open === i ? -1 : i)} />
      ))}
    </section>
  )
}

function PlanCard({
  plan,
  prices,
  expanded,
  best,
  onToggle
}: {
  plan: CraftPlan
  prices: Analysis['prices']
  expanded: boolean
  best: boolean
  onToggle: () => void
}): JSX.Element {
  const profitClass = plan.profitExalted > 0 ? 'good' : plan.profitExalted < 0 ? 'bad' : ''
  return (
    <article className={`plan ${expanded ? 'expanded' : ''} ${best ? 'best' : ''}`}>
      <button className="plan-head" onClick={onToggle}>
        <div className="plan-title">
          {best && <span className="badge">Empfohlen</span>}
          {plan.title}
        </div>
        <div className="plan-numbers">
          <span title="Erwartete Kosten">Kosten {fmtEx(plan.totalCostExalted, prices)}</span>
          <span title="Geschätzter Verkaufswert">Wert {fmtEx(plan.estimatedValueExalted, prices)}</span>
          <span className={`profit ${profitClass}`} title="Erwarteter Profit gegenüber Verkauf im Ist-Zustand">
            {plan.profitExalted >= 0 ? '+' : ''}
            {fmtEx(plan.profitExalted, prices)}
          </span>
        </div>
      </button>
      {expanded && (
        <div className="plan-body">
          <p className="muted">{plan.summary}</p>
          <p>
            <strong>Ziel:</strong> {plan.goal} · <strong>Konfidenz:</strong> {Math.round(plan.confidence * 100)} %
          </p>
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
