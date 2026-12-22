import { describe, expect, it } from 'vitest'
import { applyMarket, listEndgameBases, marketShortlist, rankBases, syntheticBase } from '@shared/planner/baseFinder'
import { analyze } from '@shared/planner/planner'
import { fallbackSnapshot } from '@shared/prices/poe2scout'

const prices = fallbackSnapshot('Test')
const div = prices.divineInExalted

describe('base finder', () => {
  it('lists only endgame bases of craftable slots', () => {
    const bases = listEndgameBases()
    expect(bases.length).toBeGreaterThan(50)
    expect(bases.some((b) => b.baseType === 'Utzaal Cuirass')).toBe(true)
    for (const b of bases) {
      expect(b.slot).not.toBe('other')
      expect(b.dropLevel).toBeGreaterThanOrEqual(b.slot === 'jewellery' ? 50 : 65)
    }
    expect(listEndgameBases({ slots: ['weapon'] }).every((b) => b.slot === 'weapon')).toBe(true)
  })

  it('synthesises a white item the planner treats as a high-end base', () => {
    const item = syntheticBase('Body Armours', 'Utzaal Cuirass', 82)
    const analysis = analyze(item, prices, 1)
    expect(analysis.plans.some((p) => p.id === 'normal-essence')).toBe(true)
    expect(analysis.currentValueExalted).toBe(0)
  })

  it('ranks every base by expected profit without throwing', () => {
    const ranked = rankBases(prices, 1, 82)
    expect(ranked.length).toBeGreaterThan(50)
    for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1].profitExalted).toBeGreaterThanOrEqual(ranked[i].profitExalted)
    for (const c of ranked) {
      expect(c.ilvl).toBe(82)
      expect(c.source).toBe('heuristic')
      expect(c.plan.id).not.toBe('sell')
      expect(c.plan.totalCostExalted).toBeGreaterThan(0)
      expect(c.baseUrl).toContain('/trade2/search/poe2/Test?q=')
    }
    const q = JSON.parse(decodeURIComponent(ranked[0].baseUrl.split('?q=')[1])) as { query: { type: string; filters: { type_filters: { filters: { rarity: { option: string }; ilvl: { min: number } } } } } }
    expect(q.query.type).toBe(ranked[0].baseType)
    expect(q.query.filters.type_filters.filters.rarity.option).toBe('normal')
    expect(q.query.filters.type_filters.filters.ilvl.min).toBe(82)
    const shortlist = marketShortlist(ranked, 2)
    const perSlot = shortlist.reduce<Record<string, number>>((acc, c) => ({ ...acc, [c.slot]: (acc[c.slot] ?? 0) + 1 }), {})
    for (const n of Object.values(perSlot)) expect(n).toBeLessThanOrEqual(2)
  })

  it('calibrates a candidate against listings and subtracts the base price', () => {
    const [cand] = rankBases(prices, 1, 82, { slots: ['armour'] })
    const url = 'https://www.pathofexile.com/trade2/search/poe2/Test/abc'
    const calibrated = applyMarket(cand, prices, 1, {
      success: { exalted: 10 * div, total: 12, sample: [], label: 'Ziel', url },
      base: { exalted: 25, total: 7, sample: [], label: 'Base', url }
    })
    expect(calibrated.source).toBe('market')
    expect(calibrated.basePriceExalted).toBe(25)
    expect(calibrated.baseUrl).toBe(url)
    expect(calibrated.successPriceExalted).toBe(10 * div)
    expect(calibrated.profitExalted).toBeCloseTo(calibrated.plan.profitExalted - 25, 6)
    expect(calibrated.profitOnSuccessExalted).toBeCloseTo(calibrated.plan.profitOnSuccessExalted - 25, 6)

    // no listings for the finished item → stays heuristic, but a base that is not sold costs nothing
    const uncal = applyMarket(cand, prices, 1, { success: { exalted: 0, total: 0, sample: [], label: 'Ziel', url }, base: { exalted: 0, total: 0, sample: [], label: 'Base', url } })
    expect(uncal.source).toBe('heuristic')
    expect(uncal.basePriceExalted).toBe(0)
    expect(uncal.baseUrl).toBe(url)
    expect(uncal.profitExalted).toBeCloseTo(cand.profitExalted, 6)

    // without a base quote the pre-built buy link stays
    expect(applyMarket(cand, prices, 1, {}).baseUrl).toBe(cand.baseUrl)
  })
})
