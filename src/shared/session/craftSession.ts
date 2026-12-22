import type { Analysis, CraftPlan, CraftStep, ParsedItem, ParsedMod, PriceSnapshot } from '../types'
import { analyze } from '../planner/planner'
import { DESIRED_STATS, explicitMods, price, slotOf, strongMods } from '../planner/valuation'
import type { MarketData } from '../prices/tradeApi'
import { resolveItem } from '../planner/modpool'

/**
 * Interactive crafting session.
 *
 * The user picks a route, applies one currency in game, presses the hotkey again. We diff the new item
 * against the previous snapshot, infer which currency was used, add its price to the running tally and
 * re-plan from the *new* state: continue (with the concrete next step), stop & sell, or finished.
 * Decisions are forward-looking – money already spent never justifies spending more.
 */

export type InferredAction =
  | 'transmute'
  | 'augment'
  | 'regal'
  | 'alchemy'
  | 'essence'
  | 'exalt'
  | 'perfect-exalt'
  | 'chaos'
  | 'annul'
  | 'divine'
  | 'vaal'
  | 'fracture'
  | 'none'
  | 'unknown'

export type Verdict = 'continue' | 'off-plan' | 'stop-sell' | 'finished' | 'bricked'

export interface ModSnapshot {
  text: string
  kind: ParsedMod['kind']
  stat: string
  tier?: number
  fractured: boolean
}

export interface SessionEntry {
  at: number
  rarity: ParsedItem['rarity']
  mods: ModSnapshot[]
  corrupted: boolean
  valueExalted: number
  action: InferredAction
  /** Cost charged for this step */
  charged: { currency: string; amount: number }[]
  chargedExalted: number
  added: ModSnapshot[]
  removed: ModSnapshot[]
  /** Whether every newly added mod is desirable for the slot (null when nothing was added) */
  hit: boolean | null
}

export interface Decision {
  verdict: Verdict
  headline: string
  reason: string
  nextStep?: CraftStep
  plan?: CraftPlan
  /** Forward-looking expected profit of continuing (Exalted) */
  forwardProfitExalted: number
  /** Profit/loss if the item were sold right now vs. start value + spent */
  realizedExalted: number
}

export interface CraftSession {
  id: string
  startedAt: number
  itemClass: string
  baseType: string
  itemLevel: number
  preferredPlanId: string
  planTitle: string
  goal: string
  startValueExalted: number
  spent: Record<string, number>
  spentExalted: number
  entries: SessionEntry[]
  /** Step recommended after the last snapshot – used to attribute omens/essences on the next diff */
  lastStep?: CraftStep
  decision: Decision
  status: 'active' | 'closed'
}

const snap = (m: ParsedMod): ModSnapshot => ({ text: m.text, kind: m.kind, stat: m.stat, tier: m.tier, fractured: m.fractured })
const normalize = (text: string): string => text.replace(/[\d.]+/g, '#')
const sameMod = (a: ModSnapshot, b: ModSnapshot): boolean => a.stat === b.stat && normalize(a.text) === normalize(b.text)

export function isKeeper(mod: { stat: string; tier?: number }, item: ParsedItem): boolean {
  return DESIRED_STATS[slotOf(item)].includes(mod.stat) && (mod.tier ?? 3) <= 3
}

/** Does the scanned item belong to this session? Names change on Regal, so match on class/ilvl/base. */
export function matchesSession(session: CraftSession, item: ParsedItem): boolean {
  if (session.itemClass !== item.itemClass || session.itemLevel !== item.itemLevel) return false
  const a = session.baseType.toLowerCase()
  const b = item.baseType.toLowerCase()
  const n = item.name.toLowerCase()
  return a === b || a.includes(b) || b.includes(a) || n.includes(a)
}

export function diffMods(prev: ModSnapshot[], next: ModSnapshot[]): { added: ModSnapshot[]; removed: ModSnapshot[]; rerolled: boolean } {
  const remaining = [...next]
  const removed: ModSnapshot[] = []
  for (const p of prev) {
    const i = remaining.findIndex((n) => sameMod(p, n))
    if (i >= 0) remaining.splice(i, 1)
    else removed.push(p)
  }
  const rerolled = removed.length === 0 && remaining.length === 0 && prev.length > 0 && prev.some((p) => !next.some((n) => n.text === p.text))
  return { added: remaining, removed, rerolled }
}

export function inferAction(prev: { rarity: ParsedItem['rarity']; mods: ModSnapshot[]; corrupted: boolean }, item: ParsedItem, lastStep?: CraftStep): InferredAction {
  const next = explicitMods(item).map(snap)
  const { added, removed, rerolled } = diffMods(prev.mods, next)
  const stepCurrencies = lastStep?.cost.map((c) => c.currency) ?? []

  if (!prev.corrupted && item.corrupted) return 'vaal'
  if (next.some((m) => m.fractured) && !prev.mods.some((m) => m.fractured)) return 'fracture'
  if (prev.rarity === 'Normal' && item.rarity === 'Magic') return 'transmute'
  if (prev.rarity === 'Normal' && item.rarity === 'Rare') return 'alchemy'
  if (prev.rarity === 'Magic' && item.rarity === 'Magic' && added.length === 1 && removed.length === 0) return 'augment'
  if (prev.rarity === 'Magic' && item.rarity === 'Rare') return stepCurrencies.some((c) => c.includes('essence')) ? 'essence' : 'regal'
  if (prev.rarity === 'Rare' && item.rarity === 'Rare') {
    if (added.length === 1 && removed.length === 0) return stepCurrencies.includes('perfect-exalted-orb') ? 'perfect-exalt' : 'exalt'
    if (added.length === 0 && removed.length === 1) return 'annul'
    if (added.length === 1 && removed.length === 1) return 'chaos'
    if (added.length === 0 && removed.length === 0) return rerolled ? 'divine' : 'none'
  }
  if (added.length === 0 && removed.length === 0) return 'none'
  return 'unknown'
}

const PRIMARY_ORB: Partial<Record<InferredAction, string>> = {
  transmute: 'orb-of-transmutation',
  augment: 'orb-of-augmentation',
  regal: 'regal-orb',
  alchemy: 'orb-of-alchemy',
  exalt: 'exalted-orb',
  'perfect-exalt': 'perfect-exalted-orb',
  chaos: 'chaos-orb',
  annul: 'orb-of-annulment',
  divine: 'divine-orb',
  vaal: 'vaal-orb',
  fracture: 'fracturing-orb'
}

const COMPANION_OMENS: Record<string, string[]> = {
  'exalted-orb': ['omen-of-sinistral-exaltation', 'omen-of-dextral-exaltation', 'omen-of-greater-exaltation', 'omen-of-homogenising-exaltation'],
  'perfect-exalted-orb': ['omen-of-sinistral-exaltation', 'omen-of-dextral-exaltation'],
  'orb-of-annulment': ['omen-of-whittling', 'omen-of-sinistral-annulment', 'omen-of-dextral-annulment'],
  'chaos-orb': ['omen-of-sinistral-erasure', 'omen-of-dextral-erasure'],
  'vaal-orb': ['omen-of-corruption']
}

/**
 * Cost attribution for one applied action: the primary orb plus any omen/essence the recommended step
 * told the user to combine with it (omens are invisible in the item text).
 */
export function chargesFor(action: InferredAction, lastStep?: CraftStep): { currency: string; amount: number }[] {
  const stepCurrencies = lastStep?.cost.map((c) => c.currency) ?? []
  if (action === 'essence') {
    return [{ currency: stepCurrencies.find((c) => c.includes('essence')) ?? 'greater-essence-of-the-body', amount: 1 }]
  }
  const orb = PRIMARY_ORB[action]
  if (!orb) return []
  const charges = [{ currency: orb, amount: 1 }]
  for (const omen of COMPANION_OMENS[orb] ?? []) if (stepCurrencies.includes(omen)) charges.push({ currency: omen, amount: 1 })
  return charges
}

function entryFor(item: ParsedItem, prices: PriceSnapshot, valueExalted: number, action: InferredAction, charged: SessionEntry['charged'], added: ModSnapshot[], removed: ModSnapshot[]): SessionEntry {
  return {
    at: Date.now(),
    rarity: item.rarity,
    mods: explicitMods(item).map(snap),
    corrupted: item.corrupted,
    valueExalted,
    action,
    charged,
    chargedExalted: charged.reduce((s, c) => s + c.amount * price(prices, c.currency), 0),
    added,
    removed,
    hit: added.length ? added.every((m) => isKeeper(m, item)) : null
  }
}

function pickPlan(analysis: Analysis, preferredId: string): CraftPlan | undefined {
  const real = analysis.plans.filter((p) => p.id !== 'sell' && p.id !== 'identify')
  return real.find((p) => p.id === preferredId) ?? real[0]
}

const fmt = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(0)} Ex`

export function decide(session: Omit<CraftSession, 'decision' | 'status'>, item: ParsedItem, analysis: Analysis, _prices: PriceSnapshot): Decision {
  const cur = analysis.currentValueExalted
  const realizedExalted = cur - session.startValueExalted - session.spentExalted
  const last = session.entries[session.entries.length - 1]
  const plan = pickPlan(analysis, session.preferredPlanId)
  const target = analysis.targetProfitExalted

  if (item.corrupted || item.mirrored) {
    return {
      verdict: 'finished',
      headline: 'Fertig – Item ist korrumpiert',
      reason: 'Keine weiteren Crafts möglich. Zum Preis vergleichbarer Listings einstellen.',
      forwardProfitExalted: 0,
      realizedExalted
    }
  }

  const strong = strongMods(item).length
  const mods = explicitMods(item).length
  if (item.rarity === 'Rare' && mods >= 6 && strong >= 5) {
    return {
      verdict: 'finished',
      headline: 'Fertig – Top-Item',
      reason: `${strong} von 6 Mods sind T1/T2 und verkaufsrelevant. Jetzt listen; Divine nur bei sichtbar niedrigen Rolls.`,
      plan,
      forwardProfitExalted: 0,
      realizedExalted
    }
  }

  const missedSlam = !!last && last.hit === false
  const missedText = missedSlam ? last.added.map((m) => m.text).join(', ') : ''
  if (plan && plan.profitExalted > 0 && plan.profitOnSuccessExalted >= target) {
    const next = plan.steps[0]
    return {
      verdict: missedSlam ? 'off-plan' : 'continue',
      headline: missedSlam ? `Daneben: „${missedText}“ – Korrektur möglich` : `Weiter: ${next.title}`,
      reason: missedSlam
        ? `Der letzte Mod ist nicht verkaufsrelevant. Route „${plan.title}“ kann ihn retten (EV ${fmt(plan.profitExalted)}, bei Erfolg ${fmt(plan.profitOnSuccessExalted)}).`
        : `Erwarteter Zugewinn ab hier ${fmt(plan.profitExalted)}, bei Erfolg ${fmt(plan.profitOnSuccessExalted)} (${Math.round(plan.successChance * 100)} %).`,
      nextStep: next,
      plan,
      forwardProfitExalted: plan.profitExalted,
      realizedExalted
    }
  }

  const bricked = missedSlam && strong < 2
  return {
    verdict: bricked ? 'bricked' : 'stop-sell',
    headline: bricked ? `Gebrickt: „${missedText}“` : 'Stopp – jetzt verkaufen',
    reason:
      analysis.verdict ??
      (plan
        ? `Beste Route „${plan.title}“ hat ab hier negativen Erwartungswert (${fmt(plan.profitExalted)}). Bereits investierte Currency ist kein Grund weiterzumachen.`
        : 'Keine Route erreicht dein Ziel mehr. Item verkaufen, wie es ist.'),
    plan,
    forwardProfitExalted: plan?.profitExalted ?? 0,
    realizedExalted
  }
}

export function startSession(analysis: Analysis, planId: string, prices: PriceSnapshot): CraftSession {
  const { item } = analysis
  const plan = analysis.plans.find((p) => p.id === planId) ?? analysis.plans[0]
  const base: Omit<CraftSession, 'decision' | 'status'> = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    startedAt: Date.now(),
    itemClass: item.itemClass,
    baseType: item.baseType,
    itemLevel: item.itemLevel,
    preferredPlanId: plan.id,
    planTitle: plan.title,
    goal: plan.goal,
    startValueExalted: analysis.currentValueExalted,
    spent: {},
    spentExalted: 0,
    entries: [entryFor(item, prices, analysis.currentValueExalted, 'none', [], [], [])],
    lastStep: plan.steps[0]
  }
  const decision = decide(base, item, analysis, prices)
  return { ...base, lastStep: decision.nextStep ?? plan.steps[0], decision, status: 'active' }
}

export function advanceSession(session: CraftSession, rawItem: ParsedItem, prices: PriceSnapshot, targetProfitDivine: number, market?: MarketData): { session: CraftSession; analysis: Analysis } {
  const item = resolveItem(rawItem).item
  const prev = session.entries[session.entries.length - 1]
  const action = inferAction(prev, item, session.lastStep)
  const { added, removed } = diffMods(prev.mods, explicitMods(item).map(snap))
  const charged = action === 'none' || action === 'unknown' ? [] : chargesFor(action, session.lastStep)
  const analysis = analyze(item, prices, targetProfitDivine, market)
  const entry = entryFor(item, prices, analysis.currentValueExalted, action, charged, added, removed)

  const spent = { ...session.spent }
  for (const c of charged) spent[c.currency] = (spent[c.currency] ?? 0) + c.amount
  const base: Omit<CraftSession, 'decision' | 'status'> = {
    ...session,
    // Rare/Normal items show the pure base type; magic names embed it – keep the cleanest one.
    baseType: item.rarity === 'Magic' ? session.baseType : item.baseType,
    spent,
    spentExalted: session.spentExalted + entry.chargedExalted,
    entries: action === 'none' ? session.entries : [...session.entries, entry]
  }
  const decision = decide(base, item, analysis, prices)
  const updated: CraftSession = {
    ...base,
    decision,
    lastStep: decision.nextStep ?? session.lastStep,
    status: decision.verdict === 'continue' || decision.verdict === 'off-plan' ? 'active' : 'closed'
  }
  return { session: updated, analysis: { ...analysis, session: updated } }
}

/** Manually book currency the diff cannot see (e.g. an omen used without recommendation). */
export function addManualCost(session: CraftSession, currency: string, amount: number, prices: PriceSnapshot): CraftSession {
  const cost = amount * price(prices, currency)
  return {
    ...session,
    spent: { ...session.spent, [currency]: (session.spent[currency] ?? 0) + amount },
    spentExalted: session.spentExalted + cost,
    decision: { ...session.decision, realizedExalted: session.decision.realizedExalted - cost }
  }
}

export const ACTION_LABEL: Record<InferredAction, string> = {
  transmute: 'Orb of Transmutation',
  augment: 'Orb of Augmentation',
  regal: 'Regal Orb',
  alchemy: 'Orb of Alchemy',
  essence: 'Essenz',
  exalt: 'Exalted Orb',
  'perfect-exalt': 'Perfect Exalted Orb',
  chaos: 'Chaos Orb',
  annul: 'Orb of Annulment',
  divine: 'Divine Orb',
  vaal: 'Vaal Orb',
  fracture: 'Fracturing Orb',
  none: 'Keine Änderung',
  unknown: 'Unbekannte Änderung'
}
