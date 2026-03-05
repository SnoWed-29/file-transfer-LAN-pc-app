import { WebSocketServer, WebSocket } from 'ws'
import type { EventEmitter } from './types'

let wss: WebSocketServer | null = null
const clients = new Set<WebSocket>()

export function startWebSocket(port: number, emit: EventEmitter): void {
  wss = new WebSocketServer({ port })

  wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress?.replace('::ffff:', '') ?? 'unknown'
    clients.add(ws)
    emit('ws:connected', { ip })

    ws.on('close', () => {
      clients.delete(ws)
      emit('ws:disconnected', { ip })
    })

    ws.on('error', (err) => {
      console.error('[WS] error:', err.message)
    })

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString())
        console.log('[WS] message from mobile:', msg)
      } catch {}
    })
  })

  console.log(`[WS] Listening on port ${port}`)
}

export function stopWebSocket(): void {
  if (wss) {
    clients.forEach((ws) => ws.terminate())
    clients.clear()
    wss.close()
    wss = null
  }
}

export function broadcast(payload: Record<string, unknown>): void {
  const msg = JSON.stringify(payload)
  clients.forEach((ws) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(msg)
  })
}

export function getClientCount(): number {
  return clients.size
}