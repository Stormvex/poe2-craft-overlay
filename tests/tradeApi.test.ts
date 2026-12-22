import { describe, expect, it } from 'vitest'
import { parseItem } from '@shared/parser/itemParser'
import { analyze } from '@shared/planner/planner'
import { fallbackSnapshot } from '@shared/prices/poe2scout'
import {
  buildQuery,
  buildStatIndex,
  currentFilters,
  fetchBaseMarket,
  fetchMarket,
  modValue,
  normalizeModText,
  quoteFromPrices,
  statIdFor,
  targetSpec,
  tradeBaseType,
  type TradeFetcher
} from '@shared/prices/tradeApi'
import { ADVANCED_RARE, NORMAL_BASE } from './fixtures'

const prices = fallbackSnapshot('Test')
const div = prices.divineInExalted

const STATS_RESPONSE = {
  result: [
    {
      id: 'pseudo',
      label: 'Pseudo',
      entries: [
        { id: 'pseudo.pseudo_total_life', text: '+# total maximum Life', type: 'pseudo' },
        { id: 'pseudo.pseudo_total_elemental_resistance', text: '+#% total Elemental Resistance', type: 'pseudo' }
      ]
    },
    {
      id: 'explicit',
      label: 'Explicit',
      entries: [
        { id: 'explicit.stat_life', text: '# to maximum Life', type: 'explicit' },
        { id: 'explicit.stat_fire', text: '+#% to Fire Resistance', type: 'explicit' },
        { id: 'explicit.stat_cold', text: '+#% to Cold Resistance', type: 'explicit' },
        { id: 'explicit.stat_armour', text: '+# to Armour', type: 'explicit' },
        { id: 'explicit.stat_ms', text: '#% increased Movement Speed', type: 'explicit' },
        { id: 'explicit.stat_phys', text: 'Adds # to # Physical Damage', type: 'explicit' }
      ]
    },
    { id: 'fractured', label: 'Fractured', entries: [{ id: 'fractured.stat_life', text: '+# to maximum Life', type: 'fractured' }] }
  ]
}

const index = buildStatIndex(STATS_RESPONSE)

describe('stat index', () => {
  it('normalises item mod text to the trade placeholder form', () => {
    expect(normalizeModText('+96(76-110) to maximum Life')).toBe('+# to maximum Life')
    expect(normalizeModText('Adds 12 to 24 Physical Damage\nsecond line')).toBe('Adds # to # Physical Damage')
    expect(normalizeModText('27% increased Movement Speed')).toBe('#% increased Movement Speed')
  })

  it('maps mods to explicit ids before fractured ids, tolerating the missing leading sign', () => {
    expect(statIdFor(index, '+96(76-110) to maximum Life')).toBe('explicit.stat_life')
    expect(statIdFor(index, '+27% to Cold Resistance')).toBe('explicit.stat_cold')
    expect(statIdFor(index, 'Something unknown')).toBeUndefined()
    expect(index.pseudo.map((p) => p.id)).toContain('pseudo.pseudo_total_life')
  })

  it('reads mod values, averaging damage ranges', () => {
    expect(modValue('+96(76-110) to maximum Life')).toBe(96)
    expect(modValue('Adds 10 to 30 Physical Damage')).toBe(20)
  })
})

describe('query building', () => {
  it('describes the current item by its keeper mods at 90 % of their values', () => {
    const item = parseItem(ADVANCED_RARE)!
    const cur = currentFilters(item, index)
    const ids = cur.stats.map((s) => s.id).sort()
    expect(ids).toEqual(['explicit.stat_cold', 'explicit.stat_fire', 'explicit.stat_life'])
    expect(cur.stats.find((s) => s.id === 'explicit.stat_life')?.min).toBe(86)
    expect(cur.missing).toEqual([])
  })

  it('uses pseudo life/resistance totals for armour and pDPS for weapons', () => {
    const armour = targetSpec(parseItem(NORMAL_BASE)!, index)
    expect(armour.missing).toEqual([])
    expect(armour.stats.map((s) => s.id)).toEqual(['pseudo.pseudo_total_life', 'pseudo.pseudo_total_elemental_resistance', 'explicit.stat_ms'])

    const bow = parseItem(`Item Class: Bows\nRarity: Normal\nExpert Dualstring Bow\n--------\nItem Level: 82\n`)!
    const spec = targetSpec(bow, index)
    expect(spec.equipment?.pdps?.min).toBeGreaterThan(400)
    expect(spec.stats).toEqual([])
  })

  it('reports missing stat ids instead of building a wrong query', () => {
    const noPseudo = buildStatIndex({ result: STATS_RESPONSE.result.filter((g) => g.id !== 'pseudo') })
    const spec = targetSpec(parseItem(NORMAL_BASE)!, noPseudo)
    expect(spec.missing).toContain('Ele-Res gesamt')
  })

  it('builds a trade2 query with base type, rarity and sorted by price', () => {
    const q = buildQuery({ baseType: 'Expert Vaal Cuirass', ilvlMin: 80, stats: [{ id: 'explicit.stat_life', min: 150 }] })
    expect(q.query.type).toBe('Expert Vaal Cuirass')
    expect(q.query.stats[0].filters).toEqual([{ id: 'explicit.stat_life', value: { min: 150 } }])
    expect(q.query.filters.type_filters.filters.rarity).toEqual({ option: 'nonunique' })
    expect(q.query.filters.type_filters.filters.ilvl).toEqual({ min: 80 })
    expect(q.query.filters.trade_filters).toBeUndefined()
    expect(q.sort).toEqual({ price: 'asc' })
  })

  it('sends the pure base type instead of the magic name or a Superior prefix (API 400 "Unknown item base type")', async () => {
    const magic = parseItem(`Item Class: Boots\nRarity: Magic\nPrime Vaal Greaves of the Walrus\n--------\nItem Level: 82\n--------\n+40 to maximum Life\n`)!
    expect(tradeBaseType(magic)).toBe('Vaal Greaves')
    const superior = parseItem(`Item Class: Boots\nRarity: Normal\nSuperior Unknown Base\n--------\nQuality: +20% (augmented)\nItem Level: 82\n`)!
    expect(tradeBaseType(superior)).toBe('Unknown Base')
    expect(tradeBaseType(parseItem(ADVANCED_RARE)!)).toBe(parseItem(ADVANCED_RARE)!.baseType)

    const bodies: { query: { type?: string } }[] = []
    const fetcher: TradeFetcher = {
      postJson: async (_url, body) => {
        bodies.push(body as { query: { type?: string } })
        return { id: 'x', total: 0, result: [] }
      },
      getJson: async () => ({ result: [] })
    }
    await fetchMarket(magic, prices, index, fetcher)
    expect(bodies.length).toBeGreaterThan(0)
    for (const b of bodies) expect(b.query.type).toBe('Vaal Greaves')
  })
})

describe('quotes', () => {
  it('skips the two cheapest listings when enough are available, median otherwise', () => {
    expect(quoteFromPrices([1, 2, 50, 55, 60, 70], 40, 'x', 'u')?.exalted).toBe(50)
    expect(quoteFromPrices([10, 30, 20], 3, 'x', 'u')?.exalted).toBe(20)
    expect(quoteFromPrices([], 0, 'x', 'u')).toBeUndefined()
  })

  it('answers a buy quote with the second-cheapest listing', () => {
    expect(quoteFromPrices([70, 5, 9, 30], 4, 'x', 'u', 'buy')?.exalted).toBe(9)
    expect(quoteFromPrices([12], 1, 'x', 'u', 'buy')?.exalted).toBe(12)
  })
})

describe('base finder market', () => {
  it('queries the finished archetype and the white base (rarity normal, ilvl ≥ wanted) with a buy quote', async () => {
    const fetcher = mockFetcher({
      s1: [{ amount: 3, currency: 'divine' }, { amount: 3, currency: 'divine' }, { amount: 4, currency: 'divine' }, { amount: 5, currency: 'divine' }, { amount: 6, currency: 'divine' }],
      s2: [{ amount: 2, currency: 'exalted' }, { amount: 8, currency: 'exalted' }, { amount: 20, currency: 'exalted' }]
    })
    const item = parseItem(NORMAL_BASE)!
    const quotes = await fetchBaseMarket(item, prices, index, fetcher)
    expect(quotes.success?.exalted).toBe(4 * div)
    expect(quotes.base?.exalted).toBe(8)
    expect(quotes.base?.total).toBe(3)
    const baseQuery = fetcher.bodies[1] as { query: { type?: string; filters: { type_filters: { filters: { rarity: { option: string }; ilvl: { min: number } } } } } }
    expect(baseQuery.query.type).toBe(item.baseType)
    expect(baseQuery.query.filters.type_filters.filters.rarity).toEqual({ option: 'normal' })
    expect(baseQuery.query.filters.type_filters.filters.ilvl).toEqual({ min: 81 })
  })
})

function mockFetcher(prices: Record<string, { amount: number; currency: string }[]>): TradeFetcher & { calls: string[]; bodies: unknown[] } {
  const calls: string[] = []
  let searchNo = 0
  const bodies: unknown[] = []
  return {
    calls,
    bodies,
    postJson: async (url, body) => {
      calls.push(url)
      bodies.push(body)
      const id = `s${++searchNo}`
      const listings = prices[id] ?? []
      return { id, total: listings.length, result: listings.map((_, i) => `${id}-${i}`) }
    },
    getJson: async (url) => {
      calls.push(url)
      const id = url.match(/query=(s\d+)/)![1]
      return { result: (prices[id] ?? []).map((p) => ({ listing: { price: p } })) }
    }
  }
}

describe('market calibration', () => {
  it('fetches success and current quotes and converts divine listings to exalted', async () => {
    const fetcher = mockFetcher({
      s1: [8, 8.5, 9, 10, 12].map((amount) => ({ amount, currency: 'divine' })),
      s2: [{ amount: 20, currency: 'exalted' }, { amount: 25, currency: 'exalted' }, { amount: 1, currency: 'divine' }]
    })
    const item = parseItem(ADVANCED_RARE)!
    const market = await fetchMarket(item, prices, index, fetcher)
    expect(market.success?.exalted).toBe(9 * div)
    expect(market.success?.total).toBe(5)
    expect(market.current?.exalted).toBe(25)
    expect(fetcher.calls.filter((c) => c.includes('/search/')).length).toBe(2)
  })

  it('scales plan values to the market and takes the current value from listings', () => {
    const item = parseItem(ADVANCED_RARE)!
    const heuristic = analyze(item, prices, 1)
    const market = {
      league: 'Test',
      fetchedAt: Date.now(),
      success: { exalted: 30 * div, total: 12, sample: [], label: 'Ziel', url: 'u' },
      current: { exalted: 40, total: 6, sample: [], label: 'jetzt', url: 'u' }
    }
    const calibrated = analyze(item, prices, 1, market)
    expect(calibrated.currentValueExalted).toBe(40)
    expect(calibrated.potentialValueExalted).toBeGreaterThan(heuristic.potentialValueExalted)
    const h = heuristic.plans.find((p) => p.id === 'rare-recombine')!
    const c = calibrated.plans.find((p) => p.id === 'rare-recombine')!
    expect(c.successValueExalted).toBeGreaterThan(h.successValueExalted)
    expect(c.successValueExalted).toBeLessThanOrEqual(3 * 30 * div)
    expect(c.confidence).toBeGreaterThan(h.confidence)
    // the market makes an extra slam route viable that the heuristic filtered out
    expect(calibrated.plans.some((p) => p.id === 'rare-exalt')).toBe(true)
    expect(calibrated.market).toBe(market)
  })

  it('explains with real listing prices when the market says the craft is not worth it', () => {
    const item = parseItem(ADVANCED_RARE)!
    const market = { league: 'Test', fetchedAt: Date.now(), success: { exalted: 15, total: 50, sample: [], label: 'Ziel: Leben + Res', url: 'u' } }
    const result = analyze(item, prices, 1, market)
    expect(result.plans.filter((p) => p.id !== 'sell')).toHaveLength(0)
    expect(result.verdict).toMatch(/listen aktuell ab ~15 ex/)
  })

  it('ignores empty quotes and falls back to the heuristic', () => {
    const item = parseItem(ADVANCED_RARE)!
    const empty = { league: 'Test', fetchedAt: Date.now(), success: { exalted: 0, total: 0, sample: [], label: '', url: 'u' } }
    expect(analyze(item, prices, 1, empty).currentValueExalted).toBe(analyze(item, prices, 1).currentValueExalted)
  })
})
