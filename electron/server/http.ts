import os from 'os'
import express, { Request, Response } from 'express'
import cors from 'cors'
import multer from 'multer'
import fs from 'fs'
import * as fileManager from './fileManager'
import type { EventEmitter } from './types'

// Stream directly to a temp file — never buffers the whole file in RAM
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) =>
      cb(null, `lantransfer-${Date.now()}-${file.originalname}`),
  }),
  limits: { fileSize: 4 * 1024 * 1024 * 1024 }, // 4 GB
})

// getPin is a function reference so PIN regeneration takes effect immediately
export function createApp(emit: EventEmitter, getPin: () => string) {
  const app = express()
  app.use(cors())
  app.use(express.json())

  // ── Health check ─────────────────────────────────────────
  app.get('/ping', (_req: Request, res: Response) => {
    res.json({ ok: true, time: Date.now() })
  })

  // ── Mobile registers itself (PIN validated here) ──────────
  app.post('/connect', (req: Request, res: Response) => {
    const { pin } = req.body as { pin?: string }

    if (!pin || pin !== getPin()) {
      return res.status(401).json({ error: 'Invalid PIN — check the code shown on the PC app.' })
    }

    const ip = req.socket.remoteAddress?.replace('::ffff:', '') ?? 'unknown'
    emit('mobile:connected', { ip })
    res.json({ ok: true, serverName: os.hostname() })
  })

  // ── Mobile → PC (upload) ─────────────────────────────────
  app.post('/upload', upload.single('file'), async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ error: 'No file' })

    const { originalname, path: tempPath, size } = req.file
    emit('file:incoming', { name: originalname, size })

    try {
      const savedPath = await fileManager.saveIncomingFile(originalname, tempPath)
      emit('file:saved', { name: originalname, path: savedPath, size })
      res.json({ ok: true, savedPath })
    } catch (err: any) {
      try { fs.unlinkSync(tempPath) } catch {}
      emit('file:error', { name: originalname, error: err.message })
      res.status(500).json({ error: err.message })
    }
  })

  // ── PC → Mobile (download) ───────────────────────────────
  app.get('/download/:token', (req: Request, res: Response) => {
    const file = fileManager.getPending(req.params.token as string)
    if (!file) return res.status(404).json({ error: 'File not found or expired' })

    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.name)}"`)
    res.setHeader('Content-Length', file.size)
    res.setHeader('Content-Type', 'application/octet-stream')
    fs.createReadStream(file.filePath).pipe(res)
  })

  return app
}
