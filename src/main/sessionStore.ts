import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { CraftSession } from '@shared/session/craftSession'

const file = (): string => join(app.getPath('userData'), 'session.json')

/** The active session survives restarts so a crash mid-craft does not lose the cost tally. */
export function loadSession(): CraftSession | null {
  try {
    if (!existsSync(file())) return null
    const s = JSON.parse(readFileSync(file(), 'utf8')) as CraftSession
    return s.status === 'active' ? s : null
  } catch {
    return null
  }
}

export function saveSession(session: CraftSession | null): void {
  try {
    if (!session) {
      if (existsSync(file())) unlinkSync(file())
      return
    }
    mkdirSync(dirname(file()), { recursive: true })
    writeFileSync(file(), JSON.stringify(session))
  } catch (err) {
    console.error('[main] could not persist session', err)
  }
}
