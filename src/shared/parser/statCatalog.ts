import type { AffixKind } from '../types'

interface StatRule {
  stat: string
  kind: 'prefix' | 'suffix'
  pattern: RegExp
  /** Base desirability 0..10 used by the planner's value heuristic */
  weight: number
}

/**
 * Minimal catalogue of PoE2 affix families. Used to (a) classify mod lines into stat groups and
 * (b) guess prefix/suffix when the advanced description is not available.
 */
export const STAT_RULES: StatRule[] = [
  // ---- Prefixes
  { stat: 'life', kind: 'prefix', pattern: /to maximum Life$/i, weight: 9 },
  { stat: 'mana', kind: 'prefix', pattern: /to maximum Mana$/i, weight: 4 },
  { stat: 'energyShield', kind: 'prefix', pattern: /to maximum Energy Shield$/i, weight: 6 },
  { stat: 'defencesPct', kind: 'prefix', pattern: /^\+?\d+% increased (Armour|Evasion|Energy Shield)/i, weight: 6 },
  { stat: 'defencesFlat', kind: 'prefix', pattern: /^\+\d+ to (Armour|Evasion Rating|Energy Shield)$/i, weight: 4 },
  { stat: 'physDmgPct', kind: 'prefix', pattern: /increased Physical Damage$/i, weight: 8 },
  { stat: 'physDmgFlat', kind: 'prefix', pattern: /Adds \d+ to \d+ Physical Damage/i, weight: 8 },
  { stat: 'eleDmgFlat', kind: 'prefix', pattern: /Adds \d+ to \d+ (Fire|Cold|Lightning|Chaos) Damage/i, weight: 6 },
  { stat: 'spellDmg', kind: 'prefix', pattern: /increased Spell Damage$/i, weight: 7 },
  { stat: 'eleDmgPct', kind: 'prefix', pattern: /increased (Fire|Cold|Lightning|Chaos|Elemental) Damage/i, weight: 6 },
  { stat: 'skillLevels', kind: 'prefix', pattern: /to Level of all .*Skills$/i, weight: 9 },
  { stat: 'accuracyFlat', kind: 'prefix', pattern: /to Accuracy Rating$/i, weight: 3 },
  { stat: 'movementSpeed', kind: 'prefix', pattern: /increased Movement Speed$/i, weight: 9 },
  { stat: 'spirit', kind: 'prefix', pattern: /to Spirit$/i, weight: 8 },
  { stat: 'rarity', kind: 'suffix', pattern: /increased Rarity of Items found$/i, weight: 7 },
  // ---- Suffixes
  { stat: 'resistance', kind: 'suffix', pattern: /to (Fire|Cold|Lightning) Resistance$/i, weight: 6 },
  { stat: 'chaosRes', kind: 'suffix', pattern: /to Chaos Resistance$/i, weight: 7 },
  { stat: 'allRes', kind: 'suffix', pattern: /to all Elemental Resistances$/i, weight: 7 },
  { stat: 'attackSpeed', kind: 'suffix', pattern: /increased Attack Speed$/i, weight: 8 },
  { stat: 'castSpeed', kind: 'suffix', pattern: /increased Cast Speed$/i, weight: 7 },
  { stat: 'critChance', kind: 'suffix', pattern: /increased Critical Hit Chance/i, weight: 6 },
  { stat: 'critDmg', kind: 'suffix', pattern: /increased Critical Damage Bonus/i, weight: 6 },
  { stat: 'attribute', kind: 'suffix', pattern: /to (Strength|Dexterity|Intelligence|all Attributes)$/i, weight: 4 },
  { stat: 'lifeRegen', kind: 'suffix', pattern: /Life Regeneration per second$/i, weight: 4 },
  { stat: 'manaRegen', kind: 'suffix', pattern: /increased Mana Regeneration Rate$/i, weight: 4 },
  { stat: 'leech', kind: 'suffix', pattern: /Leech(es)?/i, weight: 4 },
  { stat: 'stun', kind: 'suffix', pattern: /Stun Threshold/i, weight: 3 },
  { stat: 'ailment', kind: 'suffix', pattern: /(Ailment|Freeze|Shock|Ignite|Chill)/i, weight: 3 },
  { stat: 'light', kind: 'suffix', pattern: /Light Radius/i, weight: 1 },
  { stat: 'thorns', kind: 'suffix', pattern: /Thorns/i, weight: 2 },
  { stat: 'itemQuantity', kind: 'suffix', pattern: /Quantity of Items/i, weight: 3 },
  { stat: 'manaOnKill', kind: 'suffix', pattern: /Mana (gained )?on Kill/i, weight: 1 },
  { stat: 'lifeOnKill', kind: 'suffix', pattern: /Life (gained )?on Kill/i, weight: 1 },
  { stat: 'reducedReq', kind: 'suffix', pattern: /reduced Attribute Requirements/i, weight: 1 }
]

export function classifyStat(text: string): string {
  const first = text.split('\n')[0]
  for (const rule of STAT_RULES) if (rule.pattern.test(first)) return rule.stat
  return 'other'
}

export function guessAffixKind(text: string): AffixKind {
  const first = text.trim().split('\n')[0]
  for (const rule of STAT_RULES) if (rule.pattern.test(first)) return rule.kind
  return 'unknown'
}

export function statWeight(stat: string): number {
  return STAT_RULES.find((r) => r.stat === stat)?.weight ?? 2
}

export function statLabel(stat: string): string {
  const labels: Record<string, string> = {
    life: 'Leben',
    mana: 'Mana',
    energyShield: 'Energieschild',
    defencesPct: '% Verteidigung',
    defencesFlat: 'Flache Verteidigung',
    physDmgPct: '% Physischer Schaden',
    physDmgFlat: 'Flacher Phys-Schaden',
    eleDmgFlat: 'Flacher Elementarschaden',
    spellDmg: 'Zauberschaden',
    eleDmgPct: '% Elementarschaden',
    skillLevels: '+Skill-Level',
    accuracyFlat: 'Genauigkeit',
    movementSpeed: 'Bewegungstempo',
    spirit: 'Spirit',
    rarity: 'Item-Seltenheit',
    resistance: 'Resistenz',
    chaosRes: 'Chaos-Resistenz',
    allRes: 'Alle Resistenzen',
    attackSpeed: 'Angriffstempo',
    castSpeed: 'Zaubertempo',
    critChance: 'Krit-Chance',
    critDmg: 'Krit-Schaden',
    attribute: 'Attribut',
    lifeRegen: 'Lebensregeneration',
    manaRegen: 'Manaregeneration',
    leech: 'Leech',
    stun: 'Stun-Schwelle',
    ailment: 'Ailment',
    other: 'Sonstiges'
  }
  return labels[stat] ?? stat
}
