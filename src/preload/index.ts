import { contextBridge, ipcRenderer } from 'electron'
import type { Analysis, PriceSnapshot, Settings } from '@shared/types'
import type { CraftSession } from '@shared/session/craftSession'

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
