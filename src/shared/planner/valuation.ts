import type { ParsedItem, ParsedMod, PriceSnapshot } from '../types'
import { STAT_RULES, statWeight } from '../parser/statCatalog'
import { chance, chanceAny, eligible, poolForItem, type PoolMod } from './modpool'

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

export const DESIRED_BONUS = 1.5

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

/** Probability that a fresh mod lands on T1/T2 for the given item level (heuristic). */
export function pHighTier(itemLevel: number): number {
  if (itemLevel >= 82) return 0.3
  if (itemLevel >= 79) return 0.24
  if (itemLevel >= 75) return 0.17
  if (itemLevel >= 65) return 0.1
  return 0.04
}

/** Stats that cannot roll on the given slot – removed from the pool when estimating hit chances. */
const POOL_EXCLUDE: Record<Slot, string[]> = {
  weapon: ['life', 'resistance', 'chaosRes', 'allRes', 'movementSpeed', 'defencesPct', 'defencesFlat', 'energyShield', 'thorns', 'stun', 'rarity', 'lifeRegen', 'itemQuantity'],
  armour: ['physDmgPct', 'physDmgFlat', 'eleDmgFlat', 'spellDmg', 'eleDmgPct', 'attackSpeed', 'castSpeed', 'critChance', 'critDmg', 'leech', 'itemQuantity', 'accuracyFlat'],
  jewellery: ['physDmgPct', 'defencesPct', 'defencesFlat', 'movementSpeed', 'thorns', 'attackSpeed', 'itemQuantity', 'accuracyFlat', 'ailment'],
  other: []
}

export function poolFor(slot: Slot, kind: 'prefix' | 'suffix'): typeof STAT_RULES {
  return STAT_RULES.filter((r) => r.kind === kind && !POOL_EXCLUDE[slot].includes(r.stat))
}

/**
 * Probability that a fresh mod on the given side is a sellable stat for the slot with tier ≤ maxTier.
 * Exact when the base is in the game data (uniform weights, level gate, group exclusion); otherwise a
 * heuristic over the stat catalogue.
 */
export function pGood(item: ParsedItem, side: 'prefix' | 'suffix' | 'any' = 'any', maxTier = 99): number {
  const slot = slotOf(item)
  if (slot === 'other') return 0.1
  const desired = DESIRED_STATS[slot]
  const pool = poolForItem(item)
  if (pool) {
    const pred = (m: PoolMod): boolean => desired.includes(m.stat) && m.tier <= maxTier
    if (side === 'any') {
      const open = openAffixes(item)
      const op = open.known ? open.prefixes : 1
      const os = open.known ? open.suffixes : 1
      return chanceAny(item, pool, op, os, pred)
    }
    return chance(eligible(item, pool, side), pred)
  }
  const base = pDesiredHeuristic(item, side)
  if (maxTier >= 99) return base
  if (maxTier <= 2) return base * pHighTier(item.itemLevel)
  return base * Math.min(0.75, pHighTier(item.itemLevel) * 2)
}

/** Probability that a fresh mod is a sellable stat (any tier). */
export function pDesired(item: ParsedItem, side: 'prefix' | 'suffix' | 'any' = 'any'): number {
  return pGood(item, side, 99)
}

/** Probability that a fresh mod is both desirable and T1/T2 – a "real" hit for multi-divine items. */
export function pGreatHit(item: ParsedItem, side: 'prefix' | 'suffix' | 'any' = 'any'): number {
  return pGood(item, side, 2)
}

function pDesiredHeuristic(item: ParsedItem, side: 'prefix' | 'suffix' | 'any'): number {
  const slot = slotOf(item)
  const mods = explicitMods(item)
  const present = new Set(mods.map((m) => m.stat))
  const resPresent = mods.filter((m) => m.stat === 'resistance').length
  // "resistance" stands for three separate mods (fire/cold/lightning)
  const poolWeight = (stat: string): number => (stat === 'resistance' ? 3 : 1)
  const desiredWeight = (stat: string): number => {
    if (!DESIRED_STATS[slot].includes(stat)) return 0
    if (stat === 'resistance') return Math.max(0, 3 - resPresent)
    return present.has(stat) ? 0 : 1
  }
  const rulesFor = (kind: 'prefix' | 'suffix'): { total: number; desired: number } => {
    const rules = poolFor(slot, kind)
    return {
      total: rules.reduce((s, r) => s + poolWeight(r.stat), 0) + 2 /* unmodelled filler mods */,
      desired: rules.reduce((s, r) => s + desiredWeight(r.stat), 0)
    }
  }
  if (side === 'any') {
    const p = rulesFor('prefix')
    const s = rulesFor('suffix')
    return Math.min(0.6, (p.desired + s.desired) / (p.total + s.total))
  }
  const r = rulesFor(side)
  return Math.min(0.6, r.desired / r.total)
}

export function modScore(mod: ParsedMod, slot: Slot): number {
  let w = statWeight(mod.stat)
  if (DESIRED_STATS[slot].includes(mod.stat)) w += DESIRED_BONUS
  return w * tierMultiplier(mod.tier)
}

/** Score of a T1 mod of the given stat on this slot. */
export function topModScore(stat: string, slot: Slot): number {
  return statWeight(stat) + (DESIRED_STATS[slot].includes(stat) ? DESIRED_BONUS : 0)
}

/** Score of the best possible item for the slot: 3 best prefixes + 3 best suffixes, all T1. */
export function idealScore(slot: Slot): number {
  if (slot === 'other') return 30
  const best = (kind: 'prefix' | 'suffix'): number =>
    STAT_RULES.filter((r) => r.kind === kind && DESIRED_STATS[slot].includes(r.stat))
      .map((r) => topModScore(r.stat, slot))
      .sort((a, b) => b - a)
      .slice(0, 3)
      .reduce((s, v) => s + v, 0)
  return best('prefix') + best('suffix')
}

/** Expected score of one random explicit mod from the pool. */
export function expectedRandomModScore(item: ParsedItem): number {
  const slot = slotOf(item)
  const avgWeight = slot === 'other' ? 2.5 : 4.2
  return avgWeight * expectedTierMultiplier(item.itemLevel)
}

/** Expected score of a mod that is known to be desirable (e.g. essence or filtered outcome), at a given tier mix. */
export function expectedDesiredModScore(item: ParsedItem, tierMult = 0.8): number {
  const slot = slotOf(item)
  const stats = DESIRED_STATS[slot]
  if (!stats.length) return expectedRandomModScore(item)
  const avg = stats.reduce((s, st) => s + topModScore(st, slot), 0) / stats.length
  return avg * tierMult
}

export function baseMultiplier(item: ParsedItem): number {
  let m = 1
  const slot = slotOf(item)
  if (item.itemLevel >= 82) m *= 1.3
  else if (item.itemLevel >= 79) m *= 1.1
  else if (item.itemLevel >= 75) m *= 0.8
  else if (item.itemLevel >= 65) m *= 0.5
  else m *= 0.25
  const pool = poolForItem(item)
  if (pool && slot !== 'jewellery') m *= pool.base.dropLevel >= 70 ? 1.2 : pool.base.dropLevel >= 65 ? 1 : pool.base.dropLevel >= 50 ? 0.7 : 0.5
  else if (/Expert/i.test(item.baseType)) m *= 1.2
  else if (/Advanced/i.test(item.baseType)) m *= 0.8
  else if (slot !== 'jewellery') m *= 0.6
  if (slot === 'weapon' && item.quality >= 20) m *= 1.1
  if (slot === 'armour' && item.sockets >= 2) m *= 1.05
  if (slot === 'other') m *= 0.4
  return m
}

/**
 * True for bases on which a multi-divine item is realistically possible: ilvl 79+ (top tiers unlocked)
 * and an endgame base (drop level 65+ in the game data; "Expert" naming as fallback for unknown bases).
 */
export function isHighEndBase(item: ParsedItem): boolean {
  const slot = slotOf(item)
  if (slot === 'other') return false
  if (item.itemLevel < 79) return false
  if (slot === 'jewellery') return true
  const pool = poolForItem(item)
  if (pool) return pool.base.dropLevel >= 65
  return /Expert/i.test(item.baseType)
}

/** Market ceiling (in Divine) of a perfect rare for the slot – weapons sell far higher than armour. */
export function anchorDivines(slot: Slot): number {
  if (slot === 'weapon') return 40
  if (slot === 'jewellery') return 25
  if (slot === 'armour') return 15
  return 3
}

/**
 * Converts a mod-score into Exalted. Anchored to the Divine price: a perfect item (score = ideal)
 * is worth `anchorDivines` on a top base, an "okay" 4-mod rare only a handful of Exalted. The curve
 * is deliberately steep – that is how the PoE2 market prices rares.
 */
export function scoreToExalted(score: number, item: ParsedItem, prices?: PriceSnapshot): number {
  if (score <= 0) return 0
  const div = prices?.divineInExalted && prices.divineInExalted > 0 ? prices.divineInExalted : 150
  const slot = slotOf(item)
  const q = Math.min(1, score / idealScore(slot))
  const value = 3 + 60 * Math.pow(q, 3) + anchorDivines(slot) * div * Math.pow(q, 10)
  return value * baseMultiplier(item)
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
  if (slot !== 'weapon' && stats.has('life') && mods.filter((m) => m.stat === 'resistance').length >= 2) score *= 1.15
  if (slot === 'weapon' && stats.has('physDmgPct') && stats.has('physDmgFlat') && stats.has('attackSpeed')) score *= 1.2
  return score
}

export function currentValue(item: ParsedItem, prices?: PriceSnapshot): number {
  if (item.rarity === 'Unique') return 0 // unknown without unique price feed
  return scoreToExalted(currentScore(item), item, prices)
}

/** Value if every open affix and every weak mod were replaced by a T1 desirable mod. */
export function potentialValue(item: ParsedItem, prices?: PriceSnapshot): number {
  if (item.rarity === 'Unique' || item.corrupted || item.mirrored) return currentValue(item, prices)
  return scoreToExalted(idealScore(slotOf(item)), item, prices)
}

export function price(prices: PriceSnapshot, id: string): number {
  return prices.prices[id]?.exalted ?? 0
}

/** Mods that are already "keeper" quality for a multi-divine item (desirable and T1/T2). */
export function strongMods(item: ParsedItem): ParsedMod[] {
  const slot = slotOf(item)
  return explicitMods(item).filter((m) => DESIRED_STATS[slot].includes(m.stat) && (m.tier ?? 9) <= 2)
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

export interface EssenceChoice {
  id: string
  perfectId?: string
  stat: string
  label: string
}

export function preferredEssence(item: ParsedItem): EssenceChoice {
  const slot = slotOf(item)
  const stats = new Set(explicitMods(item).map((m) => m.stat))
  if (slot === 'weapon') {
    if (/Wands|Sceptres|Staves|Foci/i.test(item.itemClass))
      return { id: 'greater-essence-of-sorcery', perfectId: 'perfect-essence-of-sorcery', stat: 'spellDmg', label: 'Zauberschaden' }
    if (!stats.has('physDmgPct'))
      return { id: 'greater-essence-of-battle', perfectId: 'perfect-essence-of-battle', stat: 'physDmgPct', label: '% Physischer Schaden' }
    return { id: 'greater-essence-of-haste', perfectId: 'perfect-essence-of-haste', stat: 'attackSpeed', label: 'Angriffstempo' }
  }
  if (!stats.has('life')) return { id: 'greater-essence-of-the-body', perfectId: 'perfect-essence-of-the-body', stat: 'life', label: 'Leben' }
  return { id: 'greater-essence-of-flames', stat: 'resistance', label: 'Feuerresistenz' }
}
