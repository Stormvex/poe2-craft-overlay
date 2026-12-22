#!/usr/bin/env node
/**
 * Builds src/shared/data/modpool.json from the RePoE fork export for Path of Exile 2
 * (https://github.com/repoe-fork/poe2 – game data extracted from the client).
 *
 *   node scripts/build-modpool.mjs            # download + build
 *   node scripts/build-modpool.mjs ./dir      # use already downloaded mods.json / base_items.json / mods_by_base.json
 *
 * Output: for every equipment class the groups of bases that share a mod pool, and for each group the
 * prefix/suffix families with their mods ordered by required level (lowest first). Mods are stored once
 * (n = name, l = required level, t = text, g = exclusive groups, w = spawn weight, r = stat ranges).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAW = 'https://raw.githubusercontent.com/repoe-fork/poe2/master'
const FILES = ['mods.json', 'base_items.json', 'mods_by_base.json']

/** Trade/clipboard item classes we plan crafts for. */
const CLASSES = [
  'Body Armours', 'Helmets', 'Gloves', 'Boots', 'Tower Shields', 'Targes', 'Crest Shields', 'Bucklers', 'Foci', 'Quivers',
  'Rings', 'Amulets', 'Belts',
  'One Hand Maces', 'Two Hand Maces', 'Spears', 'Claws', 'Quarterstaves', 'Flails', 'Wands', 'Staves', 'Bows', 'Crossbows',
  'Sceptres', 'Daggers', 'One Hand Swords', 'Two Hand Swords', 'One Hand Axes', 'Two Hand Axes'
]

const here = dirname(fileURLToPath(import.meta.url))
const outFile = join(here, '..', 'src', 'shared', 'data', 'modpool.json')

async function load(name, dir) {
  if (dir) return JSON.parse(readFileSync(join(dir, name), 'utf8'))
  const res = await fetch(`${RAW}/data/${name}`)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  return res.json()
}

async function loadVersion(dir) {
  try {
    if (dir) return readFileSync(join(dir, 'version.txt'), 'utf8').trim()
    const res = await fetch(`${RAW}/version.txt`)
    return res.ok ? (await res.text()).trim() : 'unknown'
  } catch {
    return 'unknown'
  }
}

/** "[Armour|Armour]" → "Armour", "[Physical]" → "Physical" */
const cleanText = (t) => t.replace(/\[([^\]|]+)\|([^\]]+)\]/g, '$2').replace(/\[([^\]]+)\]/g, '$1')

const dir = process.argv[2]
const [mods, bases, byBase] = await Promise.all(FILES.map((f) => load(f, dir)))
const version = await loadVersion(dir)

const usedMods = {}
const classes = {}
let groupCount = 0

for (const cls of CLASSES) {
  const groups = byBase[cls]
  if (!groups) {
    console.warn(`no mod data for class ${cls}`)
    continue
  }
  const out = []
  for (const [tags, g] of Object.entries(groups)) {
    if (/not_for_sale|demigods/.test(tags)) continue
    const baseEntries = g.bases
      .map((id) => bases[id])
      .filter((b) => b && b.release_state === 'released' && b.name && b.domain === 'item')
    if (!baseEntries.length) continue
    const baseLevels = {}
    for (const b of baseEntries) baseLevels[b.name] = b.drop_level ?? 1
    const side = (gen) => {
      const families = {}
      for (const [family, ms] of Object.entries(g.mods?.[gen] ?? {})) {
        const ids = Object.keys(ms)
          .filter((id) => mods[id] && mods[id].domain === 'item')
          .sort((a, b) => mods[a].required_level - mods[b].required_level || a.localeCompare(b))
        if (!ids.length) continue
        families[family] = ids
        for (const id of ids) {
          if (usedMods[id]) continue
          const m = mods[id]
          const weight = Math.max(0, ...m.spawn_weights.filter((w) => tags.split(',').includes(w.tag)).map((w) => w.weight), 0)
          usedMods[id] = {
            n: m.name,
            l: m.required_level,
            t: cleanText(m.text ?? ''),
            g: m.groups,
            w: weight || 1,
            r: m.stats.map((s) => [s.min, s.max])
          }
        }
      }
      return families
    }
    const prefix = side('prefix')
    const suffix = side('suffix')
    // many tag combinations end up with the identical pool – merge their bases
    const key = JSON.stringify([prefix, suffix])
    const twin = out.find((o) => o.key === key)
    if (twin) Object.assign(twin.bases, baseLevels)
    else out.push({ key, bases: baseLevels, prefix, suffix })
  }
  groupCount += out.length
  classes[cls] = out.map(({ key: _k, ...rest }) => rest)
}

const result = { version, source: 'repoe-fork/poe2', generatedAt: new Date().toISOString(), mods: usedMods, classes }
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify(result))
console.log(`modpool.json: game ${version}, ${Object.keys(classes).length} classes, ${groupCount} base groups, ${Object.keys(usedMods).length} mods, ${(JSON.stringify(result).length / 1024).toFixed(0)} KB`)
