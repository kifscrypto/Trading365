import { contextBridge, ipcRenderer } from 'electron'
import type { AppState, T365Api, UpdateInfo, UpdateStatus } from '../shared/types'

const api: T365Api = {
  getPartners: () => ipcRenderer.invoke('partners:get'),
  getState: () => ipcRenderer.invoke('state:get'),
  refresh: () => ipcRenderer.invoke('state:refresh'),
  getSiteSignal: (source, sourceId, side) => ipcRenderer.invoke('site:signal', source, sourceId, side),
  toggleWatchlist: symbol => ipcRenderer.invoke('watchlist:toggle', symbol),
  toggleAlert: signalId => ipcRenderer.invoke('alert:toggle', signalId),
  importCalendar: () => ipcRenderer.invoke('calendar:import'),
  activateLicense: key => ipcRenderer.invoke('license:activate', key),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  openExternal: url => ipcRenderer.invoke('external:open', url),
  openPartner: partnerId => ipcRenderer.invoke('partner:open', partnerId),
  openBanner: bannerId => ipcRenderer.invoke('banner:open', bannerId),
  getUpdate: () => ipcRenderer.invoke('update:get'),
  openUpdate: () => ipcRenderer.invoke('update:open'),
  onUpdate: callback => {
    const listener = (_event: Electron.IpcRendererEvent, info: UpdateInfo | null) => callback(info)
    ipcRenderer.on('update', listener)
    return () => { ipcRenderer.removeListener('update', listener) }
  },
  installUpdate: () => ipcRenderer.invoke('update:install'),
  getUpdateStatus: () => ipcRenderer.invoke('update:status:get'),
  onUpdateStatus: callback => {
    const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => callback(status)
    ipcRenderer.on('update:status', listener)
    return () => { ipcRenderer.removeListener('update:status', listener) }
  },
  onState: callback => {
    const listener = (_event: Electron.IpcRendererEvent, state: AppState) => callback(state)
    ipcRenderer.on('state', listener)
    return () => { ipcRenderer.removeListener('state', listener) }
  },
}

contextBridge.exposeInMainWorld('t365', api)
