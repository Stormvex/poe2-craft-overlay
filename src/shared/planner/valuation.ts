import type { ParsedItem, ParsedMod, PriceSnapshot } from '../types'
import { statWeight } from '../parser/statCatalog'

export type Slot = 'weapon' | 'armour' | 'jewellery' | 'other'

export function slotOf(item: ParsedItem): Slot {
  const c = item.itemClass
  if (/Bows|Crossbows|Quarterstaves|Staves|Wands|Sceptres|Maces|Spears|Flails|Daggers|Claws|Swords|Axes/i.test(c))
    return 'weapon'
  if (/Body Armours|Helmets|Gloves|Boots|Shields|Foci|Bucklers|Quivers/i.test(c)) return 'armour'
  if (/Rings|Amulets|Belts/i.test(c)) return 'jewellery'
  return 'other'
}

/** Stats that sell for the given slot – used for the goal text and value synergy. */
export const DESIRED_STATS: Record<Slot, string[]> = {
  weapon: ['physDmgPct', 'physDmgFlat', 'attackSpeed', 'critChance', 'critDmg', 'spellDmg', 'skillLevels', 'eleDmgFlat'],
  armour: ['life', 'resistance', 'chaosRes', 'defencesPct', 'energyShield', 'movementSpeed', 'spirit', 'rarity'],
  jewellery: ['life', 'resistance', 'chaosRes', 'rarity', 'attribute', 'physDmgFlat', 'eleDmgFlat', 'castSpeed', 'spirit'],
  other: []
}

export function tierMultiplier(tier: number | undefined): number {
  if (tier === undefined) return 0.5
  if (tier <= 1) return 1
  if (tier === 2) return 0.7
  if (tier === 3) return 0.45
  if (tier === 4) return 0.3
  return 0.18
}

/** Expected tier multiplier of a freshly rolled mod for a given item level. */
export function expectedTierMultiplier(itemLevel: number): number {
  if (itemLevel >= 82) return 0.55
  if (itemLevel >= 78) return 0.48
  if (itemLevel >= 72) return 0.4
  if (itemLevel >= 65) return 0.32
  return 0.22
}

export function modScore(mod: ParsedMod, slot: Slot): number {
  let w = statWeight(mod.stat)
  if (DESIRED_STATS[slot].includes(mod.stat)) w += 1.5
  return w * tierMultiplier(mod.tier)
}

/** Expected score of one random explicit mod from the pool. */
export function expectedRandomModScore(item: ParsedItem): number {
  const slot = slotOf(item)
  const avgWeight = slot === 'other' ? 2.5 : 4.2
  return avgWeight * expectedTierMultiplier(item.itemLevel)
}

export function baseMultiplier(item: ParsedItem): number {
  let m = 1
  const slot = slotOf(item)
  if (item.itemLevel >= 82) m *= 1.35
  else if (item.itemLevel >= 79) m *= 1.15
  else if (item.itemLevel < 65) m *= 0.5
  if (/Expert|Advanced/i.test(item.baseType)) m *= /Expert/i.test(item.baseType) ? 1.25 : 1.05
  if (slot === 'weapon' && item.quality >= 20) m *= 1.1
  if (slot === 'armour' && item.sockets >= 2) m *= 1.05
  if (slot === 'other') m *= 0.6
  return m
}

/** Converts a mod-score into an Exalted Orb estimate (convex: good items are disproportionately valuable). */
export function scoreToExalted(score: number, item: ParsedItem): number {
  if (score <= 0) return 0
  return 0.2 * Math.pow(score, 1.8) * baseMultiplier(item)
}

export function explicitMods(item: ParsedItem): ParsedMod[] {
  return item.mods.filter((m) => m.kind === 'prefix' || m.kind === 'suffix' || m.kind === 'unknown')
}

export function currentScore(item: ParsedItem): number {
  const slot = slotOf(item)
  const mods = explicitMods(item)
  let score = mods.reduce((s, m) => s + modScore(m, slot), 0)
  const stats = new Set(mods.map((m) => m.stat))
  // synergy bonuses for sellable combinations
  if (slot !== 'weapon' && stats.has('life') && mods.filter((m) => m.stat === 'resistance').length >= 2) score *= 1.25
  if (slot === 'weapon' && stats.has('physDmgPct') && stats.has('physDmgFlat') && stats.has('attackSpeed')) score *= 1.3
  return score
}

export function currentValue(item: ParsedItem): number {
  if (item.rarity === 'Unique') return 0 // unknown without unique price feed
  return scoreToExalted(currentScore(item), item)
}

export function price(prices: PriceSnapshot, id: string): number {
  return prices.prices[id]?.exalted ?? 0
}

export function openAffixes(item: ParsedItem): { prefixes: number; suffixes: number; total: number; known: boolean } {
  const mods = explicitMods(item)
  const unknown = mods.filter((m) => m.kind === 'unknown').length
  const p = item.prefixes.length
  const s = item.suffixes.length
  if (item.rarity === 'Magic') {
    const total = Math.max(0, 2 - mods.length)
    return { prefixes: Math.max(0, 1 - p), suffixes: Math.max(0, 1 - s), total, known: unknown === 0 }
  }
  const max = 3
  if (unknown > 0) {
    const total = Math.max(0, 6 - mods.length)
    return { prefixes: Math.min(total, Math.max(0, max - p)), suffixes: Math.min(total, Math.max(0, max - s)), total, known: false }
  }
  return { prefixes: Math.max(0, max - p), suffixes: Math.max(0, max - s), total: Math.max(0, 6 - mods.length), known: true }
}

/** Worst explicit mod by score, if any. */
export function weakestMod(item: ParsedItem): ParsedMod | undefined {
  const slot = slotOf(item)
  return [...explicitMods(item)].sort((a, b) => modScore(a, slot) - modScore(b, slot))[0]
}

export function preferredEssence(item: ParsedItem): { id: string; stat: string; label: string } {
  const slot = slotOf(item)
  const stats = new Set(explicitMods(item).map((m) => m.stat))
  if (slot === 'weapon') {
    if (/Wands|Sceptres|Staves|Foci/i.test(item.itemClass))
      return { id: 'greater-essence-of-sorcery', stat: 'spellDmg', label: 'Zauberschaden' }
    if (!stats.has('physDmgPct')) return { id: 'greater-essence-of-battle', stat: 'physDmgPct', label: '% Physischer Schaden' }
    return { id: 'greater-essence-of-haste', stat: 'attackSpeed', label: 'Angriffstempo' }
  }
  if (!stats.has('life')) return { id: 'greater-essence-of-the-body', stat: 'life', label: 'Leben' }
  return { id: 'greater-essence-of-flames', stat: 'resistance', label: 'Feuerresistenz' }
}
