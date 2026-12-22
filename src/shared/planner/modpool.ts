import type { AffixKind, ParsedItem, ParsedMod } from '../types'
import { classifyStat } from '../parser/statCatalog'
import data from '../data/modpool.json'

/**
 * Real mod pools from the game data (RePoE export, see scripts/build-modpool.mjs).
 *
 * PoE2 rolls every eligible mod with the same weight (all spawn weights are 1); what differs per item
 * is the *set* of eligible mods: item level gates the tiers, and mod groups already on the item are
 * excluded. That makes hit chances exact: P(outcome) = eligible matching mods / all eligible mods.
 */

interface RawMod {
  n: string
  l: number
  t: string
  g: string[]
  w: number
  r: [number, number][]
}
interface RawGroup {
  bases: Record<string, number>
  prefix: Record<string, string[]>
  suffix: Record<string, string[]>
}
interface RawData {
  version: string
  mods: Record<string, RawMod>
  classes: Record<string, RawGroup[]>
}

const DATA = data as unknown as RawData
export const MODPOOL_VERSION = DATA.version

export type Side = 'prefix' | 'suffix'

export interface PoolMod {
  id: string
  side: Side
  family: string
  name: string
  text: string
  /** Normalised text with numbers replaced by # (first line + further lines) */
  key: string
  level: number
  weight: number
  /** Exclusive mod groups (mods sharing a group cannot coexist on an item) */
  groups: string[]
  /** 1 = best tier of this family on this base */
  tier: number
  tiers: number
  stat: string
  ranges: [number, number][]
}

export interface BaseInfo {
  itemClass: string
  baseType: string
  dropLevel: number
  group: RawGroup
}

export interface Pool {
  base: BaseInfo
  prefix: PoolMod[]
  suffix: PoolMod[]
}

// ---------------------------------------------------------------- helpers

export function normKey(text: string): string {
  return text
    .split('\n')
    .map((l) =>
      l
        .replace(/\(\d+(\.\d+)?-\d+(\.\d+)?\)/g, '#')
        .replace(/\d+(\.\d+)?/g, '#')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .join('\n')
}

/** Text with ranges collapsed to their upper bound, used for stat classification. */
function flatText(text: string): string {
  return text.replace(/\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g, '$2')
}

const CLASS_ALIASES: Record<string, string> = {
  Shields: 'Tower Shields',
  Focus: 'Foci',
  Quarterstaff: 'Quarterstaves',
  Staff: 'Staves'
}

function classGroups(itemClass: string): RawGroup[] | undefined {
  return DATA.classes[itemClass] ?? DATA.classes[CLASS_ALIASES[itemClass] ?? '']
}

const baseIndex = new Map<string, { itemClass: string; group: RawGroup; dropLevel: number }>()
for (const [itemClass, groups] of Object.entries(DATA.classes)) {
  for (const group of groups) for (const [base, dropLevel] of Object.entries(group.bases)) baseIndex.set(base, { itemClass, group, dropLevel })
}

/**
 * Resolves the item's base. Rare/Normal text shows the pure base type → exact match only (an unknown name
 * such as a renamed base must not fall back to a similarly named low base). Magic names embed the base
 * ("Prime Vaal Greaves of the Walrus") → longest known base name contained in the name.
 */
export function findBase(item: Pick<ParsedItem, 'itemClass' | 'baseType' | 'name' | 'rarity'>): BaseInfo | undefined {
  const exact = baseIndex.get(item.baseType)
  if (exact) return { itemClass: exact.itemClass, baseType: item.baseType, dropLevel: exact.dropLevel, group: exact.group }
  if (item.rarity !== 'Magic') return undefined
  const groups = classGroups(item.itemClass)
  const candidates = groups ? groups.flatMap((g) => Object.keys(g.bases)) : Array.from(baseIndex.keys())
  const hay = ` ${item.name} `
  const hit = candidates.filter((b) => hay.includes(` ${b} `)).sort((a, b) => b.length - a.length)[0]
  if (!hit) return undefined
  const info = baseIndex.get(hit)!
  return { itemClass: info.itemClass, baseType: hit, dropLevel: info.dropLevel, group: info.group }
}

export interface KnownBase {
  itemClass: string
  baseType: string
  dropLevel: number
}

/** Every base in the game data with its class and drop level (used by the base finder). */
export function allBases(): KnownBase[] {
  return Array.from(baseIndex.entries()).map(([baseType, info]) => ({ itemClass: info.itemClass, baseType, dropLevel: info.dropLevel }))
}

const poolCache = new WeakMap<RawGroup, { prefix: PoolMod[]; suffix: PoolMod[] }>()

function buildSide(group: RawGroup, side: Side): PoolMod[] {
  const out: PoolMod[] = []
  for (const [family, ids] of Object.entries(group[side])) {
    const tiers = ids.length
    ids.forEach((id, i) => {
      const m = DATA.mods[id]
      if (!m) return
      out.push({
        id,
        side,
        family,
        name: m.n,
        text: m.t,
        key: normKey(m.t),
        level: m.l,
        weight: m.w,
        groups: m.g,
        tier: tiers - i,
        tiers,
        stat: classifyStat(flatText(m.t)),
        ranges: m.r
      })
    })
  }
  return out
}

/** Full (ungated) pool of the base group. */
export function groupPool(group: RawGroup): { prefix: PoolMod[]; suffix: PoolMod[] } {
  let p = poolCache.get(group)
  if (!p) {
    p = { prefix: buildSide(group, 'prefix'), suffix: buildSide(group, 'suffix') }
    poolCache.set(group, p)
  }
  return p
}

export function poolForItem(item: ParsedItem): Pool | undefined {
  const base = findBase(item)
  if (!base) return undefined
  const all = groupPool(base.group)
  return { base, prefix: all.prefix, suffix: all.suffix }
}

// ---------------------------------------------------------------- identifying item mods

function value(text: string): number {
  const m = text.split('\n')[0].match(/-?\d+(\.\d+)?/)
  return m ? parseFloat(m[0]) : NaN
}

/** Finds the data mod behind a parsed mod line: same text pattern, then mod name, then value range. */
export function identifyMod(mod: ParsedMod, pool: Pool): PoolMod | undefined {
  const key = normKey(mod.text)
  const sides: Side[] = mod.kind === 'prefix' ? ['prefix'] : mod.kind === 'suffix' ? ['suffix'] : ['prefix', 'suffix']
  const candidates = sides.flatMap((s) => pool[s]).filter((p) => p.key === key)
  if (!candidates.length) return undefined
  if (mod.name) {
    const byName = candidates.filter((c) => c.name === mod.name)
    if (byName.length === 1) return byName[0]
    if (byName.length > 1 && mod.tier) return byName.find((c) => c.tier === mod.tier) ?? byName[0]
  }
  const v = value(mod.text)
  if (!Number.isNaN(v)) {
    const inRange = candidates.filter((c) => c.ranges[0] && v >= c.ranges[0][0] && v <= c.ranges[0][1])
    if (inRange.length) return inRange[0]
  }
  if (mod.tier) return candidates.find((c) => c.tier === mod.tier) ?? candidates[0]
  return candidates[0]
}

export interface ResolvedMod extends ParsedMod {
  pool?: PoolMod
}

/**
 * Enriches the item's explicit mods with side, tier and exclusive groups from the data. Works for the
 * plain Ctrl+C text too, which is why the planner can treat a fully resolved item like an advanced one.
 */
export function resolveItem(item: ParsedItem): { item: ParsedItem; pool?: Pool; resolved: boolean; mods: ResolvedMod[] } {
  const pool = poolForItem(item)
  if (!pool) return { item, resolved: false, mods: item.mods }
  let allKnown = true
  const mods: ResolvedMod[] = item.mods.map((m) => {
    if (!(m.kind === 'prefix' || m.kind === 'suffix' || m.kind === 'unknown')) return m
    const hit = identifyMod(m, pool)
    if (!hit) {
      allKnown = false
      return m
    }
    return { ...m, kind: (m.kind === 'unknown' ? hit.side : m.kind) as AffixKind, tier: m.tier ?? hit.tier, name: m.name ?? hit.name, pool: hit }
  })
  const next: ParsedItem = {
    ...item,
    mods,
    prefixes: mods.filter((m) => m.kind === 'prefix'),
    suffixes: mods.filter((m) => m.kind === 'suffix'),
    resolved: allKnown
  }
  return { item: next, pool, resolved: allKnown, mods }
}

// ---------------------------------------------------------------- odds

export interface Eligible {
  side: Side
  mods: PoolMod[]
  /** Total weight of the eligible mods */
  total: number
}

/** Mods that can roll on the given side right now: level-gated and not blocked by groups already present. */
export function eligible(item: ParsedItem, pool: Pool, side: Side): Eligible {
  const blocked = new Set<string>()
  for (const m of item.mods as ResolvedMod[]) {
    const hit = m.pool ?? identifyMod(m, pool)
    if (hit) for (const g of hit.groups) blocked.add(g)
  }
  const mods = pool[side].filter((p) => p.level <= item.itemLevel && p.weight > 0 && !p.groups.some((g) => blocked.has(g)))
  return { side, mods, total: mods.reduce((s, m) => s + m.weight, 0) }
}

/** Probability that a fresh mod on `side` satisfies `pred`. */
export function chance(el: Eligible, pred: (m: PoolMod) => boolean): number {
  if (el.total <= 0) return 0
  return el.mods.filter(pred).reduce((s, m) => s + m.weight, 0) / el.total
}

/** Probability for a fresh mod on an unknown side – weighted by the open affix counts. */
export function chanceAny(item: ParsedItem, pool: Pool, openPrefix: number, openSuffix: number, pred: (m: PoolMod) => boolean): number {
  const p = eligible(item, pool, 'prefix')
  const s = eligible(item, pool, 'suffix')
  const wp = openPrefix > 0 ? p.total : 0
  const ws = openSuffix > 0 ? s.total : 0
  if (wp + ws <= 0) return 0
  return (wp * chance(p, pred) + ws * chance(s, pred)) / (wp + ws)
}

export interface PoolSummary {
  version: string
  baseType: string
  dropLevel: number
  prefix: SideSummary
  suffix: SideSummary
}

export interface SideSummary {
  total: number
  /** Desirable mods with their individual hit chance, best first */
  good: { text: string; tier: number; chance: number; stat: string }[]
  goodChance: number
}

/** Compact overview for the UI: what can still roll on each side and how likely the good outcomes are. */
export function summarize(item: ParsedItem, pool: Pool, desired: string[], maxTier = 3): PoolSummary {
  const side = (s: Side): SideSummary => {
    const el = eligible(item, pool, s)
    const good = el.mods
      .filter((m) => desired.includes(m.stat) && m.tier <= maxTier)
      .map((m) => ({ text: m.text.replace(/\n/g, ' / '), tier: m.tier, chance: el.total ? m.weight / el.total : 0, stat: m.stat }))
      .sort((a, b) => a.tier - b.tier || b.chance - a.chance)
    return { total: el.mods.length, good, goodChance: good.reduce((acc, g) => acc + g.chance, 0) }
  }
  return { version: MODPOOL_VERSION, baseType: pool.base.baseType, dropLevel: pool.base.dropLevel, prefix: side('prefix'), suffix: side('suffix') }
}
