import { contextBridge, ipcRenderer } from 'electron'
import type { Analysis, PriceSnapshot, Settings } from '@shared/types'
import type { CraftSession } from '@shared/session/craftSession'
import type { BaseFinderResult } from '@shared/planner/baseFinder'

export type OverlayView = 'home' | 'bases'

const api = {
  getSettings: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
  setSettings: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:set', patch),
  getPrices: (force?: boolean): Promise<PriceSnapshot> => ipcRenderer.invoke('prices:get', force),
  reloadPrices: (): Promise<PriceSnapshot> => ipcRenderer.invoke('prices:reload'),
  getLeagues: (): Promise<string[]> => ipcRenderer.invoke('leagues:get'),
  analyzeText: (text: string): Promise<Analysis | null> => ipcRenderer.invoke('analyze:text', text),
  hide: (): void => ipcRenderer.send('overlay:hide'),
  getSession: (): Promise<CraftSession | null> => ipcRenderer.invoke('session:get'),
  startSession: (analysis: Analysis, planId: string): Promise<CraftSession> => ipcRenderer.invoke('session:start', analysis, planId),
  stopSession: (): Promise<CraftSession | null> => ipcRenderer.invoke('session:stop'),
  addSessionCost: (currency: string, amount: number): Promise<CraftSession | null> => ipcRenderer.invoke('session:addCost', currency, amount),
  getBaseFinder: (): Promise<BaseFinderResult | null> => ipcRenderer.invoke('basefinder:get'),
  runBaseFinder: (opts: { ilvl: number; force?: boolean }): Promise<BaseFinderResult> => ipcRenderer.invoke('basefinder:run', opts),
  analyzeBase: (baseType: string, ilvl: number): Promise<Analysis | null> => ipcRenderer.invoke('basefinder:analyze', baseType, ilvl),
  openBaseBuyLink: (baseType: string, ilvl: number): Promise<string> => ipcRenderer.invoke('basefinder:buy', baseType, ilvl),
  onBaseFinder: (cb: (r: BaseFinderResult) => void): (() => void) => {
    const h = (_: unknown, r: BaseFinderResult): void => cb(r)
    ipcRenderer.on('basefinder:update', h)
    return () => ipcRenderer.removeListener('basefinder:update', h)
  },
  onNavigate: (cb: (view: OverlayView) => void): (() => void) => {
    const h = (_: unknown, v: OverlayView): void => cb(v)
    ipcRenderer.on('overlay:navigate', h)
    return () => ipcRenderer.removeListener('overlay:navigate', h)
  },
  onLoading: (cb: () => void): (() => void) => {
    const h = (): void => cb()
    ipcRenderer.on('overlay:loading', h)
    return () => ipcRenderer.removeListener('overlay:loading', h)
  },
  onAnalysis: (cb: (a: Analysis) => void): (() => void) => {
    const h = (_: unknown, a: Analysis): void => cb(a)
    ipcRenderer.on('overlay:analysis', h)
    return () => ipcRenderer.removeListener('overlay:analysis', h)
  },
  onError: (cb: (msg: string) => void): (() => void) => {
    const h = (_: unknown, m: string): void => cb(m)
    ipcRenderer.on('overlay:error', h)
    return () => ipcRenderer.removeListener('overlay:error', h)
  }
}

export type OverlayApi = typeof api

contextBridge.exposeInMainWorld('overlay', api)
