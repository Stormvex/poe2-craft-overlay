import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'

const file = (): string => join(app.getPath('userData'), 'settings.json')

export function loadSettings(): Settings {
  try {
    if (existsSync(file())) {
      const stored = JSON.parse(readFileSync(file(), 'utf8')) as Partial<Settings>
      const merged: Settings = { ...DEFAULT_SETTINGS, ...stored }
      // Migration: the old "minProfitExalted" is replaced by a Divine-based target.
      if (stored.targetProfitDivine === undefined) merged.targetProfitDivine = DEFAULT_SETTINGS.targetProfitDivine
      delete merged.minProfitExalted
      if (!Number.isFinite(merged.targetProfitDivine) || merged.targetProfitDivine < 0) merged.targetProfitDivine = DEFAULT_SETTINGS.targetProfitDivine
      return merged
    }
  } catch {
    // corrupt file → defaults
  }
  return { ...DEFAULT_SETTINGS }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch }
  mkdirSync(dirname(file()), { recursive: true })
  writeFileSync(file(), JSON.stringify(next, null, 2))
  return next
}
