import type { Analysis, CraftPlan, CraftStep, ParsedItem, PriceSnapshot } from '../types'
import { statLabel } from '../parser/statCatalog'
import {
  DESIRED_STATS,
  currentScore,
  currentValue,
  expectedRandomModScore,
  explicitMods,
  modScore,
  openAffixes,
  preferredEssence,
  price,
  scoreToExalted,
  slotOf,
  weakestMod
} from './valuation'

interface Ctx {
  item: ParsedItem
  prices: PriceSnapshot
  minProfit: number
}

class PlanBuilder {
  private steps: CraftStep[] = []
  constructor(private ctx: Ctx) {}

  step(title: string, description: string, cost: { currency: string; amount: number }[] = [], note?: string): this {
    const expectedExalted = cost.reduce((s, c) => s + c.amount * price(this.ctx.prices, c.currency), 0)
    this.steps.push({ index: this.steps.length + 1, title, description, cost, note, expectedExalted })
    return this
  }

  build(opts: {
    id: string
    title: string
    summary: string
    goal: string
    estimatedValueExalted: number
    confidence: number
    warnings?: string[]
  }): CraftPlan {
    const totalCostExalted = this.steps.reduce((s, st) => s + st.expectedExalted, 0)
    return {
      ...opts,
      steps: this.steps,
      totalCostExalted,
      profitExalted: opts.estimatedValueExalted - totalCostExalted - currentValue(this.ctx.item),
      warnings: opts.warnings ?? []
    }
  }
}

function goalText(item: ParsedItem): string {
  const slot = slotOf(item)
  const stats = DESIRED_STATS[slot].slice(0, 4).map(statLabel)
  return stats.length ? stats.join(' + ') : 'Hochwertige Mods'
}

function fmtMod(text: string): string {
  return text.split('\n')[0]
}

/** Expected score after adding n random explicit mods. */
function scoreAfterRandomMods(item: ParsedItem, n: number, bonus = 0): number {
  return currentScore(item) + n * expectedRandomModScore(item) + bonus
}

export function buildPlans(item: ParsedItem, prices: PriceSnapshot, minProfit = 1): CraftPlan[] {
  const ctx: Ctx = { item, prices, minProfit }
  const plans: CraftPlan[] = []

  if (item.mirrored) return [sellAsIs(ctx, 'Gespiegelte Items können nicht verändert werden.')]
  if (item.corrupted) return [sellAsIs(ctx, 'Korrumpierte Items können nicht weiter gecraftet werden.')]
  if (item.unidentified) return [identifyFirst(ctx)]
  if (item.rarity === 'Unique') return [uniqueVaal(ctx)]
  if (slotOf(item) === 'other' && item.rarity !== 'Normal') return [sellAsIs(ctx, 'Für diese Item-Klasse gibt es keine profitable Standardroute.')]

  switch (item.rarity) {
    case 'Normal':
      plans.push(normalEssenceRoute(ctx), normalAlchRoute(ctx), normalTransmuteRoute(ctx))
      break
    case 'Magic':
      plans.push(magicEssenceRoute(ctx), magicRegalRoute(ctx))
      break
    case 'Rare':
      plans.push(...rareRoutes(ctx))
      break
    default:
      return [sellAsIs(ctx, 'Unbekannte Seltenheit.')]
  }

  plans.push(sellAsIs(ctx))
  return plans
    .filter((p) => p.steps.length > 0)
    .sort((a, b) => b.profitExalted - a.profitExalted)
    .map((p) => {
      if (p.id !== 'sell' && p.profitExalted < minProfit)
        p.warnings.push(`Erwarteter Profit liegt unter deiner Mindestgrenze (${minProfit} Ex).`)
      return p
    })
}

export function analyze(item: ParsedItem, prices: PriceSnapshot, minProfit = 1): Analysis {
  return { item, prices, plans: buildPlans(item, prices, minProfit), currentValueExalted: currentValue(item) }
}

// ---------------------------------------------------------------- routes

function sellAsIs(ctx: Ctx, reason?: string): CraftPlan {
  const value = currentValue(ctx.item)
  return new PlanBuilder(ctx)
    .step('Unverändert verkaufen', reason ?? 'Das Item ist im aktuellen Zustand am meisten wert – auf dem Trade-Markt listen.')
    .build({
      id: 'sell',
      title: 'Nicht craften – verkaufen',
      summary: reason ?? 'Kein Craft mit positivem Erwartungswert gefunden.',
      goal: 'Aktuellen Zustand behalten',
      estimatedValueExalted: value,
      confidence: 0.5
    })
}

function identifyFirst(ctx: Ctx): CraftPlan {
  return new PlanBuilder(ctx)
    .step('Identifizieren', 'Item beim Hooded One identifizieren, danach erneut Ctrl+E drücken.')
    .build({
      id: 'identify',
      title: 'Zuerst identifizieren',
      summary: 'Ohne Mods ist keine Bewertung möglich.',
      goal: '–',
      estimatedValueExalted: 0,
      confidence: 0
    })
}

function uniqueVaal(ctx: Ctx): CraftPlan {
  const b = new PlanBuilder(ctx)
  b.step(
    'Preis prüfen',
    'Unique-Preise variieren stark. Prüfe den Trade-Preis des Uniques in der aktuellen Liga, bevor du korrumpierst.'
  )
  b.step(
    'Optional: Vaal Orb',
    'Nur wenn das Unique billig ist: Vaal Orb für Chance auf verbesserte Implicits/Sockel. 25 % Chance auf Verschlechterung.',
    [{ currency: 'vaal-orb', amount: 1 }],
    'Teure Uniques niemals ohne Omen of Corruption vaalen.'
  )
  return b.build({
    id: 'unique-vaal',
    title: 'Unique: Verkaufen oder Vaal-Gamble',
    summary: 'Uniques lassen sich nur durch Korruption verändern.',
    goal: 'Besseres Implicit / Sockel',
    estimatedValueExalted: 0,
    confidence: 0.2,
    warnings: ['Unique-Preisdaten werden nicht geladen – Wert manuell prüfen.']
  })
}

function normalTransmuteRoute(ctx: Ctx): CraftPlan {
  const { item } = ctx
  const b = new PlanBuilder(ctx)
  b.step('Orb of Transmutation', 'Macht das Item magisch mit 1 zufälligem Mod.', [{ currency: 'orb-of-transmutation', amount: 1 }])
  b.step(
    'Orb of Augmentation',
    'Fügt den 2. Mod hinzu. Prüfen: Sind beide Mods brauchbar (siehe Ziel)? Wenn nicht → neues Base-Item, es gibt kein Scouring in PoE2.',
    [{ currency: 'orb-of-augmentation', amount: 1 }],
    'Erwartet ca. 3 Versuche (neue Base + Transmute/Aug), bis 2 passende Mods liegen.'
  )
  b.step('Regal Orb', 'Macht das Item selten und fügt den 3. Mod hinzu.', [{ currency: 'regal-orb', amount: 1 }])
  b.step('3× Exalted Orb', 'Füllt die restlichen 3 Affixe mit zufälligen Mods.', [{ currency: 'exalted-orb', amount: 3 }])
  b.step(
    'Bewerten & verkaufen',
    'Erneut Ctrl+E drücken – das Tool bewertet das fertige Item. Mit 4+ guten Mods: listen; sonst Chaos-/Annul-Route prüfen.'
  )
  const value = scoreToExalted(scoreAfterRandomMods(item, 6), item) * 0.9
  return b.build({
    id: 'normal-transmute',
    title: 'Klassisch: Transmute → Aug → Regal → Exalt',
    summary: 'Günstigste Route, aber vollständig zufällig.',
    goal: goalText(item),
    estimatedValueExalted: value,
    confidence: 0.35,
    warnings: ['Hohe Varianz: Realistisch landet nur ein Teil der Items über dem Durchschnitt.']
  })
}

function normalAlchRoute(ctx: Ctx): CraftPlan {
  const { item } = ctx
  const b = new PlanBuilder(ctx)
  b.step('Orb of Alchemy', 'Normal → Selten mit 4 zufälligen Mods.', [{ currency: 'orb-of-alchemy', amount: 1 }])
  b.step(
    'Prüfen',
    'Mindestens 3 der 4 Mods sollten zum Ziel passen. Sonst: Item verwerfen oder Chaos Orb für schlechtesten Mod.',
    [],
    'Erwartet ca. 2 Bases pro brauchbarem Ergebnis.'
  )
  b.step('2× Exalted Orb', 'Restliche 2 Affixe füllen.', [{ currency: 'exalted-orb', amount: 2 }])
  b.step('Bewerten & verkaufen', 'Fertiges Item erneut mit Ctrl+E prüfen und listen.')
  const value = scoreToExalted(scoreAfterRandomMods(item, 6), item) * 0.95
  return b.build({
    id: 'normal-alch',
    title: 'Schnell: Alchemy → 2× Exalt',
    summary: 'Wenig Klicks, gut für Masse (z. B. viele Bases vom Mapping).',
    goal: goalText(item),
    estimatedValueExalted: value,
    confidence: 0.35
  })
}

function normalEssenceRoute(ctx: Ctx): CraftPlan {
  const { item } = ctx
  const ess = preferredEssence(item)
  const b = new PlanBuilder(ctx)
  b.step('Orb of Transmutation', 'Item magisch machen.', [{ currency: 'orb-of-transmutation', amount: 1 }])
  b.step('Orb of Augmentation', '2. Mod hinzufügen.', [{ currency: 'orb-of-augmentation', amount: 1 }])
  b.step(
    `Essenz: ${ess.label}`,
    `Greater Essence auf das magische Item anwenden → wird selten und erhält garantiert einen hohen ${ess.label}-Mod.`,
    [{ currency: ess.id, amount: 1 }],
    'Essenzen wirken in PoE2 auf magische Items (Magic → Rare).'
  )
  b.step('3× Exalted Orb', 'Restliche Affixe füllen. Bei nur einem offenen Prefix/Suffix ggf. Omen of Sinistral/Dextral Exaltation nutzen.', [
    { currency: 'exalted-orb', amount: 3 }
  ])
  b.step('Bewerten & verkaufen', 'Fertiges Item erneut mit Ctrl+E prüfen und listen.')
  const guaranteed = (modScoreForStat(ess.stat, item) ?? 6) * 0.8
  const value = scoreToExalted(scoreAfterRandomMods(item, 5, guaranteed), item)
  return b.build({
    id: 'normal-essence',
    title: `Essenz-Craft (${ess.label} garantiert)`,
    summary: 'Ein Schlüssel-Mod ist garantiert, der Rest zufällig – beste Quote für verkaufbare Items.',
    goal: goalText(item),
    estimatedValueExalted: value,
    confidence: 0.45
  })
}

function magicRegalRoute(ctx: Ctx): CraftPlan {
  const { item } = ctx
  const mods = explicitMods(item)
  const b = new PlanBuilder(ctx)
  if (mods.length < 2) b.step('Orb of Augmentation', '2. Mod hinzufügen.', [{ currency: 'orb-of-augmentation', amount: 1 }])
  b.step('Regal Orb', 'Selten machen (+1 Mod).', [{ currency: 'regal-orb', amount: 1 }])
  b.step('3× Exalted Orb', 'Restliche Affixe füllen.', [{ currency: 'exalted-orb', amount: 3 }])
  b.step('Bewerten & verkaufen', 'Fertiges Item erneut mit Ctrl+E prüfen.')
  const add = 6 - mods.length
  const value = scoreToExalted(scoreAfterRandomMods(item, add), item) * 0.9
  return b.build({
    id: 'magic-regal',
    title: 'Regal → Exalt',
    summary: 'Standardweg vom magischen zum seltenen Item.',
    goal: goalText(item),
    estimatedValueExalted: value,
    confidence: 0.35
  })
}

function magicEssenceRoute(ctx: Ctx): CraftPlan {
  const { item } = ctx
  const ess = preferredEssence(item)
  const mods = explicitMods(item)
  const b = new PlanBuilder(ctx)
  if (mods.length < 2) b.step('Orb of Augmentation', '2. Mod hinzufügen.', [{ currency: 'orb-of-augmentation', amount: 1 }])
  b.step(`Essenz: ${ess.label}`, `Greater Essence anwenden → selten + garantierter ${ess.label}-Mod.`, [{ currency: ess.id, amount: 1 }])
  b.step('3× Exalted Orb', 'Restliche Affixe füllen.', [{ currency: 'exalted-orb', amount: 3 }])
  b.step('Bewerten & verkaufen', 'Fertiges Item erneut mit Ctrl+E prüfen.')
  const guaranteed = (modScoreForStat(ess.stat, item) ?? 6) * 0.8
  const value = scoreToExalted(scoreAfterRandomMods(item, 5 - mods.length, guaranteed), item)
  return b.build({
    id: 'magic-essence',
    title: `Essenz-Craft (${ess.label} garantiert)`,
    summary: 'Nutzt die vorhandenen Mods und garantiert einen Schlüssel-Mod.',
    goal: goalText(item),
    estimatedValueExalted: value,
    confidence: 0.45
  })
}

function rareRoutes(ctx: Ctx): CraftPlan[] {
  const { item, prices } = ctx
  const slot = slotOf(item)
  const open = openAffixes(item)
  const mods = explicitMods(item)
  const routes: CraftPlan[] = []
  const weakest = weakestMod(item)
  const weakestScore = weakest ? modScore(weakest, slot) : 0
  const goodMods = mods.filter((m) => modScore(m, slot) >= 3.5)

  // 1) Open affixes → Exalt (with omens when only one side is open)
  if (open.total > 0) {
    const b = new PlanBuilder(ctx)
    const useOmen = open.known && (open.prefixes === 0 || open.suffixes === 0) && open.total >= 1
    const randomCount = open.total
    if (useOmen) {
      const omen = open.prefixes === 0 ? 'omen-of-dextral-exaltation' : 'omen-of-sinistral-exaltation'
      const side = open.prefixes === 0 ? 'Suffix' : 'Prefix'
      b.step(
        `Omen + Exalted Orb (${side})`,
        `Omen aktivieren, dann Exalted Orb: fügt garantiert einen ${side} hinzu (die andere Seite ist voll – hier schützt das Omen nur vor Fehlklicks, Mods bleiben zufällig).`,
        [
          { currency: omen, amount: 1 },
          { currency: 'exalted-orb', amount: 1 }
        ],
        price(prices, omen) > 5 * scoreToExalted(currentScore(item), item)
          ? 'Omen ist relativ zum Item teuer – ohne Omen exalten.'
          : undefined
      )
      if (randomCount > 1) b.step(`${randomCount - 1}× Exalted Orb`, 'Übrige offene Affixe füllen.', [{ currency: 'exalted-orb', amount: randomCount - 1 }])
    } else {
      b.step(`${randomCount}× Exalted Orb`, `Füllt die ${randomCount} offenen Affixe mit zufälligen Mods.`, [
        { currency: 'exalted-orb', amount: randomCount }
      ])
    }
    if (open.total >= 2 && price(prices, 'omen-of-greater-exaltation') < 3)
      b.step('Alternative: Omen of Greater Exaltation', 'Fügt 2 Mods mit einem Exalted Orb hinzu – lohnt, wenn das Omen günstiger als 1 Ex ist.', [])
    b.step('Bewerten & verkaufen', 'Fertiges Item erneut mit Ctrl+E prüfen und listen.')
    const value = scoreToExalted(scoreAfterRandomMods(item, open.total), item)
    routes.push(
      b.build({
        id: 'rare-exalt',
        title: `${open.total} offene Affixe exalten`,
        summary: `Offen: ${open.prefixes} Prefix, ${open.suffixes} Suffix${open.known ? '' : ' (geschätzt – Ctrl+Alt+C für exakte Infos)'}.`,
        goal: goalText(item),
        estimatedValueExalted: value,
        confidence: open.known ? 0.5 : 0.3
      })
    )
  }

  // 2) Full item with one weak mod → Chaos / Whittling / Annul
  if (open.total === 0 && weakest && weakestScore < 2.5 && goodMods.length >= 3) {
    const b = new PlanBuilder(ctx)
    const removalChance = 1 / mods.length
    const whittlingPrice = price(prices, 'omen-of-whittling')
    const eraseOmen = weakest.kind === 'prefix' ? 'omen-of-sinistral-erasure' : weakest.kind === 'suffix' ? 'omen-of-dextral-erasure' : undefined
    const side = weakest.kind === 'prefix' ? item.prefixes : item.suffixes
    const sideChance = side.length > 0 ? 1 / side.length : removalChance

    const lowTierIsLowest = weakest.tier !== undefined && mods.every((m) => m === weakest || (m.tier ?? 1) <= weakest.tier!)
    if (lowTierIsLowest && whittlingPrice < currentValue(item) * 2) {
      b.step(
        'Omen of Whittling + Orb of Annulment',
        `Entfernt den Mod mit dem niedrigsten Level – hier „${fmtMod(weakest.text)}“ (Tier ${weakest.tier}).`,
        [
          { currency: 'omen-of-whittling', amount: 1 },
          { currency: 'orb-of-annulment', amount: 1 }
        ],
        'Deterministisch, solange kein anderer Mod ein gleich niedriges Level hat.'
      )
      b.step('Exalted Orb', 'Freien Platz neu füllen (ggf. mit Sinistral/Dextral-Omen auf der richtigen Seite).', [{ currency: 'exalted-orb', amount: 1 }])
    } else if (eraseOmen && price(prices, eraseOmen) < currentValue(item)) {
      b.step(
        `${eraseOmen === 'omen-of-sinistral-erasure' ? 'Omen of Sinistral Erasure' : 'Omen of Dextral Erasure'} + Chaos Orb`,
        `Chaos Orb entfernt nur einen ${weakest.kind === 'prefix' ? 'Prefix' : 'Suffix'} (${Math.round(sideChance * 100)} % Chance auf „${fmtMod(weakest.text)}“) und fügt einen neuen Mod hinzu.`,
        [
          { currency: eraseOmen, amount: 1 / sideChance },
          { currency: 'chaos-orb', amount: 1 / sideChance }
        ],
        `Erwartet ${(1 / sideChance).toFixed(1)} Versuche. Stoppen, sobald der schwache Mod weg ist.`
      )
    } else {
      b.step(
        'Chaos Orb',
        `Entfernt einen zufälligen Mod (${Math.round(removalChance * 100)} % Chance auf „${fmtMod(weakest.text)}“) und fügt einen neuen hinzu.`,
        [{ currency: 'chaos-orb', amount: 1 }],
        'Riskant: Kann auch einen guten Mod treffen. Nur 1–2 Versuche, danach verkaufen.'
      )
    }
    b.step('Bewerten & verkaufen', 'Erneut Ctrl+E – wenn der neue Mod passt, listen.')
    const scoreWithout = currentScore(item) - weakestScore + expectedRandomModScore(item)
    const value = scoreToExalted(scoreWithout, item) * (lowTierIsLowest ? 0.95 : 0.7)
    routes.push(
      b.build({
        id: 'rare-fix',
        title: `Schwachen Mod ersetzen: „${fmtMod(weakest.text)}“`,
        summary: 'Das Item hat gute Mods, aber ein Affix zieht den Wert runter.',
        goal: goalText(item),
        estimatedValueExalted: value,
        confidence: 0.4
      })
    )
  }

  // 3) Strong T1 mod + rest mediocre → Fracture and rebuild
  const t1 = mods.find((m) => m.tier === 1 && modScore(m, slot) >= 7 && !m.fractured)
  if (t1 && mods.length >= 4 && goodMods.length <= 2 && price(prices, 'fracturing-orb') < 80) {
    const b = new PlanBuilder(ctx)
    const chance = 1 / mods.length
    b.step(
      'Fracturing Orb',
      `Fixiert einen zufälligen Mod dauerhaft – Ziel: „${fmtMod(t1.text)}“ (${Math.round(chance * 100)} % Chance).`,
      [{ currency: 'fracturing-orb', amount: 1 }],
      'Nur ausführen, wenn du das Risiko eines falschen Fractures akzeptierst.'
    )
    b.step('Chaos Orbs', 'Schwache Mods nach und nach durch Chaos Orbs ersetzen; der fracturierte Mod bleibt erhalten.', [{ currency: 'chaos-orb', amount: 4 }])
    b.step('Bewerten & verkaufen', 'Fertiges Item erneut mit Ctrl+E prüfen.')
    const value = scoreToExalted(modScore(t1, slot) + 5 * expectedRandomModScore(item) * 1.2, item) * chance + currentValue(item) * (1 - chance)
    routes.push(
      b.build({
        id: 'rare-fracture',
        title: `Fracture „${fmtMod(t1.text)}“ und neu aufbauen`,
        summary: 'Ein Top-Mod, der Rest ist schwach: fixieren und umbauen.',
        goal: goalText(item),
        estimatedValueExalted: value,
        confidence: 0.3
      })
    )
  }

  // 4) Good mods but low rolls → Divine
  const highTier = mods.filter((m) => (m.tier ?? 9) <= 2).length
  if (open.total === 0 && highTier >= 4 && price(prices, 'divine-orb') < currentValue(item) * 0.5) {
    const b = new PlanBuilder(ctx)
    b.step('Divine Orb', 'Würfelt alle Mod-Werte innerhalb ihrer Tiers neu. Lohnt nur bei niedrigen Rolls auf hohen Tiers.', [{ currency: 'divine-orb', amount: 1 }])
    b.step('Bewerten & verkaufen', 'Erneut Ctrl+E – bei guten Rolls listen.')
    routes.push(
      b.build({
        id: 'rare-divine',
        title: 'Werte mit Divine Orb optimieren',
        summary: `${highTier} Mods mit Tier ≤ 2 – Rolls maximieren.`,
        goal: 'Bessere Rolls',
        estimatedValueExalted: currentValue(item) * 1.25,
        confidence: 0.3
      })
    )
  }

  // 5) Finished item → optional Vaal gamble
  if (open.total === 0 && goodMods.length >= 5) {
    const b = new PlanBuilder(ctx)
    b.step(
      'Optional: Vaal Orb',
      'Gamble auf ein besseres Implicit/zusätzlichen Sockel. Das Item kann auch unverändert bleiben oder gebrickt werden.',
      [{ currency: 'vaal-orb', amount: 1 }],
      'Nur für Items, die du nicht selbst tragen willst, oder mit Omen of Corruption (kein Downgrade).'
    )
    routes.push(
      b.build({
        id: 'rare-vaal',
        title: 'Fertig – optional korrumpieren',
        summary: 'Alle Affixe sind gut besetzt.',
        goal: 'Verkaufen oder Vaal-Gamble',
        estimatedValueExalted: currentValue(item) * 1.05,
        confidence: 0.3
      })
    )
  }

  return routes
}

function modScoreForStat(stat: string, item: ParsedItem): number | undefined {
  const slot = slotOf(item)
  const fake = { text: '', kind: 'prefix' as const, tags: [], stat, fractured: false, tier: 1 }
  return modScore(fake, slot)
}
