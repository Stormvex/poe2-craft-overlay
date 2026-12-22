import { useState } from 'react'
import type { Analysis } from '@shared/types'
import { ACTION_LABEL, type CraftSession } from '@shared/session/craftSession'
import { fmtAmount, fmtEx } from '../format'

const VERDICT_LABEL: Record<CraftSession['decision']['verdict'], string> = {
  continue: 'WEITER',
  'off-plan': 'ACHTUNG',
  'stop-sell': 'STOPP',
  finished: 'FERTIG',
  bricked: 'GEBRICKT'
}

const MANUAL_COSTS = [
  'omen-of-whittling',
  'omen-of-sinistral-exaltation',
  'omen-of-dextral-exaltation',
  'omen-of-greater-exaltation',
  'omen-of-sinistral-erasure',
  'omen-of-dextral-erasure',
  'omen-of-corruption',
  'exalted-orb',
  'chaos-orb',
  'orb-of-annulment',
  'divine-orb'
]

export function SessionPanel({
  session,
  analysis,
  onStop,
  onAddCost
}: {
  session: CraftSession
  analysis: Analysis
  onStop: () => void
  onAddCost: (currency: string, amount: number) => void
}): JSX.Element {
  const [showLog, setShowLog] = useState(false)
  const [manual, setManual] = useState(MANUAL_COSTS[0])
  const { decision } = session
  const { prices } = analysis
  const last = session.entries[session.entries.length - 1]
  const stepNo = session.entries.length - 1
  const next = decision.nextStep

  return (
    <section className={`session verdict-${decision.verdict}`}>
      <div className="session-head">
        <span className="verdict">{VERDICT_LABEL[decision.verdict]}</span>
        <span className="session-title">{decision.headline}</span>
        <button className="icon" title="Session beenden" onClick={onStop}>
          ✕
        </button>
      </div>
      <p className="session-reason">{decision.reason}</p>

      <div className="session-kpis">
        <span>
          Schritt <strong>{stepNo}</strong>
        </span>
        <span>
          Investiert <strong>{fmtEx(session.spentExalted, prices)}</strong>
        </span>
        <span>
          Wert jetzt <strong>{fmtEx(last.valueExalted, prices)}</strong>
        </span>
        <span title="Wert jetzt − Startwert − investierte Currency">
          Bilanz{' '}
          <strong className={decision.realizedExalted >= 0 ? 'good' : 'bad'}>
            {decision.realizedExalted >= 0 ? '+' : ''}
            {fmtEx(decision.realizedExalted, prices)}
          </strong>
        </span>
        {decision.verdict !== 'finished' && (
          <span title="Erwarteter Zugewinn, wenn du der Empfehlung folgst">
            EV weiter{' '}
            <strong className={decision.forwardProfitExalted > 0 ? 'good' : 'bad'}>
              {decision.forwardProfitExalted >= 0 ? '+' : ''}
              {fmtEx(decision.forwardProfitExalted, prices)}
            </strong>
          </span>
        )}
      </div>

      {stepNo > 0 && (
        <div className={`session-last ${last.hit === false ? 'miss' : last.hit ? 'hit' : ''}`}>
          <strong>Zuletzt erkannt:</strong> {ACTION_LABEL[last.action]}
          {last.added.length > 0 && <> → neu: {last.added.map((m) => `„${m.text}“${m.tier ? ` (T${m.tier})` : ''}`).join(', ')}</>}
          {last.removed.length > 0 && <> · entfernt: {last.removed.map((m) => `„${m.text}“`).join(', ')}</>}
          {last.chargedExalted > 0 && <em> · verbucht {fmtEx(last.chargedExalted, prices)}</em>}
        </div>
      )}

      {next && (decision.verdict === 'continue' || decision.verdict === 'off-plan') && (
        <div className="session-next">
          <div className="step-title">
            Nächster Schritt: {next.title}
            {next.expectedExalted > 0 && <span className="step-cost">{fmtEx(next.expectedExalted, prices)}</span>}
          </div>
          <div className="step-desc">{next.description}</div>
          {next.cost.length > 0 && (
            <div className="step-currency">
              {next.cost.map((c) => (
                <span key={c.currency} className="chip">
                  {fmtAmount(c.amount)}× {prices.prices[c.currency]?.name ?? c.currency}
                </span>
              ))}
            </div>
          )}
          {next.note && <div className="step-note">ℹ {next.note}</div>}
          <div className="muted small">Currency im Spiel anwenden, dann erneut den Hotkey drücken – das Tool liest den neuen Zustand und entscheidet weiter.</div>
        </div>
      )}

      <div className="session-tools">
        <select value={manual} onChange={(e) => setManual(e.target.value)}>
          {MANUAL_COSTS.map((c) => (
            <option key={c} value={c}>
              {prices.prices[c]?.name ?? c}
            </option>
          ))}
        </select>
        <button onClick={() => onAddCost(manual, 1)} title="Currency nachbuchen, die das Tool nicht erkennen konnte (z. B. Omen)">
          +1 verbuchen
        </button>
        <button onClick={() => setShowLog((v) => !v)}>{showLog ? 'Verlauf ausblenden' : 'Verlauf'}</button>
      </div>

      {showLog && (
        <ol className="session-log">
          {session.entries.slice(1).map((e, i) => (
            <li key={i} className={e.hit === false ? 'miss' : e.hit ? 'hit' : ''}>
              <span>{ACTION_LABEL[e.action]}</span>
              <span>{e.added.map((m) => m.text).join(', ') || (e.removed.length ? `− ${e.removed.map((m) => m.text).join(', ')}` : '–')}</span>
              <span>{fmtEx(e.chargedExalted, prices)}</span>
            </li>
          ))}
          {Object.keys(session.spent).length > 0 && (
            <li className="session-sum">
              {Object.entries(session.spent)
                .map(([c, n]) => `${fmtAmount(n)}× ${prices.prices[c]?.name ?? c}`)
                .join(' · ')}
            </li>
          )}
        </ol>
      )}
    </section>
  )
}
