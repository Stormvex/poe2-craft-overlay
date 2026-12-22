import type { Analysis, CraftPlan, CraftStep, ParsedItem, ParsedMod, PriceSnapshot } from '../types'
import type { MarketData, MarketQuote } from '../prices/tradeApi'
import { poolForItem, resolveItem, summarize } from './modpool'
import { statLabel } from '../parser/statCatalog'
import {
  DESIRED_STATS,
  currentScore,
  expectedDesiredModScore,
  expectedRandomModScore,
  explicitMods,
  isHighEndBase,
  modScore,
  openAffixes,
  pDesired,
  pGood,
  potentialValue,
  preferredEssence,
  price,
  scoreToExalted,
  slotOf,
  strongMods,
  weakestMod
} from './valuation'

/**
 * High-value crafting planner.
 *
 * Every route is modelled as a gamble: a success value (what the item sells for when the craft hits
 * its target), a success chance and a fail value. Plans whose profit-on-success is below the user's
 * target (default: 1 Divine) are not shown at all – the tool is meant to find the handful of items
 * that can become multi-divine, not to squeeze a few Exalted out of mediocre rares.
 */

interface Ctx {
  item: ParsedItem
  prices: PriceSnapshot
  /** Minimum profit on success in Exalted */
  target: number
  /** Value of the item as it is (market price when available, heuristic otherwise) */
  cur: number
  /** Value of the perfect item on this base */
  potential: number
  /** Converts a mod score into Exalted, calibrated against the market when possible */
  val: (score: number) => number
  /** Confidence bonus from market calibration (0 without market data) */
  marketConfidence: number
  market?: MarketData
}

const usable = (q?: MarketQuote): q is MarketQuote => !!q && q.total > 0 && q.exalted > 0

/**
 * Builds the valuation context. When the trade site returned listings for the slot's target archetype,
 * the whole score→Exalted curve is scaled so that the "finished" item is worth what such items actually
 * list for; the current value is taken from listings with the item's own mods when available.
 */
export function makeCtx(item: ParsedItem, prices: PriceSnapshot, target: number, market?: MarketData): Ctx {
  const heuristic = (score: number): number => scoreToExalted(score, item, prices)
  let k = 1
  let cap = Infinity
  let marketConfidence = 0
  if (usable(market?.success)) {
    // The target archetype corresponds to roughly five desirable ~T2 mods; items above that threshold
    // sell for more, but the market curve flattens – cap at 3× the cheapest comparable listing.
    const goalScore = 5 * expectedDesiredModScore(item, 0.8) * 1.1
    const h = heuristic(goalScore)
    const m = market!.success!.exalted
    if (h > 0) k = Math.max(0.05, Math.min(50, m / h))
    cap = 3 * m
    marketConfidence = market!.success!.total >= 5 ? 0.3 : 0.15
  }
  const val = (score: number): number => Math.min(cap, heuristic(score) * k)
  const cur = usable(market?.current) ? market!.current!.exalted : item.rarity === 'Unique' ? 0 : val(currentScore(item))
  const potential =
    item.rarity === 'Unique' || item.corrupted || item.mirrored ? cur : Math.max(cur, Math.min(cap, potentialValue(item, prices) * k))
  return { item, prices, target, cur, potential, val, marketConfidence, market }
}

interface BuildOpts {
  id: string
  title: string
  summary: string
  goal: string
  successScore?: number
  successValue?: number
  successChance: number
  failScore?: number
  failValue?: number
  confidence: number
  warnings?: string[]
}

type Side = 'prefix' | 'suffix' | 'any'
type Cost = { currency: string; amount: number }

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const pct = (p: number): string => `${Math.round(p * 100)} %`
const fmtMod = (text: string): string => text.split('\n')[0]

class PlanBuilder {
  private steps: CraftStep[] = []
  constructor(private ctx: Ctx) {}

  get stepCount(): number {
    return this.steps.length
  }

  step(title: string, description: string, cost: Cost[] = [], note?: string): this {
    const expectedExalted = cost.reduce((s, c) => s + c.amount * price(this.ctx.prices, c.currency), 0)
    this.steps.push({ index: this.steps.length + 1, title, description, cost, note, expectedExalted })
    return this
  }

  build(opts: BuildOpts): CraftPlan {
    const { cur, val } = this.ctx
    const totalCostExalted = this.steps.reduce((s, st) => s + st.expectedExalted, 0)
    const successValue = opts.successValue ?? val(opts.successScore ?? 0)
    const failValue = opts.failValue ?? (opts.failScore !== undefined ? val(opts.failScore) : cur * 0.5)
    const p = clamp01(opts.successChance)
    const ev = p * successValue + (1 - p) * failValue
    const warnings = [...(opts.warnings ?? [])]
    const profitExalted = ev - totalCostExalted - cur
    if (opts.id !== 'sell' && profitExalted < 0)
      warnings.push('Erwartungswert negativ – reine Lotterie. Nur mit Budget spielen, das weg sein darf.')
    return {
      id: opts.id,
      title: opts.title,
      summary: opts.summary,
      goal: opts.goal,
      steps: this.steps,
      totalCostExalted,
      estimatedValueExalted: ev,
      profitExalted,
      successValueExalted: successValue,
      successChance: p,
      profitOnSuccessExalted: successValue - totalCostExalted - cur,
      confidence: Math.min(0.95, opts.confidence + (opts.id === 'sell' ? 0 : this.ctx.marketConfidence)),
      warnings
    }
  }
}

// ---------------------------------------------------------------- helpers

/** Repeat an attempt with per-try chance p until it hits, with a budget of ~2× the expected tries. */
function loop(p: number, budgetFactor = 2): { tries: number; chance: number } {
  const safeP = Math.max(0.01, Math.min(1, p))
  const maxTries = Math.max(1, Math.ceil(budgetFactor / safeP))
  const chance = 1 - Math.pow(1 - safeP, maxTries)
  return { tries: chance / safeP, chance }
}

function sideOf(mod: ParsedMod): Side {
  return mod.kind === 'prefix' || mod.kind === 'suffix' ? mod.kind : 'any'
}

function sideName(side: Side): string {
  return side === 'prefix' ? 'Prefix' : side === 'suffix' ? 'Suffix' : 'Affix'
}

function goalText(item: ParsedItem): string {
  const slot = slotOf(item)
  const stats = DESIRED_STATS[slot].slice(0, 4).map(statLabel)
  return stats.length ? `${stats.join(' + ')} – alles T1/T2` : 'Hochwertige Mods'
}

function sideOmen(kind: 'exaltation' | 'erasure' | 'annulment', side: Side): string | undefined {
  if (side === 'prefix') return `omen-of-sinistral-${kind}`
  if (side === 'suffix') return `omen-of-dextral-${kind}`
  return undefined
}

function omenLabel(side: Side, kind: string): string {
  return `Omen of ${side === 'prefix' ? 'Sinistral' : 'Dextral'} ${kind}`
}

/** Probability that a fresh mod is desirable *and* at most T3 (good enough to keep on a high-end item). */
function pKeeper(item: ParsedItem, side: Side): number {
  return pGood(item, side, 3)
}

/** True when strong and weak mods can be told apart (advanced text or every mod identified in the game data). */
function tiersKnown(item: ParsedItem): boolean {
  return item.advanced || !!item.resolved
}

const WHITTLE_CYCLE: Cost[] = [
  { currency: 'omen-of-whittling', amount: 1 },
  { currency: 'orb-of-annulment', amount: 1 },
  { currency: 'exalted-orb', amount: 1 }
]

// ---------------------------------------------------------------- entry

export function buildPlans(item: ParsedItem, prices: PriceSnapshot, targetProfitDivine = 1, market?: MarketData): CraftPlan[] {
  return analyze(item, prices, targetProfitDivine, market).plans
}

export function analyze(rawItem: ParsedItem, prices: PriceSnapshot, targetProfitDivine = 1, market?: MarketData): Analysis {
  const div = prices.divineInExalted > 0 ? prices.divineInExalted : 150
  const target = Math.max(0, targetProfitDivine) * div
  const { item, pool } = resolveItem(rawItem)
  const ctx = makeCtx(item, prices, target, market)
  const { cur, potential } = ctx
  const base: Omit<Analysis, 'plans'> = {
    item,
    prices,
    currentValueExalted: cur,
    potentialValueExalted: potential,
    targetProfitExalted: target,
    market,
    pool: pool && slotOf(item) !== 'other' ? summarize(item, pool, DESIRED_STATS[slotOf(item)]) : undefined
  }

  if (item.mirrored) {
    const verdict = 'Gespiegelte Items können nicht verändert werden.'
    return { ...base, plans: [sellAsIs(ctx, verdict)], verdict }
  }
  if (item.corrupted) {
    const verdict = 'Korrumpierte Items können nicht weiter gecraftet werden.'
    return { ...base, plans: [sellAsIs(ctx, verdict)], verdict }
  }
  if (item.unidentified) return { ...base, plans: [identifyFirst(ctx)] }
  if (item.rarity === 'Unique') return { ...base, plans: [uniqueAdvice(ctx)], verdict: 'Unique – Preis manuell prüfen.' }

  let candidates: CraftPlan[] = []
  switch (item.rarity) {
    case 'Normal':
    case 'Magic':
      if (isHighEndBase(item)) candidates = essenceRoutes(ctx)
      break
    case 'Rare':
      candidates = rareRoutes(ctx)
      break
    default: {
      const verdict = 'Unbekannte Seltenheit.'
      return { ...base, plans: [sellAsIs(ctx, verdict)], verdict }
    }
  }

  const qualified = candidates
    .filter((p) => p.steps.length > 0 && p.successChance >= 0.01 && p.profitOnSuccessExalted >= target)
    .sort((a, b) => b.profitExalted - a.profitExalted)

  const verdict = qualified.length ? undefined : explainNoRoute(ctx, candidates)
  const rejected = candidates
    .filter((p) => p.steps.length > 0 && !qualified.includes(p))
    .sort((a, b) => b.profitOnSuccessExalted - a.profitOnSuccessExalted)
    .slice(0, 3)
  return { ...base, plans: [...qualified, sellAsIs(ctx, verdict)], verdict, rejected: rejected.length ? rejected : undefined }
}

function explainNoRoute(ctx: Ctx, candidates: CraftPlan[]): string {
  const { item, prices, target } = ctx
  if (usable(ctx.market?.success) && ctx.potential - ctx.cur < target)
    return `Fertige ${item.baseType} (${ctx.market!.success!.label.replace(/^Ziel: /, '')}) listen aktuell ab ~${Math.round(ctx.market!.success!.exalted)} ex – der Zugewinn bleibt unter deinem Ziel von ${targetTxtOf(ctx)}.`
  const div = prices.divineInExalted || 150
  const targetTxt = `${(target / div).toFixed(1)} div`
  if (slotOf(item) === 'other') return 'Für diese Item-Klasse gibt es keine Multi-Divine-Craftroute.'
  if (!isHighEndBase(item))
    return `Base nicht high-end (ilvl ${item.itemLevel}, ${item.baseType}). Für ≥ ${targetTxt} Profit brauchst du ilvl 79+ und eine Endgame-Base (Drop-Level 65+, z. B. Utzaal Cuirass, Vaal Greaves; Schmuck: ilvl 79+).`
  if (item.rarity === 'Rare' && !tiersKnown(item))
    return poolForItem(item)
      ? 'Nicht alle Mods konnten den Spieldaten zugeordnet werden – im Spiel Ctrl+Alt+C nutzen (Advanced-Beschreibung) und erneut prüfen.'
      : 'Base nicht in den Spieldaten und keine Tier-Infos – im Spiel Ctrl+Alt+C nutzen (Advanced-Beschreibung) und erneut prüfen.'
  if (item.rarity === 'Rare' && strongMods(item).length < 2)
    return `Zu wenige T1/T2-Mods als Fundament (${strongMods(item).length}). Jede Route wäre hier eine Lotterie weit unter ${targetTxt} Erwartung.`
  if (item.rarity === 'Magic' && candidates.length === 0)
    return 'Die vorhandenen magischen Mods sind nicht verkaufsrelevant – lieber eine frische Base nehmen.'
  if (ctx.potential - ctx.cur < target)
    return `Selbst perfekt gecraftet läge der Zugewinn unter deinem Ziel von ${targetTxt}.`
  if (candidates.length) return `Alle Routen bleiben bei Erfolg unter ${targetTxt} Profit – Kosten (Omens/Essenzen) fressen den Zugewinn.`
  return `Keine Route erreicht dein Ziel von ${targetTxt}.`
}

function targetTxtOf(ctx: Ctx): string {
  const div = ctx.prices.divineInExalted || 150
  return `${(ctx.target / div).toFixed(1)} div`
}

// ---------------------------------------------------------------- generic plans

function sellAsIs(ctx: Ctx, reason?: string): CraftPlan {
  const value = ctx.cur
  return new PlanBuilder(ctx)
    .step('Nicht craften', reason ?? 'Kein Craft mit ausreichendem Upside. Item verkaufen oder als Base für Rekombination aufheben.')
    .build({
      id: 'sell',
      title: 'Nicht craften – verkaufen / liegen lassen',
      summary: reason ?? 'Kein Weg zu deinem Zielprofit.',
      goal: 'Zeit und Currency für bessere Bases sparen',
      successValue: value,
      failValue: value,
      successChance: 1,
      confidence: 0.5
    })
}

function identifyFirst(ctx: Ctx): CraftPlan {
  return new PlanBuilder(ctx)
    .step('Identifizieren', 'Item beim Hooded One identifizieren, danach erneut den Hotkey drücken.')
    .build({
      id: 'identify',
      title: 'Zuerst identifizieren',
      summary: 'Ohne Mods ist keine Bewertung möglich.',
      goal: '–',
      successValue: 0,
      failValue: 0,
      successChance: 1,
      confidence: 0
    })
}

function uniqueAdvice(ctx: Ctx): CraftPlan {
  return new PlanBuilder(ctx)
    .step('Preis prüfen', 'Unique-Preise variieren stark – Trade-Preis in der aktuellen Liga prüfen.')
    .step(
      'Nur bei teuren Uniques: Omen of Corruption + Vaal Orb',
      'Verhindert das Verschlechtern beim Korrumpieren; Chance auf verbesserte Implicits/Sockel, die bei Top-Uniques mehrere Divine Aufpreis bringen.',
      [
        { currency: 'omen-of-corruption', amount: 1 },
        { currency: 'vaal-orb', amount: 1 }
      ]
    )
    .build({
      id: 'unique-vaal',
      title: 'Unique: Verkaufen oder geschützt korrumpieren',
      summary: 'Uniques lassen sich nur durch Korruption verändern.',
      goal: 'Besseres Implicit / Sockel',
      successValue: 0,
      failValue: 0,
      successChance: 0.25,
      confidence: 0.2,
      warnings: ['Unique-Preisdaten werden nicht geladen – Wert manuell prüfen.']
    })
}

// ---------------------------------------------------------------- Normal / Magic → Essence

function essenceRoutes(ctx: Ctx): CraftPlan[] {
  const { item, prices } = ctx
  const slot = slotOf(item)
  const mods = explicitMods(item)
  const ess = preferredEssence(item)
  const potential = ctx.potential

  // A magic item whose existing mods are not sellable is a bad start – no route.
  if (item.rarity === 'Magic' && mods.some((m) => !DESIRED_STATS[slot].includes(m.stat))) return []

  const perfectPrice = ess.perfectId ? price(prices, ess.perfectId) : 0
  const usePerfect = perfectPrice > 0 && perfectPrice < potential * 0.2
  const essId = usePerfect && ess.perfectId ? ess.perfectId : ess.id
  const essLabel = `${usePerfect ? 'Perfect' : 'Greater'} Essence: ${ess.label}`
  const essScore = modScore({ text: '', kind: 'prefix', tags: [], stat: ess.stat, fractured: false, tier: 1 }, slot) * (usePerfect ? 1 : 0.75)

  const pAny = pDesired(item, 'any')
  const pBoth = Math.pow(pAny, 2)
  const openAfter = 3
  const pAll = Math.pow(pAny, openAfter)

  // Shared opening steps (base roll / aug + essence) and the score reached before the slams.
  const opening = (b: PlanBuilder): number => {
    let score: number
    if (item.rarity === 'Normal') {
      const tries = 1 / pBoth
      b.step(
        'Base rollen: Transmute + Augmentation',
        `Orb of Transmutation, dann Orb of Augmentation. Beide Mods müssen zur Zielliste gehören (${goalText(item)}) – sonst neue Base, es gibt kein Scouring.`,
        [
          { currency: 'orb-of-transmutation', amount: tries },
          { currency: 'orb-of-augmentation', amount: tries }
        ],
        `Chance pro Base ≈ ${pct(pBoth)} → im Schnitt ${tries.toFixed(0)} Bases. Bases vom Mapping sammeln statt kaufen.`
      )
      score = 2 * expectedDesiredModScore(item, 0.6)
    } else {
      score = mods.reduce((s, m) => s + modScore(m, slot), 0)
      if (mods.length < 2) {
        b.step('Orb of Augmentation', 'Zweiten Mod hinzufügen – muss zur Zielliste gehören, sonst Item verwerfen.', [{ currency: 'orb-of-augmentation', amount: 1 / pAny }], `Chance ≈ ${pct(pAny)}.`)
        score += expectedDesiredModScore(item, 0.6)
      }
    }
    b.step(
      essLabel,
      `Essenz auf das magische Item: wird selten und erhält garantiert ${usePerfect ? 'einen T1' : 'einen hohen'} ${ess.label}-Mod.`,
      [{ currency: essId, amount: 1 }],
      usePerfect ? 'Perfect Essence lohnt hier, weil der garantierte T1-Mod einen großen Teil des Zielwerts ausmacht.' : undefined
    )
    return score + essScore
  }

  const routes: CraftPlan[] = []
  const prefix = item.rarity === 'Normal' ? 'normal' : 'magic'

  // Variant A: pure slams with stop rule
  {
    const b = new PlanBuilder(ctx)
    const score = opening(b)
    b.step(
      `${openAfter}× Exalted Orb (Stopp-Regel!)`,
      'Nach jedem Slam Hotkey drücken. Sobald ein Mod nicht zur Zielliste gehört: aufhören, Item als Zwischenstufe verkaufen oder die Whittling-Variante prüfen.',
      [{ currency: 'exalted-orb', amount: openAfter }],
      `Chance, dass alle ${openAfter} Slams passen ≈ ${pct(pAll)}.`
    )
    routes.push(
      b.build({
        id: `${prefix}-essence`,
        title: `Essenz-Craft (${ess.label} garantiert) + Exalt-Slams`,
        summary: 'Schlüssel-Mod garantiert, Rest Lotterie – günstig, aber selten das Top-Ergebnis.',
        goal: goalText(item),
        successScore: (score + openAfter * expectedDesiredModScore(item, 0.6)) * 1.1,
        successChance: pAll,
        failScore: score + openAfter * expectedRandomModScore(item),
        confidence: 0.35
      })
    )
  }

  // Variant B: fix bad slams with the Whittling loop (expensive but converges)
  const expectedBad = openAfter * (1 - pAny)
  const fix = loop(pKeeper(item, 'any'))
  const cycleCost = WHITTLE_CYCLE.reduce((s, c) => s + c.amount * price(prices, c.currency), 0)
  if (cycleCost > 0 && cycleCost * fix.tries * expectedBad < potential) {
    const b = new PlanBuilder(ctx)
    const score = opening(b)
    b.step(`${openAfter}× Exalted Orb`, 'Alle offenen Affixe füllen – schlechte Mods sind okay, sie werden im nächsten Schritt ersetzt.', [{ currency: 'exalted-orb', amount: openAfter }])
    b.step(
      'Whittling-Loop für jeden schlechten Mod',
      'Omen of Whittling + Orb of Annulment entfernt den Mod mit dem niedrigsten Level (= dein schlechter Slam), dann Exalted Orb neu slammen. Wiederholen, bis der Slot einen passenden T1–T3-Mod hat.',
      WHITTLE_CYCLE.map((c) => ({ ...c, amount: c.amount * fix.tries * expectedBad })),
      `Erwartet ${expectedBad.toFixed(1)} schlechte Slams × ${fix.tries.toFixed(1)} Zyklen. Whittling trifft immer den Mod mit dem niedrigsten Level – wenn ein guter Mod niedriger liegt als der schlechte: stoppen.`
    )
    routes.push(
      b.build({
        id: `${prefix}-essence-whittle`,
        title: 'Essenz-Craft + Whittling-Loop (deterministischer)',
        summary: 'Schlechte Slams werden systematisch ersetzt – teurer, aber hohe Fertigstellungsquote.',
        goal: goalText(item),
        successScore: (score + openAfter * expectedDesiredModScore(item, 0.7)) * 1.1,
        successChance: Math.pow(fix.chance, Math.max(1, expectedBad)),
        failScore: score + openAfter * expectedDesiredModScore(item, 0.45),
        confidence: 0.35,
        warnings: ['Whittling-Preise schwanken stark – vor dem Start aktuelle Omen-Preise prüfen.']
      })
    )
  }

  return routes
}

// ---------------------------------------------------------------- Rare

function rareRoutes(ctx: Ctx): CraftPlan[] {
  const { item, prices, target } = ctx
  if (!tiersKnown(item)) return [] // without tiers we cannot tell strong from weak – verdict explains

  const slot = slotOf(item)
  const open = openAffixes(item)
  const mods = explicitMods(item)
  const strong = strongMods(item)
  const weak = mods.filter((m) => !strong.includes(m))
  const routes: CraftPlan[] = []
  const cur = ctx.cur
  const baseScore = currentScore(item)
  const strongScore = strong.reduce((s, m) => s + modScore(m, slot), 0)

  // 1) Open affixes → slam (also as Perfect Exalted variant when the upside justifies it)
  if (open.total > 0 && strong.length >= 1) {
    const sides: { side: Side; n: number }[] = open.known
      ? [
          { side: 'prefix' as Side, n: open.prefixes },
          { side: 'suffix' as Side, n: open.suffixes }
        ].filter((s) => s.n > 0)
      : [{ side: 'any' as Side, n: open.total }]

    for (const perfect of [false, true]) {
      const orb = perfect ? 'perfect-exalted-orb' : 'exalted-orb'
      if (perfect && price(prices, orb) <= 0) continue
      const b = new PlanBuilder(ctx)
      const orbLabel = `${perfect ? 'Perfect ' : ''}Exalted Orb`
      let p = 1
      let score = baseScore
      let fail = baseScore
      const tierMult = perfect ? 0.9 : 0.6

      // Both sides open: force the side with the better pool first via Sinistral/Dextral omen.
      if (sides.length === 2) {
        const best = [...sides].sort((a, b2) => pDesired(item, b2.side) - pDesired(item, a.side))[0]
        const omen = sideOmen('exaltation', best.side)
        if (omen && price(prices, omen) > 0 && price(prices, omen) < target * 0.15)
          b.step(
            `${omenLabel(best.side, 'Exaltation')} + ${orbLabel}`,
            `Erzwingt einen ${sideName(best.side)} – dort ist der Pool an passenden Mods besser (${pct(pDesired(item, best.side))} statt ${pct(pDesired(item, 'any'))}).`,
            [
              { currency: omen, amount: 1 },
              { currency: orb, amount: 1 }
            ]
          )
      }
      for (const s of sides) {
        p *= Math.pow(pDesired(item, s.side), s.n)
        score += s.n * expectedDesiredModScore(item, tierMult)
        fail += s.n * expectedRandomModScore(item)
      }
      const remaining = open.total - b.stepCount
      if (remaining > 0)
        b.step(
          `${remaining}× ${orbLabel} (Stopp-Regel!)`,
          `Nach jedem Slam Hotkey drücken. Passt der neue Mod nicht zur Zielliste, sofort aufhören – weitere Currency wäre verbrannt.${
            perfect ? ' Perfect Exalted garantiert hohe Tiers, du spielst nur noch um die richtige Mod-Gruppe.' : ''
          }`,
          [{ currency: orb, amount: remaining }],
          `Chance, dass alle offenen Affixe passen ≈ ${pct(p)}.`
        )
      b.step('Bewerten & listen', 'Fertiges Item erneut prüfen; bei Erfolg zum Preis vergleichbarer Trade-Listings einstellen.')
      routes.push(
        b.build({
          id: perfect ? 'rare-exalt-perfect' : 'rare-exalt',
          title: `${open.total} offene Affixe ${perfect ? 'mit Perfect Exalted ' : ''}slammen`,
          summary: `${strong.length} T1/T2-Mod${strong.length === 1 ? '' : 's'} vorhanden, offen: ${open.prefixes} Prefix, ${open.suffixes} Suffix${open.known ? '' : ' (geschätzt)'}.`,
          goal: goalText(item),
          successScore: score * 1.1,
          successChance: p,
          failScore: fail,
          confidence: open.known ? 0.5 : 0.3
        })
      )
    }
  }

  // 2) Whittling loop: replace low-level mods deterministically
  const whittlable = weak.filter((m) => m.tier !== undefined && strong.every((s) => (s.tier ?? 1) < (m.tier as number)))
  if (open.total === 0 && strong.length >= 2 && whittlable.length > 0 && price(prices, 'omen-of-whittling') > 0) {
    const b = new PlanBuilder(ctx)
    const ordered = [...whittlable].sort((a, b2) => (b2.tier ?? 0) - (a.tier ?? 0))
    let chance = 1
    let score = baseScore
    for (const m of ordered) {
      const side = sideOf(m)
      const pFix = pKeeper(item, side)
      const l = loop(pFix)
      chance *= l.chance
      score += expectedDesiredModScore(item, 0.7) - modScore(m, slot)
      const omen = side !== 'any' ? sideOmen('exaltation', side) : undefined
      const useOmen = !!omen && price(prices, omen) > 0 && price(prices, omen) < target * 0.1
      const cycle: Cost[] = useOmen && omen ? [...WHITTLE_CYCLE, { currency: omen, amount: 1 }] : WHITTLE_CYCLE
      b.step(
        `Whittling-Loop: „${fmtMod(m.text)}“ (T${m.tier}) ersetzen`,
        `Omen of Whittling + Orb of Annulment entfernt den Mod mit dem niedrigsten Level – das ist dieser. Danach Exalted Orb${
          useOmen ? ` mit ${omenLabel(side, 'Exaltation')}, damit die Seite stimmt` : ''
        }. Ist der neue Mod schlecht, ist er wieder der niedrigste → Loop wiederholen.`,
        cycle.map((c) => ({ ...c, amount: c.amount * l.tries })),
        `Chance pro Zyklus ≈ ${pct(pFix)} auf einen passenden T1–T3-Mod → ~${l.tries.toFixed(1)} Zyklen. Abbruch, sobald ein guter Mod das niedrigste Level hätte.`
      )
    }
    b.step('Bewerten & listen', 'Ergebnis prüfen; bei 5–6 passenden Mods zum Preis vergleichbarer Listings einstellen.')
    routes.push(
      b.build({
        id: 'rare-whittle',
        title: `${ordered.length} schwache${ordered.length > 1 ? '' : 'n'} Mod${ordered.length > 1 ? 's' : ''} per Whittling ersetzen`,
        summary: `${strong.length} T1/T2-Mods bleiben sicher erhalten, nur die niedrigen Tiers werden getauscht.`,
        goal: goalText(item),
        successScore: score * 1.1,
        successChance: chance,
        failValue: cur,
        confidence: 0.45,
        warnings: ['Whittling trifft den Mod mit dem niedrigsten Mod-Level, nicht zwingend den mit dem schlechtesten Tier – bei gleichen Levels Risiko für einen guten Mod.']
      })
    )
  }

  // 3) Erasure/Chaos loop for a single weak mod that Whittling cannot target
  const weakest = weakestMod(item)
  if (open.total === 0 && strong.length >= 3 && weakest && !whittlable.includes(weakest) && sideOf(weakest) !== 'any') {
    const side = sideOf(weakest)
    const sideMods = side === 'prefix' ? item.prefixes : item.suffixes
    const hit = 1 / Math.max(1, sideMods.length)
    const pSuccess = hit * pKeeper(item, side)
    const pDisaster = 1 - hit
    const chance = pSuccess / (pSuccess + pDisaster)
    const tries = 1 / (pSuccess + pDisaster)
    const omen = sideOmen('erasure', side) as string
    const b = new PlanBuilder(ctx)
    b.step(
      `${omenLabel(side, 'Erasure')} + Chaos Orb`,
      `Chaos Orb entfernt nur einen ${sideName(side)} (${pct(hit)} Chance auf „${fmtMod(weakest.text)}“) und fügt einen neuen hinzu.`,
      [
        { currency: omen, amount: tries },
        { currency: 'chaos-orb', amount: tries }
      ],
      `Erwartet ${tries.toFixed(1)} Versuche. Trifft es einen guten Mod, ist die Route gescheitert (${pct(pDisaster)} pro Versuch).`
    )
    b.step('Bewerten & listen', 'Sobald der neue Mod passt: aufhören und listen.')
    const strongOnSide = strong.filter((m) => sideOf(m) === side)
    const lost = strongOnSide.length ? strongOnSide.reduce((s, m) => s + modScore(m, slot), 0) / strongOnSide.length : 0
    routes.push(
      b.build({
        id: 'rare-erasure',
        title: `„${fmtMod(weakest.text)}“ per Erasure-Chaos ersetzen`,
        summary: 'Whittling greift hier nicht (Level nicht eindeutig) – Chaos mit Seiten-Omen als riskante Alternative.',
        goal: goalText(item),
        successScore: (baseScore - modScore(weakest, slot) + expectedDesiredModScore(item, 0.7)) * 1.1,
        successChance: chance,
        failScore: baseScore - lost,
        confidence: 0.3
      })
    )
  }

  // 4) Fracture a T1 keeper and rebuild the rest with Chaos
  const t1 = strong.filter((m) => m.tier === 1 && !m.fractured)
  if (t1.length >= 1 && strong.length <= 2 && mods.length >= 4 && price(prices, 'fracturing-orb') > 0) {
    const pFract = strong.length / mods.length
    const pKeep = pKeeper(item, 'any')
    const wanted = 3
    const chaosCount = wanted / pKeep / 0.7
    const b = new PlanBuilder(ctx)
    b.step(
      'Fracturing Orb',
      `Fixiert einen zufälligen Mod dauerhaft – Ziel: ${t1.map((m) => `„${fmtMod(m.text)}“`).join(' oder ')} (${pct(pFract)} Chance auf einen T1/T2-Mod).`,
      [{ currency: 'fracturing-orb', amount: 1 }],
      'Trifft es einen schlechten Mod, ist das Item nur noch Vendor-Ware.'
    )
    b.step(
      'Chaos-Loop',
      `Chaos Orbs, bis ${wanted} weitere Mods zur Zielliste gehören. Der fracturierte Mod bleibt immer erhalten. Nach jedem Chaos Hotkey drücken.`,
      [{ currency: 'chaos-orb', amount: chaosCount }],
      `Chance pro Chaos ≈ ${pct(pKeep)} auf einen passenden Mod → ~${chaosCount.toFixed(0)} Chaos. Mit Greater Chaos Orbs (höhere Mindest-Tiers) schneller, aber teurer.`
    )
    b.step('Bewerten & listen', 'Bei 4+ passenden Mods listen; der fracturierte T1-Mod ist das Verkaufsargument.')
    routes.push(
      b.build({
        id: 'rare-fracture',
        title: `„${fmtMod(t1[0].text)}“ fracturen und neu aufbauen`,
        summary: 'Ein Top-Mod, der Rest ist schwach: fixieren und per Chaos um ihn herum craften.',
        goal: goalText(item),
        successScore: (strongScore + wanted * expectedDesiredModScore(item, 0.65) + (5 - wanted) * expectedRandomModScore(item)) * 1.1,
        successChance: pFract * 0.5,
        failValue: cur * 0.5,
        confidence: 0.3
      })
    )
  }

  // 5) Nearly perfect, full → Divine for better rolls
  if (open.total === 0 && strong.length >= 4 && price(prices, 'divine-orb') > 0) {
    const b = new PlanBuilder(ctx)
    b.step('Divine Orb', 'Würfelt alle Mod-Werte innerhalb ihrer Tiers neu. Nur bei sichtbar niedrigen Rolls auf den T1/T2-Mods.', [{ currency: 'divine-orb', amount: 1 }])
    b.step('Bewerten & listen', 'Bei hohen Rolls listen; Käufer von Top-Rares zahlen für Max-Rolls deutlich mehr.')
    routes.push(
      b.build({
        id: 'rare-divine',
        title: 'Rolls mit Divine Orb maximieren',
        summary: `${strong.length} T1/T2-Mods – das Item ist fast fertig, nur die Zahlen sind verbesserbar.`,
        goal: 'Hohe Rolls auf allen Top-Mods',
        successValue: cur * 1.4,
        failValue: cur * 0.85,
        successChance: 0.4,
        confidence: 0.3,
        warnings: ['Nur sinnvoll, wenn die aktuellen Rolls erkennbar im unteren Bereich liegen.']
      })
    )
  }

  // 6) Recombinator: one side is excellent, the other weak
  const strongP = strong.filter((m) => m.kind === 'prefix')
  const strongS = strong.filter((m) => m.kind === 'suffix')
  const goodSide: Side | undefined =
    strongP.length >= 2 && strongS.length <= 1 ? 'prefix' : strongS.length >= 2 && strongP.length <= 1 ? 'suffix' : undefined
  if (goodSide && isHighEndBase(item)) {
    const ours = goodSide === 'prefix' ? strongP : strongS
    const otherSide = goodSide === 'prefix' ? 'Suffix' : 'Prefix'
    const ownSidePlural = goodSide === 'prefix' ? 'Prefixe' : 'Suffixe'
    const partnerMods = 3
    const partnerScore = partnerMods * expectedDesiredModScore(item, 0.85)
    const partnerCost = Math.max(30, ctx.val(partnerScore) * 0.8)
    const wanted = ours.length + partnerMods
    const chance = Math.max(0.08, 0.3 - 0.05 * (wanted - 4))
    const b = new PlanBuilder(ctx)
    b.step(
      `Partner-Item kaufen: ${item.itemClass} mit ${partnerMods} T1/T2-${otherSide}en`,
      `Gleiche Item-Klasse, möglichst ohne ${ownSidePlural} (oder nur schlechte). Keine Mod-Gruppe darf doppelt vorkommen.`,
      [{ currency: 'exalted-orb', amount: partnerCost }],
      'Preis = Schätzung für ein solches Partner-Item auf dem Trade-Markt.'
    )
    b.step(
      'Rekombinator (Reforging Bench)',
      `Beide Items rekombinieren. Ziel: deine ${ours.length} ${ownSidePlural} + die ${partnerMods} ${otherSide}e des Partners.`,
      [],
      `Geschätzte Chance ≈ ${pct(chance)}. Je weniger unerwünschte Mods auf beiden Items, desto höher.`
    )
    b.step('Bewerten & listen', 'Bei Erfolg hast du ein 5–6-Mod-Item mit ausschließlich Top-Mods.')
    routes.push(
      b.build({
        id: 'rare-recombine',
        title: `Rekombinieren: ${ours.length} starke ${ownSidePlural} + Partner`,
        summary: `Eine Seite ist bereits top (${ours.map((m) => fmtMod(m.text)).join(', ')}), die andere schwach.`,
        goal: goalText(item),
        successScore: (strongScore + partnerScore) * 1.1,
        successChance: chance,
        failValue: cur * 0.3,
        confidence: 0.25,
        warnings: ['Rekombinator-Wahrscheinlichkeiten sind Schätzwerte – beide Items werden verbraucht.']
      })
    )
  }

  return routes
}


