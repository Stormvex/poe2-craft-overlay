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
  /** True when every explicit mod was identified in the game data (side + tier known even without Ctrl+Alt+C) */
  resolved?: boolean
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
  /** Why live prices could not be loaded (source = fallback) */
  error?: string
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
  /** Expected (probability-weighted) resale value in Exalted Orbs */
  estimatedValueExalted: number
  /** Expected profit: estimatedValue − cost − current value */
  profitExalted: number
  /** Resale value in Exalted if the craft hits its target */
  successValueExalted: number
  /** Probability (0..1) that the craft hits its target */
  successChance: number
  /** Profit if the craft hits its target */
  profitOnSuccessExalted: number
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
  /** Heuristic value if every affix were a top-tier desirable mod (ceiling for this base) */
  potentialValueExalted: number
  /** Profit target (in Exalted) the plans were filtered against */
  targetProfitExalted: number
  /** Why no high-value route exists (when plans only contain "sell") */
  verdict?: string
  /** Best routes that were considered but stay below the profit target – shown for transparency */
  rejected?: CraftPlan[]
  /** Active crafting session this item belongs to, if any */
  session?: import('./session/craftSession').CraftSession
  /** Set when a session is active but the scanned item is a different one */
  sessionMismatch?: { planTitle: string; baseType: string }
  /** Real listings from the trade site this analysis was calibrated against (if available) */
  market?: import('./prices/tradeApi').MarketData
  /** True while the market lookup is still running – a second analysis follows */
  marketPending?: boolean
  /** Exact mod pool of the base (game data): what can still roll on each side */
  pool?: import('./planner/modpool').PoolSummary
}

export interface Settings {
  hotkey: string
  league: string | 'auto'
  overlayOpacity: number
  /** Minimum profit on success (in Divine Orbs) a route needs to be shown at all */
  targetProfitDivine: number
  /** Calibrate values against real listings on pathofexile.com/trade2 */
  useTrade: boolean
  /** Optional POESESSID cookie – raises the trade API rate limit, never leaves the machine */
  poesessid?: string
  /** Item level the base finder assumes for the white bases it evaluates */
  baseFinderIlvl?: 79 | 81 | 82
  /** @deprecated kept for old settings files */
  minProfitExalted?: number
}

export const DEFAULT_SETTINGS: Settings = {
  hotkey: 'CommandOrControl+E',
  league: 'auto',
  overlayOpacity: 0.96,
  targetProfitDivine: 1,
  useTrade: true,
  baseFinderIlvl: 82
}
