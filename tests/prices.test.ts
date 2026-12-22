import { describe, expect, it } from 'vitest'
import { fetchPrices, pickCurrentLeague } from '@shared/prices/poe2scout'

describe('poe2scout client', () => {
  it('picks the current season over Standard/Hardcore', () => {
    expect(pickCurrentLeague([{ value: 'Standard' }, { value: 'Hardcore' }, { value: 'Rise of the Abyssal' }, { value: 'HC Rise of the Abyssal' }])).toBe(
      'Rise of the Abyssal'
    )
    expect(pickCurrentLeague([{ value: 'Standard' }])).toBe('Standard')
    expect(pickCurrentLeague([{ value: 'Old Season', isCurrent: false }, { value: 'New Season', isCurrent: true }])).toBe('New Season')
    expect(pickCurrentLeague([])).toBe('Standard')
  })

  it('maps API items to canonical currency ids and keeps fallbacks for missing ones', async () => {
    const calls: string[] = []
    const fetcher = async (url: string): Promise<unknown> => {
      calls.push(url)
      if (url.endsWith('/Leagues')) return [{ Value: 'Standard' }, { Value: 'Season X', DivinePrice: 210 }]
      if (url.includes('/Leagues/Season%20X/Currencies/ByCategory?category=currency'))
        return { CurrentPage: 1, Pages: 1, Items: [{ ApiId: 'chaos', Text: 'Chaos Orb', CurrentPrice: 7.5 }, { ApiId: 'annul', Text: 'Orb of Annulment', PriceLogs: [null, { Price: 33 }] }] }
      return { currentPage: 1, pages: 1, items: [] }
    }
    const snap = await fetchPrices('auto', fetcher)
    expect(snap.league).toBe('Season X')
    expect(snap.source).toBe('poe2scout')
    expect(snap.prices['chaos-orb'].exalted).toBe(7.5)
    expect(snap.prices['orb-of-annulment'].exalted).toBe(33)
    expect(snap.prices['divine-orb'].exalted).toBe(210)
    expect(snap.prices['exalted-orb'].exalted).toBe(1)
    expect(snap.prices['omen-of-whittling'].exalted).toBeGreaterThan(0)
    expect(calls.some((u) => u.includes('/Leagues/Season%20X/'))).toBe(true)
    expect(calls.some((u) => u.includes('poe2scout.com/api/'))).toBe(false)
  })

  it('tolerates a single broken category and reports it instead of failing everything', async () => {
    const fetcher = async (url: string): Promise<unknown> => {
      if (url.endsWith('/Leagues')) return [{ value: 'Season X', divinePrice: 300 }]
      if (url.includes('category=currency')) return { items: [{ apiId: 'chaos', currentPrice: 9 }] }
      throw new Error('HTTP 404 for ' + url)
    }
    const snap = await fetchPrices('auto', fetcher)
    expect(snap.source).toBe('poe2scout')
    expect(snap.prices['chaos-orb'].exalted).toBe(9)
    expect(snap.divineInExalted).toBe(300)
    expect(snap.error).toMatch(/404/)
  })

  it('fails when no currency prices at all come back (league renamed, blocked)', async () => {
    const fetcher = async (url: string): Promise<unknown> => {
      if (url.endsWith('/Leagues')) return [{ value: 'Season X' }]
      throw new Error('HTTP 403')
    }
    await expect(fetchPrices('auto', fetcher)).rejects.toThrow(/403/)
  })

  it('falls back to the legacy proxy host when the API host is down', async () => {
    const fetcher = async (url: string): Promise<unknown> => {
      if (url.startsWith('https://api.poe2scout.com')) throw new Error('getaddrinfo ENOTFOUND')
      if (url.endsWith('/api/leagues')) return [{ value: 'Season X', divinePrice: 250 }]
      if (url.includes('/api/items/currency/currency?league=Season%20X')) return { items: [{ apiId: 'chaos', currentPrice: 5 }] }
      return { items: [] }
    }
    const snap = await fetchPrices('auto', fetcher)
    expect(snap.prices['chaos-orb'].exalted).toBe(5)
    expect(snap.divineInExalted).toBe(250)
  })
})
