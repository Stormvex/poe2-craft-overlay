export type Rarity = 'Normal' | 'Magic' | 'Rare' | 'Unique' | 'Currency' | 'Gem' | 'Unknown'

export type AffixKind = 'prefix' | 'suffix' | 'implicit' | 'rune' | 'enchant' | 'desecrated' | 'unknown'

export interface ParsedMod {
  /** Full display text, e.g. "+96 to maximum Life" */
  text: string
  kind: AffixKind
  /** Mod group name from advanced description, e.g. "Girded" */
  name?: string
  tier?: number
  tags: string[]
  /** Stat group used by the planner (life, resistance, …) */
  stat: string
  fractured: boolean
}

export interface ParsedItem {
  raw: string
  itemClass: string
  rarity: Rarity
  name: string
  baseType: string
  itemLevel: number
  quality: number
  sockets: number
  corrupted: boolean
  mirrored: boolean
  unidentified: boolean
  /** True when the text came from the advanced description (Ctrl+Alt+C) */
  advanced: boolean
  mods: ParsedMod[]
  prefixes: ParsedMod[]
  suffixes: ParsedMod[]
}

export interface CurrencyPrice {
  /** Canonical id, e.g. "exalted-orb" */
  id: string
  name: string
  /** Value in Exalted Orbs */
  exalted: number
}

export interface PriceSnapshot {
  league: string
  fetchedAt: number
  source: 'poe2scout' | 'fallback'
  divineInExalted: number
  prices: Record<string, CurrencyPrice>
}

export interface CraftStep {
  index: number
  title: string
  description: string
  /** Currency ids with expected quantity (fractional allowed for expected attempts) */
  cost: { currency: string; amount: number }[]
  /** Explanation of the odds / stop condition */
  note?: string
  /** Expected total cost of this step in Exalted Orbs */
  expectedExalted: number
}

export interface CraftPlan {
  id: string
  title: string
  summary: string
  /** Target archetype description, e.g. "Life + 2 Resistenzen + Armour" */
  goal: string
  steps: CraftStep[]
  totalCostExalted: number
  /** Heuristic estimated resale value in Exalted Orbs */
  estimatedValueExalted: number
  profitExalted: number
  /** 0..1 confidence in the value estimation */
  confidence: number
  warnings: string[]
}

export interface Analysis {
  item: ParsedItem
  plans: CraftPlan[]
  prices: PriceSnapshot
  /** Current heuristic value of the item as-is */
  currentValueExalted: number
}

export interface Settings {
  hotkey: string
  league: string | 'auto'
  overlayOpacity: number
  /** Minimum profit (in Exalted) a plan needs to be recommended */
  minProfitExalted: number
}

export const DEFAULT_SETTINGS: Settings = {
  hotkey: 'CommandOrControl+E',
  league: 'auto',
  overlayOpacity: 0.96,
  minProfitExalted: 1
}
