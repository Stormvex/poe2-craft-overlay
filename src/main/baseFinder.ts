import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { Analysis, PriceSnapshot, Settings } from '@shared/types'
import { applyMarket, marketShortlist, rankBases, sortCandidates, syntheticBase, type BaseCandidate, type BaseFinderResult } from '@shared/planner/baseFinder'
import { analyze } from '@shared/planner/planner'
import { findBase } from '@shared/planner/modpool'
import { whiteBaseSearchUrl } from '@shared/prices/tradeApi'
import { getBaseMarket, getMarket } from './trade'

/**
 * Base finder orchestration: instant heuristic ranking, then the shortlist is calibrated against the trade
 * site one base at a time (the anonymous API allows ~5 searches / 10 s). Every step is pushed to the
 * renderer; the finished result is cached on disk for an hour.
 */

const CACHE_TTL_MS = 60 * 60 * 1000
const MARKET_PER_SLOT = 5

const file = (): string => join(app.getPath('userData'), 'base-finder.json')

let current: BaseFinderResult | null = null
let runSeq = 0

function cacheKeyOf(r: Pick<BaseFinderResult, 'league' | 'ilvl' | 'targetProfitDivine'>): string {
  return `${r.league}::${r.ilvl}::${r.targetProfitDivine}`
}

function loadCache(): BaseFinderResult | null {
  try {
    if (!existsSync(file())) return null
    const stored = JSON.parse(readFileSync(file(), 'utf8')) as BaseFinderResult
    if (!stored?.candidates || !Array.isArray(stored.candidates)) return null
    // results written before the buy link existed
    const candidates = stored.candidates.map((c) => (c.baseUrl ? c : { ...c, baseUrl: whiteBaseSearchUrl(stored.league, c.baseType, c.ilvl) }))
    return { ...stored, candidates, running: false }
  } catch {
    return null
  }
}

function saveCache(result: BaseFinderResult): void {
  try {
    mkdirSync(dirname(file()), { recursive: true })
    writeFileSync(file(), JSON.stringify(result))
  } catch (err) {
    console.error('[basefinder] could not persist result', err)
  }
}

export function getBaseFinder(): BaseFinderResult | null {
  if (!current) current = loadCache()
  return current
}

export function isFresh(result: BaseFinderResult | null, prices: PriceSnapshot, ilvl: number, cfg: Settings): result is BaseFinderResult {
  return (
    !!result &&
    !result.running &&
    cacheKeyOf(result) === cacheKeyOf({ league: prices.league, ilvl, targetProfitDivine: cfg.targetProfitDivine }) &&
    Date.now() - result.fetchedAt < CACHE_TTL_MS
  )
}

export interface RunOptions {
  ilvl: number
  force?: boolean
}

/**
 * Starts (or returns the cached) base finder run. `publish` receives every intermediate state. A new run
 * cancels the market calibration of the previous one.
 */
export async function runBaseFinder(opts: RunOptions, prices: PriceSnapshot, cfg: Settings, publish: (r: BaseFinderResult) => void): Promise<BaseFinderResult> {
  const cached = getBaseFinder()
  if (!opts.force && isFresh(cached, prices, opts.ilvl, cfg)) {
    publish(cached)
    return cached
  }

  const seq = ++runSeq
  const candidates = rankBases(prices, cfg.targetProfitDivine, opts.ilvl)
  const shortlist = cfg.useTrade ? marketShortlist(candidates, MARKET_PER_SLOT) : []
  let result: BaseFinderResult = {
    league: prices.league,
    ilvl: opts.ilvl,
    targetProfitDivine: cfg.targetProfitDivine,
    fetchedAt: Date.now(),
    candidates,
    progress: { done: 0, total: shortlist.length },
    running: shortlist.length > 0
  }
  current = result
  publish(result)
  if (!shortlist.length) {
    saveCache(result)
    return result
  }

  void (async () => {
    const byKey = new Map(result.candidates.map((c) => [c.baseType, c] as const))
    for (const cand of shortlist) {
      let next: BaseCandidate
      try {
        const quotes = await getBaseMarket(syntheticBase(cand.itemClass, cand.baseType, cand.ilvl), prices, cfg)
        next = applyMarket(cand, prices, cfg.targetProfitDivine, quotes)
      } catch (err) {
        next = { ...cand, error: String((err as Error)?.message ?? err) }
      }
      if (seq !== runSeq) return // superseded by a newer run
      byKey.set(cand.baseType, next)
      const done = result.progress.done + 1
      result = {
        ...result,
        candidates: sortCandidates(Array.from(byKey.values())),
        progress: { done, total: shortlist.length },
        running: done < shortlist.length,
        fetchedAt: Date.now()
      }
      current = result
      publish(result)
    }
    saveCache(result)
  })()

  return result
}

/** Full analysis of a white base at the given item level – opens the normal plan view from the finder. */
export async function analyzeBase(baseType: string, ilvl: number, prices: PriceSnapshot, cfg: Settings): Promise<Analysis | null> {
  const known = findBase({ itemClass: '', baseType, name: baseType, rarity: 'Normal' })
  if (!known) return null
  const item = syntheticBase(known.itemClass, baseType, ilvl)
  const market = await getMarket(item, prices, cfg)
  return analyze(item, prices, cfg.targetProfitDivine, market)
}
