import { describe, expect, it } from 'vitest'
import { parseItem } from '@shared/parser/itemParser'
import { ADVANCED_RARE, NORMAL_BASE, SIMPLE_RING } from './fixtures'


describe('parseItem', () => {
  it('parses an advanced rare with prefixes, suffixes and tiers', () => {
    const item = parseItem(ADVANCED_RARE)!
    expect(item.rarity).toBe('Rare')
    expect(item.name).toBe('Dread Shell')
    expect(item.baseType).toBe('Expert Vaal Cuirass')
    expect(item.itemLevel).toBe(82)
    expect(item.quality).toBe(20)
    expect(item.sockets).toBe(2)
    expect(item.advanced).toBe(true)
    expect(item.prefixes.map((m) => m.stat)).toEqual(['life', 'defencesFlat'])
    expect(item.suffixes.map((m) => m.tier)).toEqual([1, 1, 1])
    expect(item.mods[0].text).toBe('+96 to maximum Life')
    expect(item.mods[2].tags).toEqual(['Elemental', 'Cold', 'Resistance'])
  })

  it('parses a simple description, separating implicit from explicit mods and guessing affix kinds', () => {
    const item = parseItem(SIMPLE_RING)!
    expect(item.corrupted).toBe(true)
    expect(item.advanced).toBe(false)
    const implicit = item.mods.filter((m) => m.kind === 'implicit')
    expect(implicit).toHaveLength(1)
    expect(item.prefixes.map((m) => m.stat)).toEqual(['life'])
    expect(item.suffixes.map((m) => m.stat)).toEqual(['resistance', 'attribute'])
  })

  it('parses a normal base without mods', () => {
    const item = parseItem(NORMAL_BASE)!
    expect(item.rarity).toBe('Normal')
    expect(item.name).toBe('Expert Steeltoe Boots')
    expect(item.mods).toHaveLength(0)
    expect(item.itemLevel).toBe(81)
  })

  it('returns null for non-item text', () => {
    expect(parseItem('hello world')).toBeNull()
    expect(parseItem('')).toBeNull()
  })

  it('handles Windows line endings', () => {
    expect(parseItem(NORMAL_BASE.replace(/\n/g, '\r\n'))!.itemLevel).toBe(81)
  })
})
