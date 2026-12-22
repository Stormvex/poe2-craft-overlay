import { describe, expect, it } from 'vitest'
import { parseItem } from '@shared/parser/itemParser'
import { chance, eligible, findBase, poolForItem, resolveItem, summarize, MODPOOL_VERSION } from '@shared/planner/modpool'
import { pGood } from '@shared/planner/valuation'
import { analyze } from '@shared/planner/planner'
import { fallbackSnapshot } from '@shared/prices/poe2scout'
import { SIMPLE_CUIRASS } from './fixtures'

const prices = fallbackSnapshot('Test')

describe('mod database', () => {
  it('ships a game version', () => {
    expect(MODPOOL_VERSION).toMatch(/^\d+\.\d+/)
  })

  it('finds endgame bases exactly and magic bases by name containment', () => {
    const rare = parseItem(SIMPLE_CUIRASS)!
    expect(findBase(rare)).toMatchObject({ itemClass: 'Body Armours', baseType: 'Utzaal Cuirass', dropLevel: 75 })
    const magic = parseItem(`Item Class: Boots\nRarity: Magic\nPrime Vaal Greaves of the Walrus\n--------\nItem Level: 82\n--------\n+40 to maximum Life\n`)!
    expect(findBase(magic)?.baseType).toBe('Vaal Greaves')
    expect(findBase({ ...rare, baseType: 'Expert Vaal Cuirass' })).toBeUndefined()
  })

  it('infers tiers and prefix/suffix kinds from a plain copy', () => {
    const r = resolveItem(parseItem(SIMPLE_CUIRASS)!)
    expect(r.resolved).toBe(true)
    const byText = Object.fromEntries(r.mods.map((m) => [m.text, m]))
    expect(byText['+210 to maximum Life']).toMatchObject({ kind: 'prefix', tier: 2, name: 'Rapturous' })
    expect(byText['+260 to Armour']).toMatchObject({ kind: 'prefix', tier: 2, name: 'Unmoving' })
    expect(byText['+43% to Fire Resistance']).toMatchObject({ kind: 'suffix', tier: 1, name: 'of Tzteosh' })
    expect(r.item.prefixes).toHaveLength(2)
    expect(r.item.suffixes).toHaveLength(2)
  })

  it('excludes present mod groups and level-gated tiers from the eligible pool', () => {
    const item = resolveItem(parseItem(SIMPLE_CUIRASS)!).item
    const pool = poolForItem(item)!
    const el = eligible(item, pool, 'suffix')
    const res = el.mods.filter((m) => m.stat === 'resistance')
    expect(res.length).toBeGreaterThan(0)
    expect(res.some((m) => /Fire|Cold/.test(m.text))).toBe(false)
    expect(res.every((m) => /Lightning/.test(m.text))).toBe(true)
    expect(el.mods.every((m) => m.level <= 82)).toBe(true)
    const low = { ...item, itemLevel: 60 }
    const lowEl = eligible(low, pool, 'suffix')
    expect(lowEl.mods.every((m) => m.level <= 60)).toBe(true)
    expect(lowEl.total).toBeLessThan(el.total)
  })

  it('computes uniform hit chances from the eligible pool', () => {
    const item = resolveItem(parseItem(SIMPLE_CUIRASS)!).item
    const pool = poolForItem(item)!
    const el = eligible(item, pool, 'suffix')
    const lightning = el.mods.filter((m) => m.stat === 'resistance')
    expect(chance(el, (m) => m.stat === 'resistance')).toBeCloseTo(lightning.length / el.total, 10)
    const p = pGood(item, 'suffix', 3)
    expect(p).toBeGreaterThan(0)
    expect(p).toBeLessThan(0.5)
    const s = summarize(item, pool, ['resistance', 'chaosRes'], 3)
    expect(s.baseType).toBe('Utzaal Cuirass')
    expect(s.suffix.goodChance).toBeCloseTo(p, 10)
    expect(s.suffix.good.every((g) => g.tier <= 3)).toBe(true)
  })

  it('does not ask for Ctrl+Alt+C when tiers come from the database', () => {
    const result = analyze(parseItem(SIMPLE_CUIRASS)!, prices, 0.5)
    expect(result.verdict ?? '').not.toMatch(/Ctrl\+Alt\+C/)
    expect(result.pool?.baseType).toBe('Utzaal Cuirass')
    expect(result.plans.length).toBeGreaterThan(1)
  })
})
