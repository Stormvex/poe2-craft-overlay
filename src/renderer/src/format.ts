import type { PriceSnapshot } from '@shared/types'

export function fmtEx(value: number, prices?: PriceSnapshot): string {
  if (!Number.isFinite(value)) return '–'
  const div = prices?.divineInExalted ?? 0
  if (div > 0 && Math.abs(value) >= div) return `${(value / div).toFixed(1)} div`
  if (Math.abs(value) >= 10) return `${Math.round(value)} ex`
  if (Math.abs(value) >= 1) return `${value.toFixed(1)} ex`
  return `${value.toFixed(2)} ex`
}

export function fmtAmount(n: number): string {
  return Number.isInteger(n) ? String(n) : `~${n.toFixed(1)}`
}

export function fmtPct(p: number): string {
  if (!Number.isFinite(p)) return '–'
  const v = p * 100
  if (v >= 10) return `${Math.round(v)} %`
  if (v >= 1) return `${v.toFixed(1)} %`
  return `${v.toFixed(2)} %`
}

