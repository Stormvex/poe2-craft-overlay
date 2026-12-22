import type { Analysis, CraftPlan, ParsedItem, PriceSnapshot } from '../types'
import { whiteBaseSearchUrl, type BaseMarketQuotes, type MarketQuote } from '../prices/tradeApi'
import { allBases, type KnownBase } from './modpool'
import { analyze } from './planner'
import { slotOf, type Slot } from './valuation'

/**
 * Base finder: which white endgame bases are worth buying/crafting right now?
 *
 * Every known base is turned into a synthetic Normal item at the chosen item level and run through the
 * regular planner (essence routes). That gives an instant heuristic ranking; the caller then calibrates
 * the best candidates against the trade site (price of the white base + price of the finished item).
 */

export type BaseFinderIlvl = 79 | 81 | 82
export const BASE_FINDER_ILVLS: BaseFinderIlvl[] = [79, 81, 82]

export interface BasePlanSummary {
  id: string
  title: string
  goal: string
  totalCostExalted: number
  successChance: number
  successValueExalted: number
  /** Expected profit of the craft itself (base price not included) */
  profitExalted: number
  profitOnSuccessExalted: number
}

export interface BaseCandidate {
  baseType: string
  itemClass: string
  slot: Slot
  dropLevel: number
  ilvl: number
  plan: BasePlanSummary
  /** Expected profit including the base purchase price – the ranking key */
  profitExalted: number
  /** Profit on success including the base purchase price */
  profitOnSuccessExalted: number
  meetsTarget: boolean
  source: 'heuristic' | 'market'
  /** Price of a white base on the trade site (set after market calibration) */
  basePriceExalted?: number
  baseListings?: number
  /** Trade search for buying a white base – always set, no API call needed */
  baseUrl: string
  successPriceExalted?: number
  successListings?: number
  successUrl?: string
  /** Market lookup failed – values are heuristic */
  error?: string
}

export interface BaseFinderResult {
  league: string
  ilvl: number
  targetProfitDivine: number
  fetchedAt: number
  candidates: BaseCandidate[]
  /** Market calibration progress */
  progress: { done: number; total: number }
  running: boolean
  error?: string
}

export type BaseMarket = BaseMarketQuotes

export interface BaseFinderOptions {
  /** Minimum drop level per slot – jewellery bases have far lower drop levels than armour/weapons */
  minDropLevel?: Partial<Record<Slot, number>>
  slots?: Slot[]
}

const DEFAULT_MIN_DROP: Record<Slot, number> = { weapon: 65, armour: 65, jewellery: 50, other: Infinity }

export function syntheticBase(itemClass: string, baseType: string, ilvl: number): ParsedItem {
  return {
    raw: `Item Class: ${itemClass}\nRarity: Normal\n${baseType}\n--------\nItem Level: ${ilvl}\n`,
    itemClass,
    rarity: 'Normal',
    name: baseType,
    baseType,
    itemLevel: ilvl,
    quality: 0,
    sockets: 0,
    corrupted: false,
    mirrored: false,
    unidentified: false,
    advanced: false,
    mods: [],
    prefixes: [],
    suffixes: []
  }
}

/** Endgame bases the finder considers: known slot and drop level above the slot's threshold. */
export function listEndgameBases(opts: BaseFinderOptions = {}): (KnownBase & { slot: Slot })[] {
  const min = { ...DEFAULT_MIN_DROP, ...opts.minDropLevel }
  return allBases()
    .map((b) => ({ ...b, slot: slotOf(syntheticBase(b.itemClass, b.baseType, 82)) }))
    .filter((b) => b.slot !== 'other' && b.dropLevel >= min[b.slot] && (!opts.slots || opts.slots.includes(b.slot)))
    .sort((a, b) => a.itemClass.localeCompare(b.itemClass) || b.dropLevel - a.dropLevel || a.baseType.localeCompare(b.baseType))
}

/** Best crafting route of an analysis: the top qualified plan, otherwise the best rejected one. */
export function bestPlan(analysis: Analysis): CraftPlan | undefined {
  return analysis.plans.find((p) => p.id !== 'sell' && p.steps.length > 0) ?? analysis.rejected?.[0]
}

function summarizePlan(p: CraftPlan): BasePlanSummary {
  return {
    id: p.id,
    title: p.title,
    goal: p.goal,
    totalCostExalted: p.totalCostExalted,
    successChance: p.successChance,
    successValueExalted: p.successValueExalted,
    profitExalted: p.profitExalted,
    profitOnSuccessExalted: p.profitOnSuccessExalted
  }
}

function targetExalted(prices: PriceSnapshot, targetProfitDivine: number): number {
  return Math.max(0, targetProfitDivine) * (prices.divineInExalted > 0 ? prices.divineInExalted : 150)
}

export function sortCandidates(list: BaseCandidate[]): BaseCandidate[] {
  return [...list].sort((a, b) => b.profitExalted - a.profitExalted || b.dropLevel - a.dropLevel || a.baseType.localeCompare(b.baseType))
}

/** Heuristic ranking of all endgame bases at the given item level. Bases without any route are skipped. */
export function rankBases(prices: PriceSnapshot, targetProfitDivine: number, ilvl: number, opts: BaseFinderOptions = {}): BaseCandidate[] {
  const target = targetExalted(prices, targetProfitDivine)
  const out: BaseCandidate[] = []
  for (const b of listEndgameBases(opts)) {
    const item = syntheticBase(b.itemClass, b.baseType, ilvl)
    const plan = bestPlan(analyze(item, prices, targetProfitDivine))
    if (!plan) continue
    out.push({
      baseType: b.baseType,
      itemClass: b.itemClass,
      slot: b.slot,
      dropLevel: b.dropLevel,
      ilvl,
      plan: summarizePlan(plan),
      profitExalted: plan.profitExalted,
      profitOnSuccessExalted: plan.profitOnSuccessExalted,
      meetsTarget: plan.profitOnSuccessExalted >= target,
      source: 'heuristic',
      baseUrl: whiteBaseSearchUrl(prices.league, b.baseType, ilvl)
    })
  }
  return sortCandidates(out)
}

/** The candidates worth a (slow) market lookup: the best `perSlot` of every slot. */
export function marketShortlist(candidates: BaseCandidate[], perSlot = 5): BaseCandidate[] {
  const seen: Record<string, number> = {}
  return candidates.filter((c) => {
    seen[c.slot] = (seen[c.slot] ?? 0) + 1
    return seen[c.slot] <= perSlot
  })
}

const usable = (q?: MarketQuote): q is MarketQuote => !!q && q.total > 0 && q.exalted > 0

/**
 * Re-evaluates a candidate with real listings: the planner is calibrated against the finished-item price,
 * and the purchase price of the white base is subtracted from both profit figures.
 */
export function applyMarket(candidate: BaseCandidate, prices: PriceSnapshot, targetProfitDivine: number, market: BaseMarket): BaseCandidate {
  const target = targetExalted(prices, targetProfitDivine)
  const item = syntheticBase(candidate.itemClass, candidate.baseType, candidate.ilvl)
  const calibrated = usable(market.success)
  const analysis = analyze(item, prices, targetProfitDivine, calibrated ? { league: prices.league, fetchedAt: Date.now(), success: market.success } : undefined)
  const plan = bestPlan(analysis)
  const summary = plan ? summarizePlan(plan) : candidate.plan
  const basePrice = market.base ? (market.base.total > 0 ? market.base.exalted : 0) : undefined
  const profit = summary.profitExalted - (basePrice ?? 0)
  const profitOnSuccess = summary.profitOnSuccessExalted - (basePrice ?? 0)
  return {
    ...candidate,
    plan: summary,
    profitExalted: profit,
    profitOnSuccessExalted: profitOnSuccess,
    meetsTarget: profitOnSuccess >= target,
    source: calibrated ? 'market' : 'heuristic',
    basePriceExalted: basePrice,
    baseListings: market.base?.total,
    baseUrl: market.base?.url ?? candidate.baseUrl,
    successPriceExalted: market.success?.exalted,
    successListings: market.success?.total,
    successUrl: market.success?.url,
    error: undefined
  }
}
