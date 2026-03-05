export interface ServerInfo {
  ip: string
  port: number
  wsPort: number
  pin: string
}

export interface PendingFile {
  filePath: string
  name: string
  size: number
  expiresAt: number
}

export interface TransferEvent {
  type:
    | 'mobile:connected'
    | 'mobile:disconnected'
    | 'file:incoming'
    | 'file:saved'
    | 'file:queued'
    | 'file:error'
    | 'ws:connected'
    | 'ws:disconnected'
  data: Record<string, unknown>
}

export type EventEmitter = (event: TransferEvent['type'], data: Record<string, unknown>) => void