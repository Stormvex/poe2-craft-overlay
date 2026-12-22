import { useState } from 'react'

/** Opens the pre-filled white-base trade search in the browser (search is created by the main process). */
export function BuyButton({ baseType, ilvl }: { baseType: string; ilvl: number }): JSX.Element {
  const [busy, setBusy] = useState(false)
  const open = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      await window.overlay.openBaseBuyLink(baseType, ilvl)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button className="small buy" disabled={busy} onClick={(e) => void open(e)} title={`Weiße ${baseType} ab ilvl ${ilvl} auf pathofexile.com/trade2 suchen`}>
      {busy ? '…' : 'Kaufen ↗'}
    </button>
  )
}
