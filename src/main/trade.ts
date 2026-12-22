import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { ParsedItem, PriceSnapshot, Settings } from '@shared/types'
import {
  TRADE_BASE,
  buildQuery,
  buildStatIndex,
  fetchBaseMarket,
  fetchMarket,
  marketRelevant,
  searchUrl,
  whiteBaseSearchUrl,
  type BaseMarketQuotes,
  type MarketData,
  type StatIndex,
  type TradeFetcher
} from '@shared/prices/tradeApi'

const USER_AGENT = 'poe2-craft-overlay/0.1 (github.com/MaximilianHannig/poe2-craft-overlay)'
const STATS_TTL_MS = 24 * 60 * 60 * 1000
const QUOTE_TTL_MS = 10 * 60 * 1000
// anonymous limits observed: 5 searches / 10 s, 12 fetches / 4 s – one lookup is 2 searches + 2 fetches
const MIN_GAP_MS = 2000

const statsFile = (): string => join(app.getPath('userData'), 'trade-stats.json')

// ---------------------------------------------------------------- rate limited fetcher

let chain: Promise<unknown> = Promise.resolve()
let lastRequestAt = 0
let blockedUntil = 0

function headers(cfg: Settings): Record<string, string> {
  const h: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: 'application/json', 'Content-Type': 'application/json' }
  if (cfg.poesessid) h.Cookie = `POESESSID=${cfg.poesessid.trim()}`
  return h
}

/** Serialises trade requests, keeps a minimum gap and honours Retry-After on 429. */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    const now = Date.now()
    const wait = Math.max(blockedUntil - now, lastRequestAt + MIN_GAP_MS - now, 0)
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastRequestAt = Date.now()
    return fn()
  }
  const next = chain.then(run, run)
  chain = next.catch(() => undefined)
  return next
}

async function request(cfg: Settings, url: string, init: RequestInit): Promise<unknown> {
  return throttled(async () => {
    const res = await fetch(url, { ...init, headers: headers(cfg) })
    if (res.status === 429) {
      const retry = parseInt(res.headers.get('Retry-After') ?? '10', 10)
      blockedUntil = Date.now() + (Number.isFinite(retry) ? retry : 10) * 1000
      throw new Error(`Trade-API Rate-Limit – ${retry}s Pause`)
    }
    if (res.status === 403) throw new Error('Trade-API verweigert (403) – ggf. POESESSID in den Einstellungen eintragen')
    if (!res.ok) {
      const detail = await apiErrorMessage(res)
      throw new Error(`Trade-API HTTP ${res.status}${detail ? `: ${detail}` : ''}`)
    }
    return res.json()
  })
}

async function apiErrorMessage(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { error?: { message?: string } }
    return body?.error?.message
  } catch {
    return undefined
  }
}

export function fetcherFor(cfg: Settings): TradeFetcher {
  return {
    getJson: (url) => request(cfg, url, { method: 'GET' }),
    postJson: (url, body) => request(cfg, url, { method: 'POST', body: JSON.stringify(body) })
  }
}

// ---------------------------------------------------------------- stat index cache

let statIndex: StatIndex | null = null

export async function getStatIndex(cfg: Settings): Promise<StatIndex> {
  if (statIndex && Date.now() - statIndex.fetchedAt < STATS_TTL_MS) return statIndex
  try {
    if (existsSync(statsFile())) {
      const stored = JSON.parse(readFileSync(statsFile(), 'utf8')) as StatIndex
      if (stored?.byText && Date.now() - stored.fetchedAt < STATS_TTL_MS) return (statIndex = stored)
    }
  } catch {
    // corrupt cache → refetch
  }
  const data = await fetcherFor(cfg).getJson(`${TRADE_BASE}/data/stats`)
  const built = buildStatIndex(data)
  if (!Object.keys(built.byText).length) throw new Error('Trade-Stat-Liste leer')
  statIndex = built
  try {
    mkdirSync(dirname(statsFile()), { recursive: true })
    writeFileSync(statsFile(), JSON.stringify(built))
  } catch (err) {
    console.error('[trade] could not cache stats', err)
  }
  return built
}

// ---------------------------------------------------------------- quotes

const quoteCache = new Map<string, MarketData>()

function cacheKey(item: ParsedItem, league: string): string {
  const mods = item.mods
    .filter((m) => m.kind === 'prefix' || m.kind === 'suffix' || m.kind === 'unknown')
    .map((m) => m.text.split('\n')[0])
    .sort()
    .join('|')
  return `${league}::${item.rarity}::${item.baseType}::${item.itemLevel}::${mods}`
}

/** Looks up market prices for the item; never throws – errors are reported inside the result. */
export async function getMarket(item: ParsedItem, prices: PriceSnapshot, cfg: Settings): Promise<MarketData | undefined> {
  if (!cfg.useTrade || !marketRelevant(item)) return undefined
  const key = cacheKey(item, prices.league)
  const cached = quoteCache.get(key)
  if (cached && Date.now() - cached.fetchedAt < QUOTE_TTL_MS) return cached
  try {
    const index = await getStatIndex(cfg)
    const data = await fetchMarket(item, prices, index, fetcherFor(cfg))
    quoteCache.set(key, data)
    return data
  } catch (err) {
    console.error('[trade] market lookup failed', err)
    return { league: prices.league, fetchedAt: Date.now(), error: String((err as Error)?.message ?? err) }
  }
}

const baseQuoteCache = new Map<string, { fetchedAt: number; quotes: BaseMarketQuotes }>()

/** Base finder quotes (white base price + finished item price); throws on API errors so the caller can mark the row. */
export async function getBaseMarket(item: ParsedItem, prices: PriceSnapshot, cfg: Settings): Promise<BaseMarketQuotes> {
  const key = `${prices.league}::${item.baseType}::${item.itemLevel}`
  const cached = baseQuoteCache.get(key)
  if (cached && Date.now() - cached.fetchedAt < QUOTE_TTL_MS) return cached.quotes
  const index = await getStatIndex(cfg)
  const quotes = await fetchBaseMarket(item, prices, index, fetcherFor(cfg))
  baseQuoteCache.set(key, { fetchedAt: Date.now(), quotes })
  if (quotes.base?.url) buyLinkCache.set(key, { fetchedAt: Date.now(), url: quotes.base.url })
  return quotes
}

const BUY_LINK_TTL_MS = 30 * 60 * 1000
const buyLinkCache = new Map<string, { fetchedAt: number; url: string }>()

/**
 * Buy link for a white base. The trade2 site does not reliably hydrate all filters from a `?q=` URL, so the
 * search is created via the API and the resulting search-id URL is opened. Falls back to the `?q=` link on error.
 */
export async function getWhiteBaseBuyUrl(baseType: string, ilvl: number, league: string, cfg: Settings): Promise<string> {
  const key = `${league}::${baseType}::${ilvl}`
  const cached = buyLinkCache.get(key)
  if (cached && Date.now() - cached.fetchedAt < BUY_LINK_TTL_MS) return cached.url
  try {
    const query = buildQuery({ baseType, ilvlMin: ilvl, stats: [], rarity: 'normal' })
    const search = (await fetcherFor(cfg).postJson(`${TRADE_BASE}/search/poe2/${encodeURIComponent(league)}`, query)) as { id?: string }
    if (!search?.id) throw new Error('Trade-Suche ohne Ergebnis-ID')
    const url = searchUrl(league, search.id)
    buyLinkCache.set(key, { fetchedAt: Date.now(), url })
    return url
  } catch (err) {
    console.error('[trade] buy link search failed', err)
    return whiteBaseSearchUrl(league, baseType, ilvl)
  }
}
