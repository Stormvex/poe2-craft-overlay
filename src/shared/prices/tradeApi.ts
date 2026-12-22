import type { ParsedItem, ParsedMod, PriceSnapshot } from '../types'
import { explicitMods, slotOf, strongMods, type Slot } from '../planner/valuation'
import { findBase } from '../planner/modpool'

/**
 * Official trade site (pathofexile.com/trade2) as a price source for *items*.
 *
 * Two quotes are requested per analysed item:
 *  - `current`: listings of the same base with the item's own keeper mods (what the item sells for now)
 *  - `success`: listings of the same base that reach the slot's target archetype (what a finished craft sells for)
 *
 * Quotes are deliberately conservative: cheapest comparable listings, lowest two skipped (price fixers).
 */

export const TRADE_BASE = 'https://www.pathofexile.com/api/trade2'

export interface TradeStatEntry {
  id: string
  text: string
  type: string
}

export interface StatIndex {
  /** normalised mod text (numbers → #, leading sign stripped) → stat id (explicit first, then other types) */
  byText: Record<string, string>
  pseudo: TradeStatEntry[]
  fetchedAt: number
}

export interface StatFilter {
  id: string
  min?: number
  max?: number
}

export interface TradeQuery {
  query: {
    status: { option: 'online' | 'any' }
    type?: string
    stats: { type: 'and'; filters: { id: string; value?: { min?: number; max?: number } }[] }[]
    filters: Record<string, { filters: Record<string, unknown> }>
  }
  sort: { price: 'asc' }
}

export interface MarketQuote {
  /** Conservative sale price in Exalted */
  exalted: number
  /** Number of listings that matched the query */
  total: number
  /** Prices (in Exalted) of the sampled cheapest listings */
  sample: number[]
  /** Human readable description of the query */
  label: string
  /** Link to the search on the trade site */
  url: string
}

export interface MarketData {
  league: string
  fetchedAt: number
  current?: MarketQuote
  success?: MarketQuote
  /** Set when the trade API could not be reached / parsed */
  error?: string
}

export interface TradeFetcher {
  getJson(url: string): Promise<unknown>
  postJson(url: string, body: unknown): Promise<unknown>
}

// ---------------------------------------------------------------- stat index

export function normalizeModText(text: string): string {
  return text
    .split('\n')[0]
    .replace(/\(\d+(\.\d+)?-\d+(\.\d+)?\)/g, '')
    .replace(/\d+(\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildStatIndex(data: unknown): StatIndex {
  const byText: Record<string, string> = {}
  const pseudo: TradeStatEntry[] = []
  const groups = ((data as { result?: unknown })?.result ?? []) as { id?: string; entries?: TradeStatEntry[] }[]
  const ordered = [...groups].sort((a, b) => rank(a.id) - rank(b.id))
  for (const g of ordered) {
    for (const e of g.entries ?? []) {
      if (!e?.id || !e.text) continue
      if (e.id.startsWith('pseudo.')) {
        pseudo.push(e)
        continue
      }
      const key = indexKey(e.text)
      if (!(key in byText)) byText[key] = e.id
    }
  }
  return { byText, pseudo, fetchedAt: Date.now() }
}

function rank(groupId?: string): number {
  if (groupId === 'explicit') return 0
  if (groupId === 'fractured') return 1
  return 5
}

/** Trade texts are inconsistent about the leading sign ("# to maximum Life" vs "+#% to Fire Resistance") – index without it. */
function indexKey(text: string): string {
  return normalizeModText(text).replace(/^\+/, '')
}

export function statIdFor(index: StatIndex, modText: string): string | undefined {
  return index.byText[indexKey(modText)]
}

export function pseudoIdFor(index: StatIndex, pattern: RegExp): string | undefined {
  return index.pseudo.find((p) => pattern.test(p.text))?.id
}

/** Numeric value of a mod: first number, or the average for "Adds X to Y". */
export function modValue(text: string): number {
  const line = text.split('\n')[0].replace(/\(\d+(\.\d+)?-\d+(\.\d+)?\)/g, '')
  const adds = line.match(/Adds (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?)/i)
  if (adds) return (parseFloat(adds[1]) + parseFloat(adds[2])) / 2
  const m = line.match(/-?\d+(\.\d+)?/)
  return m ? parseFloat(m[0]) : 0
}

// ---------------------------------------------------------------- queries

export function buildQuery(opts: {
  baseType?: string
  ilvlMin?: number
  stats: StatFilter[]
  equipment?: Record<string, { min?: number }>
  rarity?: 'nonunique' | 'normal'
}): TradeQuery {
  // PoE2 keeps the item level under type_filters (unlike PoE1). Unpriced listings are filtered client-side
  // because the trade2 sale_type options are not reliably documented.
  const filters: TradeQuery['query']['filters'] = {
    type_filters: { filters: { rarity: { option: opts.rarity ?? 'nonunique' }, ...(opts.ilvlMin ? { ilvl: { min: opts.ilvlMin } } : {}) } },
    misc_filters: { filters: { corrupted: { option: 'false' }, mirrored: { option: 'false' } } }
  }
  if (opts.equipment && Object.keys(opts.equipment).length) filters.equipment_filters = { filters: opts.equipment }
  return {
    query: {
      status: { option: 'online' },
      ...(opts.baseType ? { type: opts.baseType } : {}),
      stats: [
        {
          type: 'and',
          filters: opts.stats.map((s) => ({ id: s.id, ...(s.min !== undefined || s.max !== undefined ? { value: { ...(s.min !== undefined ? { min: s.min } : {}), ...(s.max !== undefined ? { max: s.max } : {}) } } : {}) }))
        }
      ],
      filters
    },
    sort: { price: 'asc' }
  }
}

function keeperMods(item: ParsedItem): ParsedMod[] {
  const slot = slotOf(item)
  const strong = strongMods(item)
  if (strong.length) return strong
  // without tiers (simple copy) fall back to the desirable mods with the highest values
  return explicitMods(item).filter((m) => m.stat !== 'light' && m.stat !== 'reducedReq' && slot !== 'other').slice(0, 3)
}

/** Filters describing the item as it is now: its keeper mods at ≥ 90 % of their rolled values. */
export function currentFilters(item: ParsedItem, index: StatIndex): { stats: StatFilter[]; label: string; missing: string[] } {
  const stats: StatFilter[] = []
  const missing: string[] = []
  for (const m of keeperMods(item)) {
    const id = statIdFor(index, m.text)
    if (!id) {
      missing.push(m.text.split('\n')[0])
      continue
    }
    const v = modValue(m.text)
    stats.push({ id, ...(v > 0 ? { min: Math.floor(v * 0.9) } : {}) })
  }
  const label = stats.length ? `${item.baseType} mit ${stats.length} vergleichbaren Mod${stats.length === 1 ? '' : 's'}` : item.baseType
  return { stats, label, missing }
}

export interface TargetSpec {
  label: string
  stats: StatFilter[]
  equipment?: Record<string, { min?: number }>
  /** Required filters that could not be resolved to a stat id – the quote is skipped when non-empty */
  missing: string[]
}

const TWO_HANDED = /Bows|Crossbows|Quarterstaves|Staves|Two Hand/i
const CASTER = /Wands|Sceptres|Staves|Foci/i

/** Target archetype for the item's slot – thresholds correspond to a "T1/T2 everywhere" rare at the item level. */
export function targetSpec(item: ParsedItem, index: StatIndex): TargetSpec {
  const slot: Slot = slotOf(item)
  const high = item.itemLevel >= 81
  const stats: StatFilter[] = []
  const missing: string[] = []
  const parts: string[] = []
  const want = (text: string | undefined, min: number, label: string, pseudo?: RegExp): void => {
    const id = (pseudo && pseudoIdFor(index, pseudo)) ?? (text ? statIdFor(index, text) : undefined)
    if (!id) {
      missing.push(label)
      return
    }
    stats.push({ id, min })
    parts.push(label)
  }

  if (slot === 'weapon') {
    if (CASTER.test(item.itemClass)) {
      if (/Sceptres/i.test(item.itemClass)) {
        want('+# to Level of all Minion Skills', 3, 'Minion-Skills +3')
        want('+# to Spirit', high ? 50 : 40, 'Spirit')
      } else {
        want('+# to Level of all Spell Skills', high ? 4 : 3, 'Spell-Skills')
        want('#% increased Spell Damage', high ? 90 : 70, '% Zauberschaden')
      }
      return { label: parts.join(' + '), stats, missing }
    }
    const pdps = TWO_HANDED.test(item.itemClass) ? (high ? 480 : 400) : high ? 320 : 260
    parts.push(`pDPS ≥ ${pdps}`)
    return { label: parts.join(' + '), stats, equipment: { pdps: { min: pdps } }, missing }
  }

  if (slot === 'armour') {
    const body = /Body Armours/i.test(item.itemClass)
    want('+# to maximum Life', body ? (high ? 160 : 130) : high ? 130 : 100, 'Leben', /^\+?# total maximum Life$/i)
    want(undefined, high ? 60 : 50, 'Ele-Res gesamt', /^\+?#% total Elemental Resistance$/i)
    if (/Boots/i.test(item.itemClass)) want('#% increased Movement Speed', 30, 'Movement Speed 30')
    return { label: parts.join(' + '), stats, missing }
  }

  if (slot === 'jewellery') {
    const belt = /Belts/i.test(item.itemClass)
    want('+# to maximum Life', belt ? (high ? 150 : 120) : high ? 80 : 65, 'Leben', /^\+?# total maximum Life$/i)
    want(undefined, belt ? 40 : 50, 'Ele-Res gesamt', /^\+?#% total Elemental Resistance$/i)
    if (!belt) want('#% increased Rarity of Items found', high ? 25 : 20, 'Rarity')
    return { label: parts.join(' + '), stats, missing }
  }

  return { label: '', stats, missing: ['Slot ohne Ziel-Archetyp'] }
}

// ---------------------------------------------------------------- quotes

const CURRENCY_CODES: Record<string, string> = {
  exalted: 'exalted-orb',
  divine: 'divine-orb',
  chaos: 'chaos-orb',
  annul: 'orb-of-annulment',
  regal: 'regal-orb',
  vaal: 'vaal-orb',
  mirror: 'mirror-of-kalandra'
}

export function listingPriceInExalted(price: { amount?: number; currency?: string } | undefined, prices: PriceSnapshot): number | undefined {
  if (!price || typeof price.amount !== 'number' || price.amount <= 0 || !price.currency) return undefined
  if (price.currency === 'exalted') return price.amount
  if (price.currency === 'divine') return price.amount * prices.divineInExalted
  const id = CURRENCY_CODES[price.currency]
  const rate = id ? prices.prices[id]?.exalted : undefined
  return rate && rate > 0 ? price.amount * rate : undefined
}

/**
 * Conservative price from the cheapest listings: the two cheapest are ignored (typical price fixing /
 * instant-sold bait), then the next listing counts. With very few listings the median is used.
 * `mode: 'buy'` answers "what do I pay for one" instead: the second-cheapest listing (the cheapest is often gone).
 */
export function quoteFromPrices(sample: number[], total: number, label: string, url: string, mode: 'sell' | 'buy' = 'sell'): MarketQuote | undefined {
  const sorted = [...sample].filter((p) => p > 0).sort((a, b) => a - b)
  if (!sorted.length) return undefined
  let exalted: number
  if (mode === 'buy') exalted = sorted[Math.min(1, sorted.length - 1)]
  else if (sorted.length >= 5) exalted = sorted[2]
  else exalted = sorted[Math.floor((sorted.length - 1) / 2)]
  return { exalted, total, sample: sorted, label, url }
}

export function searchUrl(league: string, id: string): string {
  return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}/${id}`
}

/** Link that opens the trade site with the query pre-filled – needs no API call and never expires like search ids do. */
export function querySearchUrl(league: string, query: TradeQuery): string {
  return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(query))}`
}

/** Buy link for a white base at the given item level or higher. */
export function whiteBaseSearchUrl(league: string, baseType: string, ilvl: number): string {
  return querySearchUrl(league, buildQuery({ baseType, ilvlMin: ilvl, stats: [], rarity: 'normal' }))
}

export async function fetchQuote(
  fetcher: TradeFetcher,
  league: string,
  query: TradeQuery,
  prices: PriceSnapshot,
  label: string,
  mode: 'sell' | 'buy' = 'sell'
): Promise<MarketQuote | undefined> {
  const search = (await fetcher.postJson(`${TRADE_BASE}/search/poe2/${encodeURIComponent(league)}`, query)) as {
    id?: string
    total?: number
    result?: string[]
  }
  if (!search?.id) throw new Error('Trade-Suche ohne Ergebnis-ID')
  const url = searchUrl(league, search.id)
  const ids = (search.result ?? []).slice(0, 10)
  if (!ids.length) return { exalted: 0, total: 0, sample: [], label, url }
  const fetched = (await fetcher.getJson(`${TRADE_BASE}/fetch/${ids.join(',')}?query=${search.id}&realm=poe2`)) as {
    result?: ({ listing?: { price?: { amount?: number; currency?: string } } } | null)[]
  }
  const sample = (fetched?.result ?? [])
    .map((r) => listingPriceInExalted(r?.listing?.price, prices))
    .filter((p): p is number => p !== undefined)
  return quoteFromPrices(sample, search.total ?? ids.length, label, url, mode) ?? { exalted: 0, total: search.total ?? 0, sample: [], label, url }
}

/** True when a market lookup makes sense for this item at all. */
export function marketRelevant(item: ParsedItem): boolean {
  return item.rarity !== 'Unique' && item.rarity !== 'Currency' && item.rarity !== 'Gem' && !item.unidentified && slotOf(item) !== 'other'
}

/**
 * Base type as the trade API expects it. The parsed `baseType` is the raw header line, which for Magic items is
 * the full name ("Prime Vaal Greaves of the Walrus") and for quality items may carry a "Superior " prefix – the
 * API answers both with HTTP 400 "Unknown item base type".
 */
export function tradeBaseType(item: Pick<ParsedItem, 'itemClass' | 'baseType' | 'name' | 'rarity'>): string {
  const known = findBase(item)?.baseType
  if (known) return known
  return item.baseType.replace(/^Superior\s+/i, '').trim()
}

export async function fetchMarket(item: ParsedItem, prices: PriceSnapshot, index: StatIndex, fetcher: TradeFetcher): Promise<MarketData> {
  const league = prices.league
  const data: MarketData = { league, fetchedAt: Date.now() }
  const ilvlMin = Math.max(1, Math.min(item.itemLevel, 82) - 2)
  const baseType = tradeBaseType(item)

  const spec = targetSpec(item, index)
  if (!spec.missing.length && (spec.stats.length || spec.equipment)) {
    const q = buildQuery({ baseType, ilvlMin, stats: spec.stats, equipment: spec.equipment })
    data.success = await fetchQuote(fetcher, league, q, prices, `Ziel: ${spec.label}`)
  }

  if (item.rarity === 'Rare' || item.rarity === 'Magic') {
    const cur = currentFilters(item, index)
    if (cur.stats.length) {
      const q = buildQuery({ baseType, ilvlMin, stats: cur.stats })
      data.current = await fetchQuote(fetcher, league, q, prices, cur.label)
    }
  }
  return data
}

export interface BaseMarketQuotes {
  base?: MarketQuote
  success?: MarketQuote
}

/**
 * Market data for the base finder: what a white base of this type costs (buy price) and what the finished
 * target archetype sells for. `item` is a synthetic Normal item of the base at the wanted item level.
 */
export async function fetchBaseMarket(item: ParsedItem, prices: PriceSnapshot, index: StatIndex, fetcher: TradeFetcher): Promise<BaseMarketQuotes> {
  const league = prices.league
  const baseType = tradeBaseType(item)
  const out: BaseMarketQuotes = {}

  const spec = targetSpec(item, index)
  if (!spec.missing.length && (spec.stats.length || spec.equipment)) {
    const q = buildQuery({ baseType, ilvlMin: Math.max(1, Math.min(item.itemLevel, 82) - 2), stats: spec.stats, equipment: spec.equipment })
    out.success = await fetchQuote(fetcher, league, q, prices, `Ziel: ${spec.label}`)
  }

  const baseQuery = buildQuery({ baseType, ilvlMin: item.itemLevel, stats: [], rarity: 'normal' })
  out.base = await fetchQuote(fetcher, league, baseQuery, prices, `Weiße ${baseType} ilvl ${item.itemLevel}+`, 'buy')
  return out
}
