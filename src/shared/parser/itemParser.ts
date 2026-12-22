import type { AffixKind, ParsedItem, ParsedMod, Rarity } from '../types'
import { classifyStat, guessAffixKind } from './statCatalog'

const SEPARATOR = /^-{4,}$/

/**
 * Parses the item text that Path of Exile 2 puts into the clipboard
 * (Ctrl+C = normal, Ctrl+Alt+C = advanced description with prefix/suffix/tier info).
 */
export function parseItem(raw: string): ParsedItem | null {
  const text = raw.replace(/\r\n/g, '\n').trim()
  if (!text) return null

  const sections = text
    .split('\n')
    .reduce<string[][]>(
      (acc, line) => {
        if (SEPARATOR.test(line.trim())) acc.push([])
        else acc[acc.length - 1].push(line)
        return acc
      },
      [[]]
    )
    .map((s) => s.map((l) => l.trimEnd()).filter((l) => l.length > 0))
    .filter((s) => s.length > 0)

  if (sections.length === 0) return null
  const header = sections[0]

  const itemClass = valueOf(header, 'Item Class') ?? ''
  const rarityRaw = valueOf(header, 'Rarity')
  if (!rarityRaw) return null
  const rarity = normalizeRarity(rarityRaw)

  const nameLines = header.filter((l) => !/^(Item Class|Rarity):/.test(l))
  let name = ''
  let baseType = ''
  if (nameLines.length >= 2) {
    name = nameLines[0]
    baseType = nameLines[1]
  } else if (nameLines.length === 1) {
    baseType = nameLines[0]
    name = nameLines[0]
  }

  const flat = text.split('\n')
  const itemLevel = numberOf(flat, 'Item Level') ?? 0
  const qualityLine = flat.find((l) => l.startsWith('Quality:'))
  const quality = qualityLine ? parseInt(qualityLine.replace(/[^\d]/g, ''), 10) || 0 : 0
  const socketLine = flat.find((l) => l.startsWith('Sockets:'))
  const sockets = socketLine ? (socketLine.replace('Sockets:', '').match(/S/g) ?? []).length : 0

  const corrupted = sections.some((s) => s.length === 1 && s[0] === 'Corrupted')
  const mirrored = sections.some((s) => s.length === 1 && s[0] === 'Mirrored')
  const unidentified = sections.some((s) => s.length === 1 && s[0] === 'Unidentified')
  const advanced = /^\{\s*(Prefix|Suffix|Implicit|Rune|Enchant|Desecrated)/m.test(text)

  const mods = advanced ? parseAdvancedMods(sections) : parseSimpleMods(sections, flat)

  const prefixes = mods.filter((m) => m.kind === 'prefix')
  const suffixes = mods.filter((m) => m.kind === 'suffix')

  return {
    raw: text,
    itemClass,
    rarity,
    name,
    baseType,
    itemLevel,
    quality,
    sockets,
    corrupted,
    mirrored,
    unidentified,
    advanced,
    mods,
    prefixes,
    suffixes
  }
}

function valueOf(lines: string[], key: string): string | undefined {
  const line = lines.find((l) => l.startsWith(key + ':'))
  return line ? line.slice(key.length + 1).trim() : undefined
}

function numberOf(lines: string[], key: string): number | undefined {
  const v = valueOf(lines, key)
  if (v === undefined) return undefined
  const n = parseInt(v.replace(/[^\d]/g, ''), 10)
  return Number.isNaN(n) ? undefined : n
}

function normalizeRarity(r: string): Rarity {
  switch (r.trim()) {
    case 'Normal':
    case 'Magic':
    case 'Rare':
    case 'Unique':
    case 'Currency':
    case 'Gem':
      return r.trim() as Rarity
    default:
      return 'Unknown'
  }
}

const ADV_HEADER =
  /^\{\s*(Prefix|Suffix|Implicit|Rune|Enchant|Desecrated|Unique)\s*Modifier(?:\s+"([^"]*)")?(?:\s*\(Tier:\s*(\d+)\))?(?:\s*[—-]+\s*(.*?))?\s*\}$/

function parseAdvancedMods(sections: string[][]): ParsedMod[] {
  const mods: ParsedMod[] = []
  for (const section of sections) {
    let current: Partial<ParsedMod> | null = null
    const flush = (): void => {
      if (current && current.text) {
        mods.push({
          text: current.text,
          kind: current.kind ?? 'unknown',
          name: current.name,
          tier: current.tier,
          tags: current.tags ?? [],
          stat: classifyStat(current.text),
          fractured: current.fractured ?? false
        })
      }
      current = null
    }
    for (const line of section) {
      const m = ADV_HEADER.exec(line.trim())
      if (m) {
        flush()
        const kind = m[1].toLowerCase() as AffixKind
        const tags = (m[4] ?? '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
        current = {
          kind: kind === ('unique' as AffixKind) ? 'unknown' : kind,
          name: m[2] || undefined,
          tier: m[3] ? parseInt(m[3], 10) : undefined,
          tags,
          fractured: false
        }
        continue
      }
      if (current) {
        const cleaned = cleanModLine(line)
        if (/\(fractured\)/i.test(line)) current.fractured = true
        current.text = current.text ? `${current.text}\n${cleaned}` : cleaned
      }
    }
    flush()
  }
  return mods
}

/**
 * Without the advanced description we only see the final mod lines. The explicit
 * mods are the last section before trailing marker sections (Corrupted, flavour text, note).
 */
function parseSimpleMods(sections: string[][], flat: string[]): ParsedMod[] {
  const ilvlIdx = sections.findIndex((s) => s.some((l) => l.startsWith('Item Level:')))
  if (ilvlIdx < 0) return []
  const after = sections.slice(ilvlIdx + 1).filter((s) => !isMarkerSection(s))
  if (after.length === 0) return []

  const rarityLine = flat.find((l) => l.startsWith('Rarity:')) ?? ''
  const isUnique = rarityLine.includes('Unique')

  // Implicit section (if any) sits directly after the item level; explicits are the last mod section.
  const explicitSection = after[after.length - 1]
  const implicitSections = after.slice(0, -1)

  const mods: ParsedMod[] = []
  for (const s of implicitSections) {
    for (const line of s) {
      if (isStatLine(line)) {
        mods.push(makeSimpleMod(line, 'implicit'))
      }
    }
  }
  for (const line of explicitSection) {
    if (!isStatLine(line)) continue
    const kind: AffixKind = isUnique ? 'unknown' : /\(rune\)/i.test(line) ? 'rune' : guessAffixKind(line)
    mods.push(makeSimpleMod(line, kind))
  }
  return mods
}

function makeSimpleMod(line: string, kind: AffixKind): ParsedMod {
  const text = cleanModLine(line)
  return {
    text,
    kind,
    tags: [],
    stat: classifyStat(text),
    fractured: /\(fractured\)/i.test(line)
  }
}

function isMarkerSection(s: string[]): boolean {
  if (s.length !== 1) return s.every((l) => l.startsWith('Note:'))
  const l = s[0]
  return (
    l === 'Corrupted' ||
    l === 'Mirrored' ||
    l === 'Unidentified' ||
    l.startsWith('Note:') ||
    l.startsWith('Can be modified') ||
    /^"/.test(l) // flavour text
  )
}

function isStatLine(line: string): boolean {
  const l = line.trim()
  if (!l) return false
  if (/^(Requirements|Level|Str|Dex|Int|Quality|Sockets|Item Level|Armour|Evasion Rating|Energy Shield|Physical Damage|Elemental Damage|Critical Hit Chance|Attacks per Second|Weapon Range|Block chance|Charm Slots|Spirit):/.test(l))
    return false
  if (/^(Str|Dex|Int): \d+/.test(l)) return false
  return true
}

function cleanModLine(line: string): string {
  return line
    .replace(/\((augmented|fractured|rune|enchant|implicit|desecrated|crafted)\)/gi, '')
    .replace(/(\d+)\(\d+-\d+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}
