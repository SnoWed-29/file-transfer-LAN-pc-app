/// <reference types="vite/client" />

interface Window {
  // Your existing preload exposes this
  ipcRenderer: {
    on(channel: string, listener: (event: Electron.IpcRendererEvent, ...args: any[]) => void): Electron.IpcRenderer
    off(channel: string, ...args: any[]): Electron.IpcRenderer
    send(channel: string, ...args: any[]): void
    invoke(channel: string, ...args: any[]): Promise<any>
  }
}