import { describe, expect, it } from 'vitest'
import { parseItem } from '@shared/parser/itemParser'
import { analyze } from '@shared/planner/planner'
import { fallbackSnapshot } from '@shared/prices/poe2scout'
import { advanceSession, chargesFor, inferAction, matchesSession, startSession } from '@shared/session/craftSession'

const prices = fallbackSnapshot('Test')

const header = (rarity: string, name: string, base: string): string => `Item Class: Body Armours
Rarity: ${rarity}
${name}
${base}
--------
Item Level: 84
--------
`

const BASE = 'Expert Vaal Cuirass'
const LIFE = '{ Prefix Modifier "Prime" (Tier: 1) — Defences }\n+180 to maximum Life\n'
const COLD = '{ Suffix Modifier "of the Walrus" (Tier: 1) — Elemental, Cold, Resistance }\n+45% to Cold Resistance\n'
const FIRE = '{ Suffix Modifier "of the Salamander" (Tier: 1) — Elemental, Fire, Resistance }\n+44% to Fire Resistance\n'
const LIGHTNING = '{ Suffix Modifier "of the Storm" (Tier: 1) — Elemental, Lightning, Resistance }\n+44% to Lightning Resistance\n'
const ARMOUR = '{ Prefix Modifier "Impregnable" (Tier: 1) — Defences, Armour }\n+110% increased Armour\n'
const LIGHT = '{ Suffix Modifier "of the Glowworm" (Tier: 5) — Light }\n15% increased Light Radius\n'
const THORNS = '{ Prefix Modifier "Spiked" (Tier: 6) — Thorns }\n2 to 4 Physical Thorns damage\n'

const rare = (...mods: string[]): string => header('Rare', 'Dread Shell', BASE) + mods.join('')
const magic = (...mods: string[]): string => `Item Class: Body Armours\nRarity: Magic\nPrime Expert Vaal Cuirass of the Walrus\n--------\nItem Level: 84\n--------\n` + mods.join('')
const normal = (): string => `Item Class: Body Armours\nRarity: Normal\n${BASE}\n--------\nItem Level: 84\n`

describe('inferAction', () => {
  const snapOf = (text: string) => {
    const item = parseItem(text)!
    return { rarity: item.rarity, corrupted: item.corrupted, mods: item.mods.map((m) => ({ text: m.text, kind: m.kind, stat: m.stat, tier: m.tier, fractured: m.fractured })) }
  }
  it('recognises the standard currency transitions', () => {
    expect(inferAction(snapOf(normal()), parseItem(magic(LIFE))!)).toBe('transmute')
    expect(inferAction(snapOf(magic(LIFE)), parseItem(magic(LIFE, COLD))!)).toBe('augment')
    expect(inferAction(snapOf(magic(LIFE, COLD)), parseItem(rare(LIFE, COLD, FIRE))!)).toBe('regal')
    expect(inferAction(snapOf(rare(LIFE, COLD, FIRE)), parseItem(rare(LIFE, COLD, FIRE, ARMOUR))!)).toBe('exalt')
    expect(inferAction(snapOf(rare(LIFE, COLD, FIRE, LIGHT)), parseItem(rare(LIFE, COLD, FIRE))!)).toBe('annul')
    expect(inferAction(snapOf(rare(LIFE, COLD, FIRE, LIGHT)), parseItem(rare(LIFE, COLD, FIRE, LIGHTNING))!)).toBe('chaos')
    expect(inferAction(snapOf(rare(LIFE, COLD)), parseItem(rare(LIFE.replace('180', '175'), COLD.replace('45', '42')))!)).toBe('divine')
    expect(inferAction(snapOf(rare(LIFE, COLD)), parseItem(rare(LIFE, COLD) + '--------\nCorrupted\n')!)).toBe('vaal')
    expect(inferAction(snapOf(rare(LIFE, COLD)), parseItem(rare(LIFE, COLD))!)).toBe('none')
  })

  it('uses the recommended step to tell essence from regal and to attribute omens', () => {
    const essenceStep = { index: 1, title: '', description: '', cost: [{ currency: 'greater-essence-of-the-body', amount: 1 }], expectedExalted: 0 }
    expect(inferAction(snapOf(magic(COLD, FIRE)), parseItem(rare(COLD, FIRE, LIFE))!, essenceStep)).toBe('essence')
    expect(chargesFor('essence', essenceStep)).toEqual([{ currency: 'greater-essence-of-the-body', amount: 1 }])
    const whittleStep = { index: 1, title: '', description: '', cost: [{ currency: 'omen-of-whittling', amount: 2 }, { currency: 'orb-of-annulment', amount: 2 }, { currency: 'exalted-orb', amount: 2 }], expectedExalted: 0 }
    expect(chargesFor('annul', whittleStep)).toEqual([{ currency: 'orb-of-annulment', amount: 1 }, { currency: 'omen-of-whittling', amount: 1 }])
    expect(chargesFor('exalt', whittleStep)).toEqual([{ currency: 'exalted-orb', amount: 1 }])
  })
})

describe('session flow', () => {
  it('matches the same base through name changes (magic → rare)', () => {
    const analysis = analyze(parseItem(normal())!, prices, 1)
    const session = startSession(analysis, analysis.plans[0].id, prices)
    expect(matchesSession(session, parseItem(magic(LIFE))!)).toBe(true)
    expect(matchesSession(session, parseItem(rare(LIFE))!)).toBe(true)
    expect(matchesSession(session, parseItem(normal().replace('Item Level: 84', 'Item Level: 70'))!)).toBe(false)
  })

  it('books costs per step, keeps going after a hit and stops after a brick', () => {
    const start = parseItem(rare(LIFE, COLD, FIRE))!
    const analysis = analyze(start, prices, 1)
    const session0 = startSession(analysis, 'rare-exalt', prices)
    expect(session0.decision.verdict).toBe('continue')
    expect(session0.decision.nextStep).toBeDefined()

    const hit = advanceSession(session0, parseItem(rare(LIFE, COLD, FIRE, ARMOUR))!, prices, 1)
    expect(hit.session.entries.at(-1)!.action).toBe('exalt')
    expect(hit.session.entries.at(-1)!.hit).toBe(true)
    expect(hit.session.spent['exalted-orb']).toBe(1)
    expect(hit.session.spentExalted).toBeCloseTo(1)
    expect(['continue', 'finished']).toContain(hit.session.decision.verdict)

    // Same item scanned again without change: nothing is charged.
    const same = advanceSession(hit.session, parseItem(rare(LIFE, COLD, FIRE, ARMOUR))!, prices, 1)
    expect(same.session.spentExalted).toBeCloseTo(1)
    expect(same.session.entries).toHaveLength(hit.session.entries.length)

    const miss = advanceSession(same.session, parseItem(rare(LIFE, COLD, FIRE, ARMOUR, THORNS))!, prices, 1)
    expect(miss.session.entries.at(-1)!.hit).toBe(false)
    expect(miss.session.spent['exalted-orb']).toBe(2)
    expect(['off-plan', 'stop-sell']).toContain(miss.session.decision.verdict)
    expect(miss.session.decision.headline).toContain('Thorns')
  })

  it('declares a 6-mod item with 5 strong mods finished and closes the session', () => {
    const start = parseItem(rare(LIFE, COLD, FIRE, ARMOUR, LIGHTNING))!
    const session0 = startSession(analyze(start, prices, 1), 'rare-exalt', prices)
    const done = advanceSession(session0, parseItem(rare(LIFE, COLD, FIRE, ARMOUR, LIGHTNING, LIGHT))!, prices, 1)
    expect(done.session.decision.verdict).toBe('finished')
    expect(done.session.status).toBe('closed')
    expect(done.session.decision.realizedExalted).toBeGreaterThan(0)
  })

  it('stops immediately when the item gets corrupted', () => {
    const start = parseItem(rare(LIFE, COLD, FIRE))!
    const session0 = startSession(analyze(start, prices, 1), 'rare-exalt', prices)
    const vaal = advanceSession(session0, parseItem(rare(LIFE, COLD, FIRE) + '--------\nCorrupted\n')!, prices, 1)
    expect(vaal.session.entries.at(-1)!.action).toBe('vaal')
    expect(vaal.session.decision.verdict).toBe('finished')
    expect(vaal.session.spent['vaal-orb']).toBe(1)
  })
})
