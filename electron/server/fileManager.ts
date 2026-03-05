import fs from 'fs'
import { dialog, BrowserWindow } from 'electron'
import type { PendingFile } from './types'

const pending = new Map<string, PendingFile>()
let mainWindow: BrowserWindow | null = null

export function init(win: BrowserWindow): void {
  mainWindow = win
}

export async function saveIncomingFile(name: string, tempPath: string): Promise<string> {
  if (!mainWindow) throw new Error('Window not initialized')

  const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: name,
    title: 'Save received file',
  })

  if (canceled || !filePath) {
    // Clean up the temp file the user declined to save
    try { fs.unlinkSync(tempPath) } catch {}
    throw new Error('User cancelled')
  }

  try {
    // Fast path: same volume → atomic rename
    fs.renameSync(tempPath, filePath)
  } catch {
    // Cross-volume (e.g. temp on C:, dest on D:) → copy then delete
    fs.copyFileSync(tempPath, filePath)
    try { fs.unlinkSync(tempPath) } catch {}
  }

  return filePath
}

export function addPending(token: string, filePath: string, name: string): void {
  const size = fs.statSync(filePath).size
  pending.set(token, {
    filePath,
    name,
    size,
    expiresAt: Date.now() + 10 * 60 * 1000,
  })
  setTimeout(() => pending.delete(token), 10 * 60 * 1000)
}

export function getPending(token: string): PendingFile | null {
  const entry = pending.get(token)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    pending.delete(token)
    return null
  }
  return entry
}