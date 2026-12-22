import { clipboard } from 'electron'
import { exec } from 'child_process'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Sends Ctrl+C to the foreground window (the game) so PoE2 copies the hovered item.
 * Windows: PowerShell SendKeys (no native module needed). Linux: xdotool if present.
 * Pass `advanced` to send Ctrl+Alt+C for the advanced item description.
 */
export async function sendCopyKeystroke(advanced: boolean): Promise<void> {
  const cmd =
    process.platform === 'win32'
      ? `powershell -NoProfile -WindowStyle Hidden -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${advanced ? '^%c' : '^c'}')"`
      : process.platform === 'linux'
        ? `xdotool key --clearmodifiers ${advanced ? 'ctrl+alt+c' : 'ctrl+c'}`
        : `osascript -e 'tell application "System Events" to keystroke "c" using ${advanced ? '{command down, option down}' : 'command down'}'`
  await new Promise<void>((resolve) => exec(cmd, () => resolve()))
}

/**
 * Triggers the game's copy and waits until the clipboard contains an item description.
 * Returns null when nothing new arrived within the timeout.
 */
export async function grabItemText(advanced: boolean, timeoutMs = 1500): Promise<string | null> {
  const before = clipboard.readText()
  clipboard.writeText('')
  await sendCopyKeystroke(advanced)

  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const text = clipboard.readText()
    if (text && text.includes('Rarity:')) return text
    await sleep(40)
  }
  // Nothing copied (e.g. hotkey pressed outside the game): restore the old clipboard content.
  if (before) clipboard.writeText(before)
  return before.includes('Rarity:') ? before : null
}
