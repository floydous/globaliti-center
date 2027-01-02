import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { handleGroqApi, authorize } from './groq-key-store.mjs'
import { handleSqliteApi, performDailyBackup, getStoreRev, closeAllSseStreams } from './sqlite-store.mjs'
import { detectTailscaleInfo, isLoopbackRequest } from './tailscale.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST_DIR = path.resolve(__dirname, '../dist')
const PORT = Number(process.env.PORT) || 4173
// Hanya mesin ini yang bisa membuka aplikasi, kecuali HOST diubah dengan sengaja
// (mis. HOST=0.0.0.0 agar kasir lain di jaringan toko bisa mengakses).
const HOST = process.env.HOST || '127.0.0.1'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
}

// Header keamanan untuk setiap jawaban. Aplikasi hanya memuat sumbernya sendiri dan
// berbicara hanya dengan server ini (Groq dipanggil lewat proxy lokal).
const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

const fileCache = new Map()

function getCachedFile(filePath) {
  const stat = fs.statSync(filePath)
  const cached = fileCache.get(filePath)
  if (cached && cached.mtimeMs === stat.mtimeMs) {
    return cached
  }

  const raw = fs.readFileSync(filePath)
  const ext = path.extname(filePath)
  const isCompressedType = !['.woff', '.woff2', '.png', '.webp', '.jpg', '.jpeg'].includes(ext)

  const gzip = isCompressedType ? zlib.gzipSync(raw, { level: 9 }) : null
  const br = isCompressedType ? zlib.brotliCompressSync(raw, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 6,
    },
  }) : null

  const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`

  const record = {
    mtimeMs: stat.mtimeMs,
    raw,
    gzip,
    br,
    etag,
    contentType: MIME_TYPES[ext] || 'application/octet-stream',
    isHashed: filePath.split(path.sep).includes('assets'),
  }

  fileCache.set(filePath, record)
  return record
}

// Mengubah alamat permintaan menjadi berkas di dalam dist, atau null bila mencoba keluar dari dist.
function resolveStaticPath(urlPath) {
  let decoded
  try {
    decoded = decodeURIComponent(urlPath)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  const filePath = path.resolve(DIST_DIR, `.${path.posix.normalize(`/${decoded}`)}`)
  return filePath === DIST_DIR || filePath.startsWith(DIST_DIR + path.sep) ? filePath : null
}

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', ...headers })
  res.end(body)
}

let tailscaleServer = null
let activeTailscaleIp = ''
let activePort = PORT

function normalizeRemoteUrl(raw) {
  const input = typeof raw === 'string' ? raw.trim() : ''
  if (!input) return ''
  const withScheme = /^https?:\/\//i.test(input) ? input : `http://${input}`
  let parsed
  try {
    parsed = new URL(withScheme)
  } catch {
    return ''
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
  if (parsed.username || parsed.password) return ''
  if (!parsed.port && parsed.protocol === 'http:') {
    parsed.port = String(activePort || PORT)
  }
  return parsed.origin
}

function probeRemoteHealth(rawUrl, timeoutMs = 4000) {
  const origin = normalizeRemoteUrl(rawUrl)
  if (!origin) {
    return Promise.resolve({ ok: false, error: 'Alamat server tidak valid. Contoh: 100.x.y.z:4173' })
  }
  const healthUrl = `${origin}/api/health`
  const client = origin.startsWith('https://') ? https : http

  return new Promise((resolve) => {
    let settled = false
    const done = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    const req = client.get(healthUrl, (res) => {
      const chunks = []
      let total = 0
      res.on('data', (chunk) => {
        total += chunk.length
        if (total > 16 * 1024) {
          req.destroy()
          done({ ok: false, url: origin, error: 'Respons server terlalu besar atau tidak valid.' })
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        if (res.statusCode !== 200) {
          done({ ok: false, url: origin, error: `Server merespons HTTP ${res.statusCode}` })
          return
        }
        try {
          const json = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (json?.ok && json?.app === 'globaliti-center') {
            done({ ok: true, url: origin, rev: json.rev })
          } else {
            done({ ok: false, url: origin, error: 'Alamat tersebut bukan server Globaliti Creative Center.' })
          }
        } catch {
          done({ ok: false, url: origin, error: 'Respons server tidak valid.' })
        }
      })
    })

    req.on('error', (err) => {
      done({
        ok: false,
        url: origin,
        error: `Tidak dapat menghubungi ${origin} (${err.code || err.message}).`,
      })
    })

    req.setTimeout(timeoutMs, () => {
      req.destroy()
      done({
        ok: false,
        url: origin,
        error: `Waktu koneksi habis saat menghubungi ${origin}. Pastikan Tailscale aktif di kedua komputer.`,
      })
    })
  })
}

function readJsonBody(req, maxBytes = 4096) {
  const contentType = String(req.headers['content-type'] || '').toLowerCase()
  if (!contentType.startsWith('application/json')) {
    return Promise.resolve({ ok: false, status: 415, error: 'Content-Type harus application/json' })
  }
  return new Promise((resolve) => {
    const chunks = []
    let total = 0
    let done = false
    req.on('data', (chunk) => {
      if (done) return
      total += chunk.length
      if (total > maxBytes) {
        done = true
        req.pause()
        resolve({ ok: false, status: 413, error: 'Ukuran permintaan terlalu besar' })
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      done = true
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          resolve({ ok: false, status: 400, error: 'Payload JSON harus berupa objek' })
          return
        }
        resolve({ ok: true, body: parsed })
      } catch {
        resolve({ ok: false, status: 400, error: 'JSON tidak valid' })
      }
    })
    req.on('error', () => {
      if (done) return
      done = true
      resolve({ ok: false, status: 400, error: 'Gagal membaca permintaan' })
    })
  })
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

export function getNetworkStatus(req) {
  const ts = detectTailscaleInfo()
  const hostEnabled = Boolean(tailscaleServer && activeTailscaleIp)
  const effectiveIp = activeTailscaleIp || ts.ip
  return {
    ok: true,
    isLocalClient: req ? isLoopbackRequest(req) : true,
    hostEnabled,
    tailscaleInstalled: ts.installed,
    tailscaleRunning: ts.running,
    tailscaleIp: effectiveIp,
    tailscaleIps: ts.ips,
    magicDns: ts.magicDns,
    port: activePort,
    tailscaleUrl: effectiveIp ? `http://${effectiveIp}:${activePort}` : '',
    magicDnsUrl: ts.magicDns ? `http://${ts.magicDns}:${activePort}` : '',
  }
}

export async function handleNetworkApi(req, res, urlPath) {
  if (urlPath === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      app: 'globaliti-center',
      rev: getStoreRev(),
      isLocalClient: isLoopbackRequest(req),
    })
    return true
  }

  if (urlPath === '/api/network/status' && req.method === 'GET') {
    const denied = authorize(req)
    if (denied) {
      sendJson(res, denied.status, { ok: false, error: denied.message })
      return true
    }
    sendJson(res, 200, getNetworkStatus(req))
    return true
  }

  if (urlPath === '/api/network/probe' && req.method === 'POST') {
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      sendJson(res, 403, { ok: false, error: 'Permintaan lintas situs ditolak' })
      return true
    }
    const denied = authorize(req)
    if (denied) {
      sendJson(res, denied.status, { ok: false, error: denied.message })
      return true
    }
    if (!isLoopbackRequest(req)) {
      sendJson(res, 403, { ok: false, error: 'Pemeriksaan alamat hanya tersedia dari komputer lokal.' })
      return true
    }
    const parsed = await readJsonBody(req)
    if (!parsed.ok) {
      sendJson(res, parsed.status, { ok: false, error: parsed.error })
      return true
    }
    const url = typeof parsed.body.url === 'string' ? parsed.body.url : ''
    const result = await probeRemoteHealth(url)
    sendJson(res, 200, result)
    return true
  }

  return false
}

async function handle(req, res) {
  const urlPath = req.url?.split('?')[0] || '/'

  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(key, value)
  }

  if (await handleNetworkApi(req, res, urlPath)) return

  if (await handleSqliteApi(req, res, urlPath)) return
  if (await handleGroqApi(req, res, urlPath)) return

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' })
  }

  let filePath = resolveStaticPath(urlPath)
  if (!filePath) return send(res, 400, 'Bad request')

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html')
  }

  if (!fs.existsSync(filePath)) {
    return send(res, 404, 'Not found')
  }

  const file = getCachedFile(filePath)

  if (req.headers['if-none-match'] === file.etag) {
    res.writeHead(304, SECURITY_HEADERS)
    return res.end()
  }

  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': file.contentType,
    'ETag': file.etag,
    'Vary': 'Accept-Encoding',
    'Cache-Control': file.isHashed
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  }

  const accept = req.headers['accept-encoding'] || ''
  let body = file.raw

  if (file.br && accept.includes('br')) {
    headers['Content-Encoding'] = 'br'
    body = file.br
  } else if (file.gzip && accept.includes('gzip')) {
    headers['Content-Encoding'] = 'gzip'
    body = file.gzip
  }

  headers['Content-Length'] = body.length
  res.writeHead(200, headers)
  res.end(req.method === 'HEAD' ? undefined : body)
}

export function startServer(port = PORT, host = HOST) {
  activePort = port
  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.end()
      else send(res, 500, 'Internal server error')
    })
  })

  return new Promise((resolve, reject) => {
    server.on('error', reject)
    server.listen(port, host, () => {
      const bound = server.address()
      if (bound && typeof bound === 'object' && typeof bound.port === 'number') {
        activePort = bound.port
      }
      try {
        performDailyBackup()
      } catch {}
      resolve(server)
    })
  })
}

export async function startTailscaleListener(port = activePort) {
  const ts = detectTailscaleInfo()
  if (!ts.ip) {
    return {
      ok: false,
      error: ts.installed
        ? 'Tailscale terpasang tetapi belum terhubung. Aktifkan Tailscale terlebih dahulu.'
        : 'Tailscale belum terdeteksi di komputer ini.',
      status: getNetworkStatus(),
    }
  }
  if (tailscaleServer && activeTailscaleIp === ts.ip && activePort === port) {
    return { ok: true, ip: activeTailscaleIp, port, status: getNetworkStatus() }
  }
  await stopTailscaleListener()
  activePort = port
  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (res.headersSent) res.end()
      else send(res, 500, 'Internal server error')
    })
  })
  return new Promise((resolve) => {
    server.on('error', (err) => {
      tailscaleServer = null
      activeTailscaleIp = ''
      resolve({
        ok: false,
        error: `Gagal membuka akses Tailscale di ${ts.ip}:${port} (${err.code || err.message})`,
        status: getNetworkStatus(),
      })
    })
    server.listen(port, ts.ip, () => {
      tailscaleServer = server
      activeTailscaleIp = ts.ip
      resolve({ ok: true, ip: ts.ip, port, status: getNetworkStatus() })
    })
  })
}

export function stopTailscaleListener() {
  return new Promise((resolve) => {
    if (!tailscaleServer) {
      activeTailscaleIp = ''
      resolve({ ok: true })
      return
    }
    const srv = tailscaleServer
    tailscaleServer = null
    activeTailscaleIp = ''
    try {
      srv.close(() => resolve({ ok: true }))
      srv.closeAllConnections?.()
    } catch {
      resolve({ ok: true })
    }
  })
}

export function stopAllListeners() {
  closeAllSseStreams()
  return stopTailscaleListener()
}

// Pemeriksaan berkala cadangan harian setiap jam (untuk server yang berjalan terus-menerus)
setInterval(() => {
  try {
    performDailyBackup()
  } catch {}
}, 60 * 60 * 1000).unref()

const isDirectRun = process.argv[1] && (
  process.argv[1].endsWith('serve.mjs') ||
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
)

if (isDirectRun) {
  startServer(PORT, HOST).then(() => {
    console.log(`Globaliti server berjalan di http://${HOST}:${PORT}/`)
  }).catch((err) => {
    console.error('Gagal menjalankan server:', err)
    process.exit(1)
  })
}
