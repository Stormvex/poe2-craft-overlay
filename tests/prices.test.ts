import { describe, expect, it } from 'vitest'
import { fetchPrices, pickCurrentLeague } from '@shared/prices/poe2scout'

describe('poe2scout client', () => {
  it('picks the current season over Standard/Hardcore', () => {
    expect(pickCurrentLeague([{ value: 'Standard' }, { value: 'Hardcore' }, { value: 'Rise of the Abyssal' }, { value: 'HC Rise of the Abyssal' }])).toBe(
      'Rise of the Abyssal'
    )
    expect(pickCurrentLeague([{ value: 'Standard' }])).toBe('Standard')
    expect(pickCurrentLeague([])).toBe('Standard')
  })

  it('maps API items to canonical currency ids and keeps fallbacks for missing ones', async () => {
    const calls: string[] = []
    const fetcher = async (url: string): Promise<unknown> => {
      calls.push(url)
      if (url.endsWith('/leagues')) return [{ value: 'Standard' }, { value: 'Season X', divinePrice: 210 }]
      if (url.includes('/items/currency/currency'))
        return { currentPage: 1, pages: 1, items: [{ apiId: 'chaos', text: 'Chaos Orb', currentPrice: 7.5 }, { apiId: 'annul', text: 'Orb of Annulment', priceLogs: [null, { price: 33 }] }] }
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
    expect(calls.some((u) => u.includes('league=Season%20X'))).toBe(true)
  })

  it('tolerates a single broken category and reports it instead of failing everything', async () => {
    const fetcher = async (url: string): Promise<unknown> => {
      if (url.endsWith('/leagues')) return [{ value: 'Season X', divinePrice: 300 }]
      if (url.includes('/items/currency/currency')) return { items: [{ apiId: 'chaos', currentPrice: 9 }] }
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
      if (url.endsWith('/leagues')) return [{ value: 'Season X' }]
      throw new Error('HTTP 403')
    }
    await expect(fetchPrices('auto', fetcher)).rejects.toThrow(/403/)
  })
})
