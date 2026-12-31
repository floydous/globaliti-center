import { app, BrowserWindow, Menu, Tray, shell, ipcMain, dialog } from 'electron'
import path from 'node:path'
import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createAppUpdater } from './updater.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = 4173
const HOST = '127.0.0.1'
const LOCAL_ORIGIN = `http://${HOST}:${PORT}`
const LOCAL_URL = `${LOCAL_ORIGIN}/`
const OFFLINE_HTML_PATH = path.resolve(__dirname, 'offline.html')
const OFFLINE_HTML_URL = pathToFileURL(OFFLINE_HTML_PATH).href
const APP_ID = 'com.globaliti.center'

// Daftarkan AppUserModelId agar Windows Taskbar Search dan Start Menu mengenalinya
app.setAppUserModelId(APP_ID)

let mainWindow = null
let localServer = null
let serveModule = null
let tray = null
let isQuitting = false
let appUpdater = null
let networkConfig = { mode: 'local', remoteUrl: '' }
let activeAppOrigin = LOCAL_ORIGIN
let lastRemoteError = ''

// Cegah multi-instance kasir berjalan ganda
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show()
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

function getNetworkConfigPath() {
  return path.join(app.getPath('userData'), 'network-config.json')
}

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
    parsed.port = String(PORT)
  }
  return parsed.origin
}

function loadNetworkConfig() {
  try {
    const filePath = getNetworkConfigPath()
    if (!fs.existsSync(filePath)) return { mode: 'local', remoteUrl: '' }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
    const mode = parsed?.mode === 'host' || parsed?.mode === 'client' ? parsed.mode : 'local'
    const remoteUrl = normalizeRemoteUrl(parsed?.remoteUrl || '')
    if (mode === 'client' && !remoteUrl) {
      return { mode: 'local', remoteUrl: '' }
    }
    return { mode, remoteUrl }
  } catch {
    return { mode: 'local', remoteUrl: '' }
  }
}

function saveNetworkConfig(next) {
  networkConfig = {
    mode: next?.mode === 'host' || next?.mode === 'client' ? next.mode : 'local',
    remoteUrl: normalizeRemoteUrl(next?.remoteUrl || ''),
  }
  try {
    const filePath = getNetworkConfigPath()
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(networkConfig, null, 2), 'utf8')
  } catch (err) {
    console.error('Gagal menyimpan konfigurasi jaringan:', err)
  }
  return networkConfig
}

function getIconPath() {
  return process.platform === 'win32' && fs.existsSync(path.resolve(__dirname, '../build/icon.ico'))
    ? path.resolve(__dirname, '../build/icon.ico')
    : path.resolve(__dirname, '../public/globaliti-creative-center-icon.png')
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
      res.on('data', (chunk) => chunks.push(chunk))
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

function checkServerReady(url, maxAttempts = 20, delayMs = 150) {
  return new Promise((resolve) => {
    let attempts = 0
    const tryConnect = () => {
      attempts++
      const req = http.get(url, (res) => {
        res.resume()
        resolve(true)
      })
      req.on('error', () => {
        if (attempts >= maxAttempts) {
          resolve(false)
        } else {
          setTimeout(tryConnect, delayMs)
        }
      })
      req.setTimeout(500, () => {
        req.destroy()
        if (attempts >= maxAttempts) resolve(false)
        else setTimeout(tryConnect, delayMs)
      })
    }
    tryConnect()
  })
}

async function ensureServeModule() {
  if (serveModule) return serveModule
  if (app.isPackaged) {
    const userDataDir = app.getPath('userData')
    if (!process.env.GLOBALITI_DB_FILE) {
      process.env.GLOBALITI_DB_FILE = path.join(userDataDir, 'store.db')
    }
    if (!process.env.GLOBALITI_GROQ_KEY_FILE) {
      process.env.GLOBALITI_GROQ_KEY_FILE = path.join(userDataDir, 'groq-key.txt')
    }
  }
  serveModule = await import('../scripts/serve.mjs')
  return serveModule
}

async function ensureLocalServerRunning() {
  const mod = await ensureServeModule()
  const isAlreadyRunning = await checkServerReady(LOCAL_URL, 2, 100)
  if (!isAlreadyRunning) {
    try {
      localServer = await mod.startServer(PORT, HOST)
    } catch (err) {
      if (err && err.code === 'EADDRINUSE') {
        // Server sudah berjalan di proses lain
      } else {
        console.error('Gagal menjalankan server internal Globaliti:', err)
      }
    }
    const isReady = await checkServerReady(LOCAL_URL, 25, 200)
    if (!isReady) {
      console.warn(`Server lokal belum merespons di ${LOCAL_URL}. Memuat tampilan...`)
    }
  }

  if (networkConfig.mode === 'host') {
    const tsResult = await mod.startTailscaleListener(PORT)
    if (!tsResult.ok) {
      console.warn('Tailscale listener gagal aktif saat startup:', tsResult.error)
    }
    ensureTray()
  }
}

async function stopLocalServer() {
  if (serveModule) {
    try {
      await serveModule.stopAllListeners()
    } catch {}
  }
  if (localServer) {
    const srv = localServer
    localServer = null
    try {
      srv.closeAllConnections?.()
      srv.close()
    } catch {}
  }
}

function updateTrayMenu() {
  if (!tray) return
  const status = serveModule?.getNetworkStatus?.()
  const label = status?.hostEnabled && status?.tailscaleUrl
    ? `Host aktif: ${status.tailscaleUrl}`
    : 'Host Tailscale menunggu koneksi...'
  const menu = Menu.buildFromTemplate([
    { label, enabled: false },
    { type: 'separator' },
    {
      label: 'Buka Aplikasi',
      click: () => {
        if (mainWindow) {
          mainWindow.show()
          if (mainWindow.isMinimized()) mainWindow.restore()
          mainWindow.focus()
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Keluar Sepenuhnya',
      click: () => {
        isQuitting = true
        app.quit()
      },
    },
  ])
  tray.setContextMenu(menu)
  tray.setToolTip(`Globaliti Creative Center - ${label}`)
}

function ensureTray() {
  if (tray) {
    updateTrayMenu()
    return
  }
  try {
    tray = new Tray(getIconPath())
    tray.on('double-click', () => {
      if (mainWindow) {
        mainWindow.show()
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.focus()
      }
    })
    updateTrayMenu()
  } catch (err) {
    console.warn('Gagal membuat ikon system tray:', err)
  }
}

function destroyTray() {
  if (tray) {
    try {
      tray.destroy()
    } catch {}
    tray = null
  }
}

function isOfflineScreenUrl(rawUrl) {
  return typeof rawUrl === 'string' && rawUrl.startsWith(OFFLINE_HTML_URL)
}

function isAppOrigin(rawUrl) {
  if (isOfflineScreenUrl(rawUrl)) return true
  try {
    return new URL(rawUrl).origin === activeAppOrigin
  } catch {
    return false
  }
}

function isLocalFrame(event) {
  const url = event?.senderFrame?.url || ''
  try {
    return new URL(url).origin === LOCAL_ORIGIN
  } catch {
    return false
  }
}

async function loadOfflineScreen(reason = '') {
  if (!mainWindow) return
  lastRemoteError = reason
  await mainWindow.loadFile(OFFLINE_HTML_PATH, {
    query: {
      target: networkConfig.remoteUrl || '',
      reason,
    },
  })
}

async function loadActiveModeUrl() {
  if (!mainWindow) return { ok: false, error: 'Window not ready' }

  if (networkConfig.mode === 'client' && networkConfig.remoteUrl) {
    activeAppOrigin = networkConfig.remoteUrl
    const health = await probeRemoteHealth(networkConfig.remoteUrl)
    if (!health.ok) {
      await loadOfflineScreen(health.error)
      return health
    }
    lastRemoteError = ''
    await mainWindow.loadURL(`${networkConfig.remoteUrl}/`)
    return { ok: true, url: networkConfig.remoteUrl }
  }

  activeAppOrigin = LOCAL_ORIGIN
  await ensureLocalServerRunning()
  await mainWindow.loadURL(LOCAL_URL)
  return { ok: true, url: LOCAL_ORIGIN }
}

function setupShortcuts(win) {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return

    // F11: Layar Penuh (Kiosk/POS)
    if (input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen())
      event.preventDefault()
      return
    }

    // Ctrl+P / Cmd+P: Cetak Nota
    if ((input.control || input.meta) && (input.key === 'p' || input.key === 'P')) {
      win.webContents.print()
      event.preventDefault()
      return
    }

    // F5 / Ctrl+R: Muat Ulang Halaman
    if (input.key === 'F5' || ((input.control || input.meta) && (input.key === 'r' || input.key === 'R'))) {
      win.reload()
      event.preventDefault()
      return
    }

    // F12 / Ctrl+Shift+I: Developer Tools
    if (input.key === 'F12' || ((input.control || input.meta) && input.shift && (input.key === 'i' || input.key === 'I'))) {
      win.webContents.toggleDevTools()
      event.preventDefault()
      return
    }

    // Alt+F4 / Ctrl+Q: Keluar
    if (((input.control || input.meta) && (input.key === 'q' || input.key === 'Q')) || (input.alt && input.key === 'F4')) {
      isQuitting = true
      app.quit()
      event.preventDefault()
      return
    }
  })
}

async function createWindow() {
  networkConfig = loadNetworkConfig()

  if (networkConfig.mode !== 'client') {
    activeAppOrigin = LOCAL_ORIGIN
    await ensureLocalServerRunning()
  } else {
    activeAppOrigin = networkConfig.remoteUrl
  }

  // Hapus menu bar bawaan ("Sistem", "Tampilan") agar tampilan aplikasi bersih dan profesional
  Menu.setApplicationMenu(null)

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 980,
    minHeight: 640,
    title: 'Globaliti Creative Center - SMKS TI Bali Global Denpasar',
    icon: getIconPath(),
    backgroundColor: '#eef1f4',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.resolve(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  setupShortcuts(mainWindow)

  const openSafeExternal = (rawUrl) => {
    try {
      const parsed = new URL(rawUrl)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(parsed.toString())
      }
    } catch {
      // Abaikan URL tidak valid
    }
  }

  // Buka tautan luar (hanya http/https) di browser sistem bawaan OS
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isAppOrigin(url)) {
      openSafeExternal(url)
    }
    return { action: 'deny' }
  })

  // Cegah jendela utama bernavigasi keluar dari origin aplikasi aktif
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAppOrigin(url)) {
      event.preventDefault()
      openSafeExternal(url)
    }
  })

  // Bila Mode Klien gagal memuat halaman (mis. Host A mati saat reload), tampilkan layar rekoneksi
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return
    if (errorCode === -3) return // ERR_ABORTED
    if (networkConfig.mode === 'client' && !isOfflineScreenUrl(validatedURL)) {
      loadOfflineScreen(`Gagal memuat ${networkConfig.remoteUrl}: ${errorDescription || errorCode}`).catch(() => {})
    }
  })

  // Bila Host Tailscale aktif, sembunyikan jendela ke tray saat tombol X diklik
  mainWindow.on('close', (event) => {
    if (!isQuitting && networkConfig.mode === 'host') {
      event.preventDefault()
      ensureTray()
      mainWindow.hide()
    }
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  await loadActiveModeUrl()
}

ipcMain.handle('download-pdf', async (event, options = {}) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) return { success: false, error: 'Window not found' }

  try {
    const rawName = typeof options.filename === 'string' && options.filename.trim()
      ? path.basename(options.filename.trim())
      : `Laporan-Keuangan-${new Date().toISOString().slice(0, 10)}.pdf`
    const defaultFilename = rawName.endsWith('.pdf') ? rawName : `${rawName}.pdf`
    let defaultPath = defaultFilename
    try {
      defaultPath = path.join(app.getPath('downloads'), defaultFilename)
    } catch {
      defaultPath = defaultFilename
    }

    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Simpan Laporan Keuangan (PDF)',
      defaultPath,
      filters: [
        { name: 'Dokumen PDF (*.pdf)', extensions: ['pdf'] },
        { name: 'Semua Berkas (*.*)', extensions: ['*'] },
      ],
    })

    if (canceled || !filePath) {
      return { success: false, canceled: true }
    }

    const pdfBuffer = await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    })

    await fs.promises.writeFile(filePath, pdfBuffer)
    return { success: true, filePath, filename: path.basename(filePath) }
  } catch (err) {
    console.error('Gagal mengekspor PDF:', err)
    return { success: false, error: err.message }
  }
})

ipcMain.handle('network:get-config', async () => {
  const isLocal = networkConfig.mode !== 'client'
  const mod = isLocal ? await ensureServeModule().catch(() => null) : null
  const serverStatus = mod?.getNetworkStatus?.() || null
  return {
    ok: true,
    config: networkConfig,
    serverStatus,
    lastRemoteError,
  }
})

ipcMain.handle('network:set-host-enabled', async (event, enabled) => {
  if (networkConfig.mode === 'client' || !isLocalFrame(event)) {
    return {
      ok: false,
      error: 'Pengaturan Mode Host hanya dapat diubah langsung dari Komputer Utama.',
    }
  }
  const mod = await ensureServeModule()
  if (enabled) {
    const result = await mod.startTailscaleListener(PORT)
    if (!result.ok) {
      return { ok: false, error: result.error, config: networkConfig, serverStatus: result.status }
    }
    saveNetworkConfig({ mode: 'host', remoteUrl: '' })
    ensureTray()
    return { ok: true, config: networkConfig, serverStatus: mod.getNetworkStatus() }
  }

  await mod.stopTailscaleListener()
  saveNetworkConfig({ mode: 'local', remoteUrl: '' })
  destroyTray()
  return { ok: true, config: networkConfig, serverStatus: mod.getNetworkStatus() }
})

ipcMain.handle('network:test-remote', async (event, rawUrl) => {
  if (!isLocalFrame(event)) {
    return { ok: false, error: 'Pengujian koneksi hanya dapat dijalankan dari Komputer Lokal.' }
  }
  return probeRemoteHealth(rawUrl)
})

ipcMain.handle('network:connect-remote', async (event, rawUrl) => {
  if (!isLocalFrame(event)) {
    return { ok: false, error: 'Perpindahan ke Mode Klien hanya dapat dilakukan dari Komputer Lokal.' }
  }
  const health = await probeRemoteHealth(rawUrl)
  if (!health.ok) return health

  destroyTray()
  saveNetworkConfig({ mode: 'client', remoteUrl: health.url })
  activeAppOrigin = health.url
  await stopLocalServer()

  if (mainWindow) {
    await mainWindow.loadURL(`${health.url}/`)
  }
  return { ok: true, config: networkConfig }
})

ipcMain.handle('network:switch-to-local', async (event) => {
  const frameUrl = event?.senderFrame?.url || ''
  if (!isAppOrigin(frameUrl) && !isLocalFrame(event)) {
    return { ok: false, error: 'Permintaan tidak diizinkan.' }
  }
  saveNetworkConfig({ mode: 'local', remoteUrl: '' })
  activeAppOrigin = LOCAL_ORIGIN
  lastRemoteError = ''
  destroyTray()
  await ensureLocalServerRunning()
  if (mainWindow) {
    await mainWindow.loadURL(LOCAL_URL)
  }
  return { ok: true, config: networkConfig }
})

ipcMain.handle('network:retry-remote', async (event) => {
  const frameUrl = event?.senderFrame?.url || ''
  if (!isOfflineScreenUrl(frameUrl)) {
    return { ok: false, error: 'Permintaan tidak diizinkan.' }
  }
  if (networkConfig.mode !== 'client' || !networkConfig.remoteUrl) {
    return { ok: false, error: 'Tidak sedang dalam Mode Klien.' }
  }
  const health = await probeRemoteHealth(networkConfig.remoteUrl)
  if (!health.ok) {
    lastRemoteError = health.error
    return health
  }
  lastRemoteError = ''
  activeAppOrigin = health.url
  if (mainWindow) {
    await mainWindow.loadURL(`${health.url}/`)
  }
  return { ok: true, url: health.url }
})

ipcMain.handle('updater:get-state', (event) => {
  const frameUrl = event?.senderFrame?.url || ''
  if (!isAppOrigin(frameUrl) && !isLocalFrame(event)) {
    return null
  }
  return appUpdater ? appUpdater.getState() : null
})

ipcMain.handle('updater:check', async (event) => {
  const frameUrl = event?.senderFrame?.url || ''
  if (!isAppOrigin(frameUrl) && !isLocalFrame(event)) {
    return { ok: false, error: 'Permintaan tidak diizinkan.' }
  }
  if (!appUpdater) return { ok: false, error: 'Layanan pembaruan belum siap.' }
  const state = await appUpdater.checkForUpdates({ silent: false })
  return { ok: true, state }
})

ipcMain.handle('updater:download-and-install', async (event) => {
  const frameUrl = event?.senderFrame?.url || ''
  if (!isAppOrigin(frameUrl) && !isLocalFrame(event)) {
    return { ok: false, error: 'Permintaan tidak diizinkan.' }
  }
  if (!appUpdater) return { ok: false, error: 'Layanan pembaruan belum siap.' }
  return appUpdater.downloadAndInstall()
})

if (gotLock) {
  app.whenReady().then(async () => {
    appUpdater = createAppUpdater({
      app,
      onStateChange: (nextState) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('updater:state', nextState)
        }
      },
      onBeforeInstall: async () => {
        isQuitting = true
        appUpdater?.stopAutoCheck()
        destroyTray()
        await stopLocalServer().catch(() => {})
      },
    })
    await createWindow()
    appUpdater.startAutoCheck()

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createWindow()
      } else if (mainWindow && !mainWindow.isVisible()) {
        mainWindow.show()
      }
    })
  })
}

app.on('before-quit', () => {
  isQuitting = true
  appUpdater?.stopAutoCheck()
  destroyTray()
  stopLocalServer().catch(() => {})
})

app.on('window-all-closed', () => {
  if (networkConfig.mode === 'host' && !isQuitting) return
  stopLocalServer().catch(() => {})
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
