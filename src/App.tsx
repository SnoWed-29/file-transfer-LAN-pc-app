import { useState, useEffect } from 'react'
import type { ServerInfo } from '../electron/server/types'

type HistoryDirection = 'received' | 'sent'
type HistoryStatus    = 'done' | 'error'

interface HistoryEntry {
  id: number
  name: string
  size: number
  direction: HistoryDirection
  status: HistoryStatus
  time: string
}

function fmt(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function App() {
  const [info,      setInfo]      = useState<ServerInfo | null>(null)
  const [mobileIp,  setMobileIp]  = useState<string | null>(null)
  const [history,   setHistory]   = useState<HistoryEntry[]>([])
  const [showPorts, setShowPorts] = useState(false)
  const [httpInput, setHttpInput] = useState('3333')
  const [portsMsg,  setPortsMsg]  = useState('')

  const pushHistory = (entry: Omit<HistoryEntry, 'id' | 'time'>) =>
    setHistory(prev => [
      { ...entry, id: Date.now(), time: new Date().toLocaleTimeString() },
      ...prev.slice(0, 99),
    ])

  useEffect(() => {
    window.ipcRenderer.invoke('get-info').then((i: ServerInfo) => {
      setInfo(i)
      setHttpInput(String(i.port))
    })

    const handlers: [string, (data: Record<string, unknown>) => void][] = [
      ['mobile:connected',    (d) => setMobileIp(d.ip as string)],
      ['mobile:disconnected', ()  => setMobileIp(null)],
      ['file:saved',          (d) => pushHistory({ name: d.name as string, size: d.size as number, direction: 'received', status: 'done' })],
      ['file:error',          (d) => pushHistory({ name: (d.name as string ?? '?'), size: 0, direction: 'received', status: 'error' })],
      ['file:queued',         (d) => pushHistory({ name: d.name as string, size: d.size as number, direction: 'sent', status: 'done' })],
      ['pin:updated',         (d) => setInfo(prev => prev ? { ...prev, pin: d.pin as string } : prev)],
      ['server:restarted',    (d) => {
        const s = d as unknown as ServerInfo
        setInfo(s)
        setHttpInput(String(s.port))
        setPortsMsg('Restarted ✓')
      }],
    ]

    handlers.forEach(([ch, fn]) => {
      window.ipcRenderer.on(ch, (_e: unknown, data: Record<string, unknown>) => fn(data))
    })

    return () => {
      handlers.forEach(([ch]) => window.ipcRenderer.off(ch, () => {}))
    }
  }, [])

  async function handleRegeneratePin() {
    await window.ipcRenderer.invoke('regenerate-pin')
  }

  async function handleSendFile() {
    await window.ipcRenderer.invoke('send-file')
  }

  async function handleApplyPorts() {
    const httpPort = parseInt(httpInput, 10)
    if (isNaN(httpPort) || httpPort < 1024 || httpPort > 65534) {
      setPortsMsg('Invalid port (1024–65534)'); return
    }
    setPortsMsg('Restarting...')
    await window.ipcRenderer.invoke('set-ports', { httpPort, wsPort: httpPort + 1 })
  }

  const pin = info?.pin ?? '------'

  return (
    <div style={S.root}>
      {/* Header */}
      <div style={S.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={S.logo}>⬡</span>
          <span style={S.appName}>LAN TRANSFER</span>
        </div>
        {info && (
          <div style={S.headerInfo}>
            <span style={S.ipText}>{info.ip}:{info.port}</span>
            <span style={{ ...S.mobDot, background: mobileIp ? '#10b981' : '#374151' }} />
            <span style={S.mobLabel}>{mobileIp ?? 'No device'}</span>
          </div>
        )}
      </div>

      {/* Body */}
      <div style={S.body}>
        {/* Left column */}
        <div style={S.left}>
          {/* PIN card */}
          <div style={S.card}>
            <div style={S.cardLabel}>SECURITY PIN</div>
            <div style={S.pinDisplay}>{pin}</div>
            <p style={S.cardHint}>
              Enter this code in the mobile app to connect.
              Generate a new one after every session.
            </p>
            <button style={S.btnPurple} onClick={handleRegeneratePin}>
              ↻ Regenerate PIN
            </button>
          </div>

          {/* Send file card */}
          <div style={S.card}>
            <div style={S.cardLabel}>SEND TO MOBILE</div>
            <p style={S.cardHint}>
              {mobileIp ? `Connected: ${mobileIp}` : 'Waiting for a mobile device to connect...'}
            </p>
            <button
              style={{ ...S.btnGreen, ...(mobileIp ? {} : S.btnDisabled) }}
              onClick={handleSendFile}
              disabled={!mobileIp}
            >
              ▲ Choose Files to Send
            </button>
          </div>

          {/* Settings card */}
          <div style={S.card}>
            <button
              style={S.collapseBtn}
              onClick={() => { setShowPorts(p => !p); setPortsMsg('') }}
            >
              ⚙ Settings {showPorts ? '▲' : '▼'}
            </button>
            {showPorts && (
              <div style={{ marginTop: 12 }}>
                <div style={S.cardLabel}>HTTP PORT (WS = port + 1)</div>
                <input
                  style={S.portInput}
                  value={httpInput}
                  onChange={e => setHttpInput(e.target.value)}
                  type="number"
                  min={1024}
                  max={65534}
                />
                <button style={{ ...S.btnPurple, marginTop: 10 }} onClick={handleApplyPorts}>
                  Apply &amp; Restart Server
                </button>
                {portsMsg && <div style={S.portsMsg}>{portsMsg}</div>}
              </div>
            )}
          </div>
        </div>

        {/* Right column */}
        <div style={S.right}>
          <div style={{ ...S.card, flex: 1 }}>
            <div style={S.cardLabel}>TRANSFER HISTORY</div>
            {history.length === 0 ? (
              <div style={S.emptyHistory}>
                <div style={S.emptyIcon}>⬡</div>
                <div>No transfers yet</div>
              </div>
            ) : (
              <div style={S.historyList}>
                {history.map(h => (
                  <div key={h.id} style={S.historyItem}>
                    <span style={{
                      ...S.dirBadge,
                      color: h.status === 'error' ? '#ef4444' : h.direction === 'received' ? '#10b981' : '#a78bfa',
                    }}>
                      {h.status === 'error' ? '✗' : h.direction === 'received' ? '▼' : '▲'}
                    </span>
                    <span style={S.histName}>{h.name}</span>
                    <span style={S.histSize}>{h.size > 0 ? fmt(h.size) : ''}</span>
                    <span style={S.histTime}>{h.time}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

const S: Record<string, React.CSSProperties> = {
  root:        { minHeight: '100vh', background: '#0f0f13', color: '#e2e8f0', fontFamily: 'system-ui, sans-serif', display: 'flex', flexDirection: 'column' },
  header:      { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 28px', borderBottom: '1px solid #1e1e2e', background: '#0f0f13' },
  logo:        { color: '#7c3aed', fontSize: 22, marginRight: 8 },
  appName:     { fontSize: 12, letterSpacing: 6, color: '#4b5563', fontFamily: 'monospace' },
  headerInfo:  { display: 'flex', alignItems: 'center', gap: 10 },
  ipText:      { fontFamily: 'monospace', fontSize: 13, color: '#6b7280' },
  mobDot:      { width: 8, height: 8, borderRadius: '50%', display: 'inline-block' },
  mobLabel:    { fontSize: 13, color: '#6b7280' },
  body:        { display: 'flex', flex: 1, gap: 20, padding: 24, alignItems: 'flex-start' },
  left:        { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 280, maxWidth: 320 },
  right:       { flex: 1, display: 'flex', flexDirection: 'column' },
  card:        { background: '#16161d', borderRadius: 16, padding: 22, border: '1px solid #2a2a3e' },
  cardLabel:   { fontSize: 10, letterSpacing: 2, color: '#4b5563', marginBottom: 12, fontFamily: 'monospace' },
  cardHint:    { fontSize: 12, color: '#6b7280', lineHeight: 1.6, margin: '0 0 14px 0' },
  pinDisplay:  { fontSize: 48, fontWeight: 700, letterSpacing: 10, fontFamily: 'monospace', color: '#e2e8f0', margin: '8px 0' },
  btnPurple:   { background: '#7c3aed', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 18px', cursor: 'pointer', fontSize: 14, fontWeight: 600, width: '100%' },
  btnGreen:    { background: '#059669', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 18px', cursor: 'pointer', fontSize: 14, fontWeight: 600, width: '100%' },
  btnDisabled: { opacity: 0.4, cursor: 'not-allowed' },
  collapseBtn: { background: 'none', border: 'none', color: '#a78bfa', cursor: 'pointer', fontSize: 14, padding: 0, width: '100%', textAlign: 'left' },
  portInput:   { background: '#0f0f13', border: '1px solid #2a2a3e', borderRadius: 8, padding: '8px 12px', color: '#e2e8f0', fontFamily: 'monospace', fontSize: 16, width: '100%', boxSizing: 'border-box' },
  portsMsg:    { marginTop: 8, fontSize: 12, color: '#10b981' },
  emptyHistory:{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '40px 0', color: '#374151' },
  emptyIcon:   { fontSize: 36, color: '#2a2a3e' },
  historyList: { display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 420, overflowY: 'auto' },
  historyItem: { display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', borderBottom: '1px solid #1e1e2e' },
  dirBadge:    { width: 20, textAlign: 'center', fontWeight: 700, flexShrink: 0 },
  histName:    { flex: 1, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  histSize:    { fontSize: 11, color: '#4b5563', flexShrink: 0 },
  histTime:    { fontSize: 11, color: '#374151', flexShrink: 0, fontFamily: 'monospace' },
}
