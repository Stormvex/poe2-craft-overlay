import { describe, expect, it } from 'vitest'
import { parseItem } from '@shared/parser/itemParser'
import { buildPlans } from '@shared/planner/planner'
import { fallbackSnapshot } from '@shared/prices/poe2scout'
import { ADVANCED_RARE, NORMAL_BASE, SIMPLE_RING } from './fixtures'

const prices = fallbackSnapshot('Test')

describe('buildPlans', () => {
  it('offers essence, alchemy and transmute routes for a normal base and ranks by profit', () => {
    const plans = buildPlans(parseItem(NORMAL_BASE)!, prices)
    const ids = plans.map((p) => p.id)
    expect(ids).toEqual(expect.arrayContaining(['normal-essence', 'normal-alch', 'normal-transmute', 'sell']))
    for (let i = 1; i < plans.length; i++) expect(plans[i - 1].profitExalted).toBeGreaterThanOrEqual(plans[i].profitExalted)
    const essence = plans.find((p) => p.id === 'normal-essence')!
    expect(essence.steps.some((s) => s.cost.some((c) => c.currency === 'greater-essence-of-the-body'))).toBe(true)
    expect(essence.totalCostExalted).toBeCloseTo(0.03 + 0.05 + 5 + 3, 5)
  })

  it('suggests exalting one open suffix with a Dextral omen when prefixes are full', () => {
    const item = parseItem(ADVANCED_RARE.replace(/\{ Suffix Modifier "of the Glowworm"[^\n]*\n[^\n]*\n/, ''))!
    expect(item.suffixes).toHaveLength(2)
    const plans = buildPlans({ ...item, prefixes: [...item.prefixes, item.prefixes[0]], mods: [...item.mods, item.mods[0]] }, prices)
    const exalt = plans.find((p) => p.id === 'rare-exalt')!
    expect(exalt.steps[0].cost.map((c) => c.currency)).toEqual(['omen-of-dextral-exaltation', 'exalted-orb'])
  })

  it('proposes replacing the weak Light Radius suffix on a full rare', () => {
    const item = parseItem(ADVANCED_RARE)!
    const full = { ...item, prefixes: [...item.prefixes, item.prefixes[0]], mods: [...item.mods, item.mods[0]] }
    const plans = buildPlans(full, prices)
    const fix = plans.find((p) => p.id === 'rare-fix')!
    expect(fix.title).toContain('Light Radius')
    expect(fix.steps[0].title).toMatch(/Erasure|Whittling|Chaos/)
  })

  it('only offers selling for corrupted items', () => {
    const plans = buildPlans(parseItem(SIMPLE_RING)!, prices)
    expect(plans.map((p) => p.id)).toEqual(['sell'])
  })

  it('flags plans below the minimum profit threshold', () => {
    const plans = buildPlans(parseItem(NORMAL_BASE)!, prices, 10_000)
    expect(plans.filter((p) => p.id !== 'sell').every((p) => p.warnings.some((w) => w.includes('Mindestgrenze')))).toBe(true)
  })
})
