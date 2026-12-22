import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { parseItem } from '@shared/parser/itemParser'
import { analyze } from '@shared/planner/planner'
import { fallbackSnapshot } from '@shared/prices/poe2scout'
import { PoolPanel } from '../src/renderer/src/components/PoolPanel'
import { SIMPLE_CUIRASS } from './fixtures'

it('renders the mod pool summary of a resolved item', () => {
  const analysis = analyze(parseItem(SIMPLE_CUIRASS)!, fallbackSnapshot('Test'), 0.5)
  const html = renderToStaticMarkup(createElement(PoolPanel, { pool: analysis.pool! }))
  expect(html).toContain('Utzaal Cuirass')
  expect(html).toContain('35 Mods möglich')
  expect(html).toContain('69 Mods möglich')
  expect(html).toMatch(/gut: \d+(\.\d)? %/)
})
