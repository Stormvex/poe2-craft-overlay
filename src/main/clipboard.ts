import { clipboard } from 'electron'
import { execFile } from 'child_process'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Sends Ctrl+C to the foreground window (the game) so PoE2 copies the hovered item.
 * Windows: PowerShell SendKeys (no native module needed). Linux: xdotool if present.
 * Pass `advanced` to send Ctrl+Alt+C for the advanced item description.
 *
 * Important: the helper process must never open a console window – a visible window
 * would steal focus from the (fullscreen) game, minimise it and swallow the keystroke.
 */
export async function sendCopyKeystroke(advanced: boolean): Promise<void> {
  let file: string
  let args: string[]
  if (process.platform === 'win32') {
    file = 'powershell.exe'
    args = [
      '-NoProfile',
      '-NonInteractive',
      '-WindowStyle',
      'Hidden',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${advanced ? '^%c' : '^c'}')`
    ]
  } else if (process.platform === 'linux') {
    file = 'xdotool'
    args = ['key', '--clearmodifiers', advanced ? 'ctrl+alt+c' : 'ctrl+c']
  } else {
    file = 'osascript'
    args = ['-e', `tell application "System Events" to keystroke "c" using ${advanced ? '{command down, option down}' : 'command down'}`]
  }
  await new Promise<void>((resolve) => {
    try {
      execFile(file, args, { windowsHide: true, timeout: 5000 }, (err) => {
        if (err) console.error('[clipboard] keystroke helper failed:', err.message)
        resolve()
      })
    } catch (err) {
      console.error('[clipboard] keystroke helper could not start:', err)
      resolve()
    }
  })
}

function readClip(): string {
  try {
    return clipboard.readText()
  } catch {
    return ''
  }
}

function writeClip(text: string): void {
  try {
    clipboard.writeText(text)
  } catch {
    /* clipboard temporarily locked by another process */
  }
}

/** Marker written before the copy keystroke so a stale item in the clipboard can never pass as a fresh copy. */
const SENTINEL = '\u200bpoe2-craft-overlay:awaiting-copy\u200b'

/**
 * Triggers the game's copy and waits until the clipboard contains a *new* item description.
 * Returns null when nothing new arrived within the timeout – the previous clipboard content is never
 * returned, otherwise a failed copy would silently re-analyse the last item.
 */
export async function grabItemText(advanced: boolean, timeoutMs = 1500): Promise<string | null> {
  const before = readClip()
  writeClip(SENTINEL)
  await sendCopyKeystroke(advanced)

  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const text = readClip()
    if (text && text !== SENTINEL && text.includes('Rarity:')) return text
    await sleep(40)
  }
  // Nothing copied (e.g. hotkey pressed outside the game): restore the old clipboard content.
  if (readClip() === SENTINEL) writeClip(before)
  return null
}
