import http from 'node:http'
import os from 'node:os'
import { BrowserWindow } from 'electron'
import { Bonjour } from 'bonjour-service'
import { init as initFileManager } from './fileManager'
import { createApp } from './http'
import { startWebSocket, stopWebSocket, broadcast, getClientCount } from './websocket'
import type { EventEmitter, ServerInfo } from './types'

export { broadcast, getClientCount }

// ── Dynamic port config ─────────────────────────────────────────────
let HTTP_PORT = 3333
let WS_PORT   = 3334

// ── Security PIN ────────────────────────────────────────────────────
let _pin = _generatePin()

function _generatePin(): string {
  return Math.floor(100000 + Math.random() * 900000).toString()
}

export function getCurrentPin(): string { return _pin }

export function regeneratePin(): string {
  _pin = _generatePin()
  return _pin
}

// ── Network helpers ─────────────────────────────────────────────────
export function getLocalIP(): string {
  const interfaces = os.networkInterfaces()
  const candidates: string[] = []

  for (const name of Object.keys(interfaces)) {
    const iface = interfaces[name]
    if (!iface) continue

    const nameLower = name.toLowerCase()
    if (
      nameLower.includes('vpn') ||
      nameLower.includes('virtual') ||
      nameLower.includes('vethernet') ||
      nameLower.includes('docker') ||
      nameLower.includes('wsl') ||
      nameLower.includes('loopback') ||
      nameLower.includes('vmware') ||
      nameLower.includes('virtualbox')
    ) continue

    for (const entry of iface) {
      if (entry.family !== 'IPv4' || entry.internal) continue
      if (entry.address.startsWith('192.168.')) return entry.address
      candidates.push(entry.address)
    }
  }

  return candidates[0] ?? '127.0.0.1'
}

export function getServerInfo(): ServerInfo {
  return { ip: getLocalIP(), port: HTTP_PORT, wsPort: WS_PORT, pin: _pin }
}

// ── Server lifecycle ────────────────────────────────────────────────
let serverInstance: http.Server | null = null
let bonjour: Bonjour | null = null

export async function startServer(
  win: BrowserWindow,
  emit: EventEmitter,
  httpPort = 3333,
  wsPort   = 3334,
): Promise<void> {
  HTTP_PORT = httpPort
  WS_PORT   = wsPort

  initFileManager(win)
  const expressApp = createApp(emit, getCurrentPin)
  startWebSocket(WS_PORT, emit)

  await new Promise<void>((resolve) => {
    serverInstance = http.createServer(expressApp).listen(HTTP_PORT, '0.0.0.0', () => {
      console.log(`[HTTP] http://${getLocalIP()}:${HTTP_PORT}`)
      bonjour = new Bonjour()
      bonjour.publish({
        name: 'LAN Transfer PC',
        type: 'http',
        port: HTTP_PORT,
        txt: { wsPort: String(WS_PORT), version: '1.0' },
      })
      console.log('[Bonjour] Service advertised on LAN')
      resolve()
    })
  })
}

export async function stopServer(): Promise<void> {
  stopWebSocket()
  bonjour?.unpublishAll()
  bonjour?.destroy()
  bonjour = null

  await new Promise<void>((resolve) => {
    if (serverInstance) {
      serverInstance.close(() => resolve())
      serverInstance = null
    } else {
      resolve()
    }
  })
}

export async function restartServer(
  win: BrowserWindow,
  emit: EventEmitter,
  httpPort: number,
  wsPort: number,
): Promise<void> {
  await stopServer()
  await startServer(win, emit, httpPort, wsPort)
}
