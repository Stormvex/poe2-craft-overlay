import type { CurrencyPrice, PriceSnapshot } from '../types'

export const POE2SCOUT_BASE = 'https://api.poe2scout.com/poe2'
/** Old proxy path – kept as fallback should the dedicated API host be unavailable. */
export const POE2SCOUT_LEGACY_BASE = 'https://poe2scout.com/api'

export interface ScoutEndpoints {
  base: string
  leagues: () => string
  currencies: (league: string, category: string, page: number) => string
}

export const ENDPOINTS: ScoutEndpoints[] = [
  {
    base: POE2SCOUT_BASE,
    leagues: () => `${POE2SCOUT_BASE}/Leagues`,
    currencies: (league, category, page) =>
      `${POE2SCOUT_BASE}/Leagues/${encodeURIComponent(league)}/Currencies/ByCategory?category=${category}&page=${page}&perPage=100`
  },
  {
    base: POE2SCOUT_LEGACY_BASE,
    leagues: () => `${POE2SCOUT_LEGACY_BASE}/leagues`,
    currencies: (league, category, page) => `${POE2SCOUT_LEGACY_BASE}/items/currency/${category}?league=${encodeURIComponent(league)}&page=${page}&perPage=100`
  }
]

/** The API is ASP.NET – depending on deployment the JSON keys are camelCase or PascalCase. Normalise to camelCase. */
export function camel<T>(value: unknown): T {
  if (Array.isArray(value)) return value.map(camel) as unknown as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k.charAt(0).toLowerCase() + k.slice(1)] = camel(v)
    return out as T
  }
  return value as T
}
const CACHE_TTL_MS = 15 * 60 * 1000

/** Canonical currency ids used by the planner, mapped to display names and poe2scout apiIds. */
export const CURRENCIES: Record<string, { name: string; apiIds: string[]; category: string }> = {
  'exalted-orb': { name: 'Exalted Orb', apiIds: ['exalted'], category: 'currency' },
  'divine-orb': { name: 'Divine Orb', apiIds: ['divine'], category: 'currency' },
  'chaos-orb': { name: 'Chaos Orb', apiIds: ['chaos'], category: 'currency' },
  'orb-of-transmutation': { name: 'Orb of Transmutation', apiIds: ['transmute'], category: 'currency' },
  'orb-of-augmentation': { name: 'Orb of Augmentation', apiIds: ['aug'], category: 'currency' },
  'regal-orb': { name: 'Regal Orb', apiIds: ['regal'], category: 'currency' },
  'orb-of-alchemy': { name: 'Orb of Alchemy', apiIds: ['alch'], category: 'currency' },
  'orb-of-annulment': { name: 'Orb of Annulment', apiIds: ['annul'], category: 'currency' },
  'vaal-orb': { name: 'Vaal Orb', apiIds: ['vaal'], category: 'currency' },
  'orb-of-chance': { name: 'Orb of Chance', apiIds: ['chance'], category: 'currency' },
  'fracturing-orb': { name: 'Fracturing Orb', apiIds: ['fracturing-orb'], category: 'currency' },
  'artificers-orb': { name: "Artificer's Orb", apiIds: ['artificers'], category: 'currency' },
  'greater-exalted-orb': { name: 'Greater Exalted Orb', apiIds: ['greater-exalted-orb'], category: 'currency' },
  'perfect-exalted-orb': { name: 'Perfect Exalted Orb', apiIds: ['perfect-exalted-orb'], category: 'currency' },
  'greater-chaos-orb': { name: 'Greater Chaos Orb', apiIds: ['greater-chaos-orb'], category: 'currency' },
  'omen-of-whittling': { name: 'Omen of Whittling', apiIds: ['omen-of-whittling'], category: 'ritual' },
  'omen-of-sinistral-exaltation': { name: 'Omen of Sinistral Exaltation', apiIds: ['omen-of-sinistral-exaltation'], category: 'ritual' },
  'omen-of-dextral-exaltation': { name: 'Omen of Dextral Exaltation', apiIds: ['omen-of-dextral-exaltation'], category: 'ritual' },
  'omen-of-greater-exaltation': { name: 'Omen of Greater Exaltation', apiIds: ['omen-of-greater-exaltation'], category: 'ritual' },
  'omen-of-sinistral-annulment': { name: 'Omen of Sinistral Annulment', apiIds: ['omen-of-sinistral-annulment'], category: 'ritual' },
  'omen-of-dextral-annulment': { name: 'Omen of Dextral Annulment', apiIds: ['omen-of-dextral-annulment'], category: 'ritual' },
  'omen-of-sinistral-erasure': { name: 'Omen of Sinistral Erasure', apiIds: ['omen-of-sinistral-erasure'], category: 'ritual' },
  'omen-of-dextral-erasure': { name: 'Omen of Dextral Erasure', apiIds: ['omen-of-dextral-erasure'], category: 'ritual' },
  'omen-of-corruption': { name: 'Omen of Corruption', apiIds: ['omen-of-corruption'], category: 'ritual' },
  'omen-of-sinistral-coronation': { name: 'Omen of Sinistral Coronation', apiIds: ['omen-of-sinistral-coronation'], category: 'ritual' },
  'omen-of-dextral-coronation': { name: 'Omen of Dextral Coronation', apiIds: ['omen-of-dextral-coronation'], category: 'ritual' },
  'essence-of-the-body': { name: 'Essence of the Body', apiIds: ['essence-of-the-body'], category: 'essences' },
  'greater-essence-of-the-body': { name: 'Greater Essence of the Body', apiIds: ['greater-essence-of-the-body'], category: 'essences' },
  'greater-essence-of-haste': { name: 'Greater Essence of Haste', apiIds: ['greater-essence-of-haste'], category: 'essences' },
  'greater-essence-of-flames': { name: 'Greater Essence of Flames', apiIds: ['greater-essence-of-flames'], category: 'essences' },
  'greater-essence-of-ice': { name: 'Greater Essence of Ice', apiIds: ['greater-essence-of-ice'], category: 'essences' },
  'greater-essence-of-electricity': { name: 'Greater Essence of Electricity', apiIds: ['greater-essence-of-electricity'], category: 'essences' },
  'greater-essence-of-battle': { name: 'Greater Essence of Battle', apiIds: ['greater-essence-of-battle'], category: 'essences' },
  'greater-essence-of-sorcery': { name: 'Greater Essence of Sorcery', apiIds: ['greater-essence-of-sorcery'], category: 'essences' },
  'perfect-essence-of-the-body': { name: 'Perfect Essence of the Body', apiIds: ['perfect-essence-of-the-body'], category: 'essences' },
  'perfect-essence-of-haste': { name: 'Perfect Essence of Haste', apiIds: ['perfect-essence-of-haste'], category: 'essences' },
  'perfect-essence-of-battle': { name: 'Perfect Essence of Battle', apiIds: ['perfect-essence-of-battle'], category: 'essences' },
  'perfect-essence-of-sorcery': { name: 'Perfect Essence of Sorcery', apiIds: ['perfect-essence-of-sorcery'], category: 'essences' }
}

/**
 * Offline fallback (rough mid-league values in Exalted Orbs). Used when poe2scout is unreachable so the
 * tool still gives a plan; the UI marks the source as "fallback".
 */
export const FALLBACK_PRICES: Record<string, number> = {
  'exalted-orb': 1,
  'divine-orb': 150,
  'chaos-orb': 6,
  'orb-of-transmutation': 0.03,
  'orb-of-augmentation': 0.05,
  'regal-orb': 0.5,
  'orb-of-alchemy': 0.3,
  'orb-of-annulment': 20,
  'vaal-orb': 0.5,
  'orb-of-chance': 0.5,
  'fracturing-orb': 40,
  'artificers-orb': 0.15,
  'greater-exalted-orb': 8,
  'perfect-exalted-orb': 120,
  'greater-chaos-orb': 20,
  'omen-of-whittling': 60,
  'omen-of-sinistral-exaltation': 40,
  'omen-of-dextral-exaltation': 40,
  'omen-of-greater-exaltation': 30,
  'omen-of-sinistral-annulment': 90,
  'omen-of-dextral-annulment': 90,
  'omen-of-sinistral-erasure': 30,
  'omen-of-dextral-erasure': 30,
  'omen-of-corruption': 25,
  'omen-of-sinistral-coronation': 15,
  'omen-of-dextral-coronation': 15,
  'essence-of-the-body': 0.5,
  'greater-essence-of-the-body': 5,
  'greater-essence-of-haste': 6,
  'greater-essence-of-flames': 2,
  'greater-essence-of-ice': 2,
  'greater-essence-of-electricity': 2,
  'greater-essence-of-battle': 4,
  'greater-essence-of-sorcery': 4,
  'perfect-essence-of-the-body': 45,
  'perfect-essence-of-haste': 60,
  'perfect-essence-of-battle': 40,
  'perfect-essence-of-sorcery': 40
}

export function fallbackSnapshot(league = 'Standard'): PriceSnapshot {
  const prices: Record<string, CurrencyPrice> = {}
  for (const [id, exalted] of Object.entries(FALLBACK_PRICES)) {
    prices[id] = { id, name: CURRENCIES[id]?.name ?? id, exalted }
  }
  return { league, fetchedAt: Date.now(), source: 'fallback', divineInExalted: FALLBACK_PRICES['divine-orb'], prices }
}

export interface Poe2ScoutLeague {
  value: string
  shortName?: string
  isCurrent?: boolean
  divinePrice?: number
}

interface ScoutItem {
  apiId?: string
  text?: string
  currentPrice?: number | null
  priceLogs?: ({ price: number; time?: string; quantity?: number } | null)[]
}

interface ScoutPage {
  currentPage?: number
  pages?: number
  items?: ScoutItem[]
}

export type Fetcher = (url: string) => Promise<unknown>

export const SCOUT_HEADERS = {
  'User-Agent': 'poe2-craft-overlay/0.1 (github.com/MaximilianHannig/poe2-craft-overlay)',
  Accept: 'application/json'
}

export async function parseJsonResponse(res: { ok: boolean; status: number; text: () => Promise<string> }, url: string): Promise<unknown> {
  const body = await res.text()
  const short = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${short}${res.status === 403 ? ' (Bot-Schutz?)' : ''}`)
  try {
    return JSON.parse(body)
  } catch {
    throw new Error(`Keine JSON-Antwort von ${short} (${body.slice(0, 40).replace(/\s+/g, ' ')}…)`)
  }
}

let fetcherImpl: Fetcher = async (url) => parseJsonResponse(await fetch(url, { headers: SCOUT_HEADERS }), url)

/** Lets the Electron main process swap in Chromium's network stack (net.fetch), which passes CDN checks that block plain Node fetches. */
export function setPriceFetcher(f: Fetcher): void {
  fetcherImpl = f
}
const defaultFetcher: Fetcher = (url) => fetcherImpl(url)

function parseLeagues(data: unknown): Poe2ScoutLeague[] {
  const list = Array.isArray(data) ? data : ((data as { items?: unknown[] } | null)?.items ?? [])
  return camel<unknown[]>(list)
    .map((l) => (typeof l === 'string' ? { value: l } : (l as Poe2ScoutLeague)))
    .filter((l) => typeof l?.value === 'string')
}

/** Tries the API hosts in order and returns the first one that answers with leagues. */
export async function fetchLeagues(fetcher: Fetcher = defaultFetcher): Promise<{ leagues: Poe2ScoutLeague[]; endpoints: ScoutEndpoints }> {
  let lastError: unknown
  for (const endpoints of ENDPOINTS) {
    try {
      const leagues = parseLeagues(await fetcher(endpoints.leagues()))
      if (leagues.length) return { leagues, endpoints }
      lastError = new Error(`Leere Liga-Liste von ${endpoints.base}`)
    } catch (err) {
      lastError = err
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/**
 * Picks the current challenge league: the first non-Standard, non-Hardcore league reported by poe2scout
 * (the API lists the active season first). Falls back to the first entry.
 */
export function pickCurrentLeague(leagues: Poe2ScoutLeague[]): string {
  const soft = (l: Poe2ScoutLeague): boolean => !/^(Standard|Hardcore)$/i.test(l.value) && !/hardcore|ssf|ruthless/i.test(l.value)
  const season = leagues.find((l) => l.isCurrent && soft(l)) ?? leagues.find(soft)
  return season?.value ?? leagues[0]?.value ?? 'Standard'
}

export function priceFromItem(item: ScoutItem): number | undefined {
  if (typeof item.currentPrice === 'number' && item.currentPrice > 0) return item.currentPrice
  const log = item.priceLogs?.find((p) => p && typeof p.price === 'number' && p.price > 0)
  return log?.price
}

export function mergeScoutItems(items: ScoutItem[], into: Record<string, CurrencyPrice>): void {
  for (const [id, def] of Object.entries(CURRENCIES)) {
    const hit = items.find(
      (it) =>
        (it.apiId && def.apiIds.includes(it.apiId)) || (it.text && it.text.toLowerCase() === def.name.toLowerCase())
    )
    if (!hit) continue
    const price = priceFromItem(hit)
    if (price !== undefined) into[id] = { id, name: def.name, exalted: price }
  }
}

export async function fetchPrices(leagueSetting: string | 'auto', fetcher: Fetcher = defaultFetcher): Promise<PriceSnapshot> {
  const { leagues, endpoints } = await fetchLeagues(fetcher)
  const league = leagueSetting === 'auto' ? pickCurrentLeague(leagues) : leagueSetting
  const prices: Record<string, CurrencyPrice> = {}

  const categories = Array.from(new Set(Object.values(CURRENCIES).map((c) => c.category)))
  const failures: string[] = []
  for (const category of categories) {
    let page = 1
    let pages = 1
    try {
      do {
        const data = camel<ScoutPage | ScoutItem[]>(await fetcher(endpoints.currencies(league, category, page)))
        const items = Array.isArray(data) ? data : (data.items ?? [])
        mergeScoutItems(items, prices)
        pages = Array.isArray(data) ? 1 : (data.pages ?? 1)
        page += 1
      } while (page <= pages && page <= 5)
    } catch (err) {
      // One broken category (renamed slug, temporary 5xx) must not throw away the others.
      failures.push(`${category}: ${(err as Error).message}`)
    }
  }
  // Without Exalted/Divine nothing is calibrated – that counts as a failed fetch.
  if (!prices['divine-orb'] && !leagues.find((l) => l.value === league)?.divinePrice) {
    throw new Error(failures[0] ?? `Keine Currency-Preise für Liga „${league}“ (Liga-Name geändert?)`)
  }

  for (const [id, exalted] of Object.entries(FALLBACK_PRICES)) {
    if (!prices[id]) prices[id] = { id, name: CURRENCIES[id].name, exalted }
  }
  prices['exalted-orb'] = { id: 'exalted-orb', name: 'Exalted Orb', exalted: 1 }

  const divineFromLeague = leagues.find((l) => l.value === league)?.divinePrice
  const divineInExalted = divineFromLeague && divineFromLeague > 0 ? divineFromLeague : prices['divine-orb'].exalted
  prices['divine-orb'] = { id: 'divine-orb', name: 'Divine Orb', exalted: divineInExalted }

  return { league, fetchedAt: Date.now(), source: 'poe2scout', divineInExalted, prices, error: failures.length ? failures.join('; ') : undefined }
}

let cache: PriceSnapshot | null = null

export async function getPrices(leagueSetting: string | 'auto', force = false): Promise<PriceSnapshot> {
  const leagueMatches = cache && (leagueSetting === 'auto' || cache.league === leagueSetting)
  if (!force && cache && leagueMatches && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache
  try {
    cache = await fetchPrices(leagueSetting)
  } catch (err) {
    const message = (err as Error)?.message ?? String(err)
    console.error('[prices] poe2scout failed:', message)
    if (!cache || cache.source === 'fallback') cache = { ...fallbackSnapshot(leagueSetting === 'auto' ? 'Standard' : leagueSetting), error: message }
  }
  return cache
}
