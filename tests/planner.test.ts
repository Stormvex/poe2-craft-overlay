import { describe, expect, it } from 'vitest'
import { parseItem } from '@shared/parser/itemParser'
import { analyze, buildPlans } from '@shared/planner/planner'
import { currentValue, potentialValue } from '@shared/planner/valuation'
import { fallbackSnapshot } from '@shared/prices/poe2scout'
import { ADVANCED_RARE, NORMAL_BASE, SIMPLE_RING } from './fixtures'

const prices = fallbackSnapshot('Test')
const div = prices.divineInExalted

/** Advanced rare with 3× T1 desirable mods and 3 open affixes on a top base. */
const HIGH_END_RARE = `Item Class: Body Armours
Rarity: Rare
Dread Shell
Expert Vaal Cuirass
--------
Item Level: 84
--------
{ Prefix Modifier "Prime" (Tier: 1) — Defences }
+180 to maximum Life
{ Suffix Modifier "of the Walrus" (Tier: 1) — Elemental, Cold, Resistance }
+45% to Cold Resistance
{ Suffix Modifier "of the Salamander" (Tier: 1) — Elemental, Fire, Resistance }
+44% to Fire Resistance
`

describe('valuation', () => {
  it('prices a perfect item in multiple divines and a mediocre one in a few exalted', () => {
    const strong = parseItem(HIGH_END_RARE)!
    expect(potentialValue(strong, prices)).toBeGreaterThan(5 * div)
    const simple = parseItem(SIMPLE_RING)!
    expect(currentValue(simple, prices)).toBeLessThan(15)
  })
})

describe('analyze (divine target)', () => {
  it('shows a slam route with divine upside for a rare with T1 mods and open affixes', () => {
    const result = analyze(parseItem(HIGH_END_RARE)!, prices, 1)
    const exalt = result.plans.find((p) => p.id === 'rare-exalt')!
    expect(exalt).toBeDefined()
    expect(exalt.profitOnSuccessExalted).toBeGreaterThanOrEqual(div)
    expect(exalt.successChance).toBeGreaterThan(0)
    expect(exalt.successChance).toBeLessThan(1)
    expect(result.verdict).toBeUndefined()
    expect(result.plans.at(-1)!.id).toBe('sell')
  })

  it('ranks plans by expected profit and always keeps the sell option last', () => {
    const plans = buildPlans(parseItem(HIGH_END_RARE)!, prices, 1)
    const crafts = plans.filter((p) => p.id !== 'sell')
    for (let i = 1; i < crafts.length; i++) expect(crafts[i - 1].profitExalted).toBeGreaterThanOrEqual(crafts[i].profitExalted)
    expect(plans[plans.length - 1].id).toBe('sell')
  })

  it('offers essence routes for a high-end normal base and explains the base roll', () => {
    const plans = buildPlans(parseItem(NORMAL_BASE)!, prices, 0.5)
    const essence = plans.find((p) => p.id === 'normal-essence')
    expect(essence).toBeDefined()
    expect(essence!.steps[0].title).toMatch(/Transmute/)
    expect(essence!.steps.some((s) => s.cost.some((c) => c.currency.includes('essence-of-the-body')))).toBe(true)
  })

  it('hides every route below the divine target and gives a verdict', () => {
    const result = analyze(parseItem(NORMAL_BASE)!, prices, 500)
    expect(result.plans.map((p) => p.id)).toEqual(['sell'])
    expect(result.verdict).toBeTruthy()
  })

  it('rejects low-level bases with an explanation', () => {
    const low = parseItem(NORMAL_BASE.replace('Item Level: 81', 'Item Level: 70'))!
    const result = analyze(low, prices, 1)
    expect(result.plans.map((p) => p.id)).toEqual(['sell'])
    expect(result.verdict).toMatch(/ilvl 79\+/)
  })

  it('asks for the advanced description when a rare has no tier info', () => {
    const plain = parseItem(ADVANCED_RARE.replace(/\{[^}]*\}\n/g, ''))!
    expect(plain.advanced).toBe(false)
    const result = analyze(plain, prices, 1)
    expect(result.verdict).toMatch(/Ctrl\+Alt\+C/)
  })

  it('proposes a Whittling loop for a full rare with strong mods and a low-tier filler', () => {
    const item = parseItem(ADVANCED_RARE)!
    const full = { ...item, prefixes: [...item.prefixes, item.prefixes[0]], mods: [...item.mods, item.mods[0]] }
    const result = analyze(full, prices, 0)
    const whittle = result.plans.find((p) => p.id === 'rare-whittle')
    expect(whittle).toBeDefined()
    // Whittling removes the lowest-level mod: the T3 armour roll – the T1 Light Radius cannot be targeted.
    expect(whittle!.steps[0].title).toContain('Armour')
    expect(whittle!.steps[0].title).toContain('T3')
    expect(whittle!.steps[0].cost.map((c) => c.currency)).toEqual(expect.arrayContaining(['omen-of-whittling', 'orb-of-annulment', 'exalted-orb']))
  })

  it('only offers selling for corrupted items', () => {
    const result = analyze(parseItem(SIMPLE_RING)!, prices, 1)
    expect(result.plans.map((p) => p.id)).toEqual(['sell'])
    expect(result.verdict).toMatch(/Korrumpiert/)
  })

  it('exposes success value, chance and profit-on-success consistently', () => {
    const item = parseItem(HIGH_END_RARE)!
    const plans = buildPlans(item, prices, 0)
    for (const p of plans) {
      expect(p.successChance).toBeGreaterThanOrEqual(0)
      expect(p.successChance).toBeLessThanOrEqual(1)
      expect(p.profitOnSuccessExalted).toBeCloseTo(p.successValueExalted - p.totalCostExalted - currentValue(item, prices), 5)
    }
  })
})


