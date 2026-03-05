import { app, BrowserWindow, ipcMain, dialog } from 'electron'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import {
  startServer,
  stopServer,
  restartServer,
  getServerInfo,
  getCurrentPin,
  regeneratePin,
  broadcast,
} from './server/index'
import { addPending } from './server/fileManager'

// ── Config persistence ────────────────────────────────────────────────
interface AppConfig { httpPort: number; wsPort: number }

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'lan-transfer-config.json')
}

function loadConfig(): AppConfig {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf-8')
    return JSON.parse(raw) as AppConfig
  } catch {
    return { httpPort: 3333, wsPort: 3334 }
  }
}

function saveConfig(cfg: AppConfig): void {
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf-8')
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.env.APP_ROOT = path.join(__dirname, '..')

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

let win: BrowserWindow | null

function createWindow() {
  win = new BrowserWindow({
    icon: path.join(process.env.VITE_PUBLIC!, 'electron-vite.svg'),
    width: 960,
    height: 680,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
    },
  })

  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', new Date().toLocaleString())
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
    win = null
  }
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

app.on('before-quit', (e) => {
  e.preventDefault()
  stopServer().finally(() => app.exit(0))
})

// ── IPC: get server info ──────────────────────────────────
ipcMain.handle('get-info', () => getServerInfo())

// ── IPC: regenerate PIN ───────────────────────────────────
ipcMain.handle('regenerate-pin', () => {
  const pin = regeneratePin()
  win?.webContents.send('pin:updated', { pin })
  return pin
})

// ── IPC: change ports ─────────────────────────────────────
ipcMain.handle('set-ports', async (_e, { httpPort, wsPort }: { httpPort: number; wsPort: number }) => {
  saveConfig({ httpPort, wsPort })
  if (win) {
    await restartServer(win, (event, data) => { win?.webContents.send(event, data) }, httpPort, wsPort)
    const info = getServerInfo()
    win.webContents.send('server:restarted', info)
    return info
  }
})

// ── IPC: PC → Mobile (pick files, queue them, notify mobile via WS) ──
ipcMain.handle('send-file', async () => {
  if (!win) return []

  const { filePaths, canceled } = await dialog.showOpenDialog(win, {
    title: 'Select files to send to mobile',
    properties: ['openFile', 'multiSelections'],
  })

  if (canceled || filePaths.length === 0) return []

  const info = getServerInfo()

  const queued = filePaths.map((fp) => {
    const token = randomUUID()
    const name = path.basename(fp)
    const size = fs.statSync(fp).size

    addPending(token, fp, name)

    // Push WS message to mobile — mobile will GET /download/:token
    broadcast({
      type: 'incoming-file',
      token,
      name,
      size,
      downloadUrl: `http://${info.ip}:${info.port}/download/${token}`,
    })

    win?.webContents.send('file:queued', { name, size })
    return { token, name, size }
  })

  return queued
})

app.whenReady().then(async () => {
  createWindow()
  if (win) {
    const cfg = loadConfig()
    await startServer(
      win,
      (event, data) => { win?.webContents.send(event, data) },
      cfg.httpPort,
      cfg.wsPort,
    )
  }
})