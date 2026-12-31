import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export const REPO_OWNER = 'floydous'
export const REPO_NAME = 'globaliti-center'
export const RELEASES_API_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases?per_page=10`
const ALLOWED_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
])
const MAX_REDIRECTS = 5
const CHECK_TIMEOUT_MS = 15_000
const DOWNLOAD_IDLE_TIMEOUT_MS = 60_000
const MIN_INSTALLER_BYTES = 1024 * 1024
const MAX_INSTALLER_BYTES = 500 * 1024 * 1024
const CHECK_INTERVAL_MS = 30 * 60 * 1000
const STARTUP_CHECK_DELAY_MS = 5_000
const USER_AGENT = `${REPO_NAME}-updater`

export function isAllowedUpdateUrl(rawUrl) {
  let parsed
  try {
    parsed = new URL(String(rawUrl || ''))
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false
  return ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())
}

export function extractCommitSha(body, targetCommitish = '') {
  const markerMatch = String(body || '').match(/<!--\s*commit:([0-9a-f]{40})\s*-->/i)
  if (markerMatch) return markerMatch[1].toLowerCase()
  const target = String(targetCommitish || '').trim()
  if (/^[0-9a-f]{40}$/i.test(target)) return target.toLowerCase()
  return ''
}

export function parseSha256Digest(raw) {
  const match = String(raw || '').trim().match(/^sha256:([0-9a-f]{64})$/i)
  return match ? match[1].toLowerCase() : null
}

export function sanitizeInstallerName(rawName) {
  const base = path.basename(String(rawName || '')).replace(/[^a-zA-Z0-9._ -]/g, '_')
  if (!base || !/\.exe$/i.test(base)) return 'globaliti-center-setup.exe'
  return base.slice(0, 120)
}

export function selectLatestRelease(releases) {
  if (!Array.isArray(releases)) return null
  const candidates = []

  for (const rel of releases) {
    if (!rel || rel.draft) continue
    const assets = Array.isArray(rel.assets) ? rel.assets : []
    const exeAsset = assets.find((asset) => {
      if (!asset || typeof asset.name !== 'string') return false
      return /\.exe$/i.test(asset.name) && isAllowedUpdateUrl(asset.browser_download_url)
    })
    if (!exeAsset) continue

    const updatedAt = String(exeAsset.updated_at || rel.published_at || rel.created_at || '')
    const timestamp = Date.parse(updatedAt) || 0
    const commitSha = extractCommitSha(rel.body, rel.target_commitish)
    const digest = parseSha256Digest(exeAsset.digest)
    const label = rel.tag_name === 'latest-build' && commitSha
      ? commitSha.slice(0, 7)
      : String(rel.tag_name || rel.name || 'terbaru')

    candidates.push({
      tagName: String(rel.tag_name || ''),
      name: String(rel.name || rel.tag_name || ''),
      label,
      prerelease: Boolean(rel.prerelease),
      commitSha,
      shortSha: commitSha ? commitSha.slice(0, 7) : '',
      updatedAt,
      timestamp,
      assetName: sanitizeInstallerName(exeAsset.name),
      downloadUrl: String(exeAsset.browser_download_url),
      size: Number.isFinite(Number(exeAsset.size)) ? Number(exeAsset.size) : 0,
      digest,
      htmlUrl: isAllowedUpdateUrl(rel.html_url) ? String(rel.html_url) : '',
    })
  }

  if (candidates.length === 0) return null
  candidates.sort((a, b) => {
    if (b.timestamp !== a.timestamp) return b.timestamp - a.timestamp
    if (a.prerelease !== b.prerelease) return a.prerelease ? 1 : -1
    return 0
  })
  return candidates[0]
}

export function evaluateUpdateAvailability({ isPackaged, localBuildInfo, installedRecord, release }) {
  if (!isPackaged) return { available: false, reason: 'dev' }
  if (!release) return { available: false, reason: 'no-release' }

  const localSha = String(localBuildInfo?.commitSha || '').trim().toLowerCase()
  if (localSha) {
    if (release.commitSha) {
      return {
        available: release.commitSha !== localSha,
        reason: release.commitSha !== localSha ? 'new-commit' : 'same-commit',
      }
    }
    const localBuiltTs = Date.parse(String(localBuildInfo?.builtAt || '')) || 0
    return {
      available: release.timestamp > localBuiltTs,
      reason: release.timestamp > localBuiltTs ? 'newer-timestamp' : 'not-newer',
    }
  }

  if (installedRecord?.digest && release.digest) {
    return {
      available: release.digest !== installedRecord.digest,
      reason: release.digest !== installedRecord.digest ? 'new-digest' : 'same-digest',
    }
  }
  if (installedRecord?.commitSha && release.commitSha) {
    return {
      available: release.commitSha !== installedRecord.commitSha,
      reason: release.commitSha !== installedRecord.commitSha ? 'new-commit' : 'same-commit',
    }
  }
  if (installedRecord?.updatedAt && release.updatedAt) {
    const installedTs = Date.parse(String(installedRecord.updatedAt)) || 0
    return {
      available: release.timestamp > installedTs,
      reason: release.timestamp > installedTs ? 'newer-timestamp' : 'not-newer',
    }
  }
  return { available: true, reason: 'untracked-local-build' }
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function requestHttpsGet(url, { headers = {}, timeoutMs = CHECK_TIMEOUT_MS, redirectsLeft = MAX_REDIRECTS } = {}) {
  return new Promise((resolve, reject) => {
    if (!isAllowedUpdateUrl(url)) {
      reject(new Error('Alamat pembaruan tidak diizinkan.'))
      return
    }
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': USER_AGENT,
          ...headers,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume()
          if (redirectsLeft <= 0) {
            reject(new Error('Terlalu banyak pengalihan saat mengunduh pembaruan.'))
            return
          }
          const nextUrl = new URL(res.headers.location, url).toString()
          requestHttpsGet(nextUrl, { headers, timeoutMs, redirectsLeft: redirectsLeft - 1 })
            .then(resolve, reject)
          return
        }
        resolve(res)
      },
    )
    req.on('timeout', () => {
      req.destroy(new Error('Koneksi ke server pembaruan habis waktu.'))
    })
    req.on('error', reject)
  })
}

async function fetchReleasesJson() {
  const res = await requestHttpsGet(RELEASES_API_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    timeoutMs: CHECK_TIMEOUT_MS,
  })
  const status = res.statusCode || 0
  const chunks = []
  let totalBytes = 0
  const maxJsonBytes = 5 * 1024 * 1024

  await new Promise((resolve, reject) => {
    res.on('data', (chunk) => {
      totalBytes += chunk.length
      if (totalBytes > maxJsonBytes) {
        res.destroy(new Error('Respons daftar rilis terlalu besar.'))
        return
      }
      chunks.push(chunk)
    })
    res.on('end', resolve)
    res.on('error', reject)
  })

  if (status < 200 || status >= 300) {
    throw new Error(`Gagal memeriksa rilis terbaru (HTTP ${status}).`)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

function downloadFileWithDigest(url, destPath, { expectedSize = 0, expectedSha256 = null, onProgress }) {
  return new Promise((resolve, reject) => {
    requestHttpsGet(url, { timeoutMs: DOWNLOAD_IDLE_TIMEOUT_MS })
      .then((res) => {
        const status = res.statusCode || 0
        if (status < 200 || status >= 300) {
          res.resume()
          reject(new Error(`Gagal mengunduh file pembaruan (HTTP ${status}).`))
          return
        }
        const headerLength = Number(res.headers['content-length'] || 0)
        const totalBytes = expectedSize > 0 ? expectedSize : (Number.isFinite(headerLength) ? headerLength : 0)
        if (totalBytes > MAX_INSTALLER_BYTES) {
          res.resume()
          reject(new Error('Ukuran file pembaruan melebihi batas aman.'))
          return
        }

        const hash = crypto.createHash('sha256')
        const out = fs.createWriteStream(destPath)
        let downloadedBytes = 0
        let lastEmitAt = 0
        let lastPercent = -1
        let settled = false

        const fail = (err) => {
          if (settled) return
          settled = true
          res.destroy()
          out.destroy()
          try {
            if (fs.existsSync(destPath)) fs.unlinkSync(destPath)
          } catch {
            // Abaikan kegagalan hapus file sementara
          }
          reject(err)
        }

        const resetIdleTimer = () => {
          clearTimeout(idleTimer)
          idleTimer = setTimeout(() => {
            fail(new Error('Unduhan terhenti karena koneksi habis waktu.'))
          }, DOWNLOAD_IDLE_TIMEOUT_MS)
        }
        let idleTimer = setTimeout(() => {
          fail(new Error('Unduhan terhenti karena koneksi habis waktu.'))
        }, DOWNLOAD_IDLE_TIMEOUT_MS)

        res.on('data', (chunk) => {
          resetIdleTimer()
          downloadedBytes += chunk.length
          if (downloadedBytes > MAX_INSTALLER_BYTES) {
            fail(new Error('Ukuran file pembaruan melebihi batas aman.'))
            return
          }
          hash.update(chunk)
          if (typeof onProgress === 'function') {
            const now = Date.now()
            const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0
            if (percent !== lastPercent || now - lastEmitAt >= 120) {
              lastPercent = percent
              lastEmitAt = now
              onProgress({ downloadedBytes, totalBytes, progress: percent })
            }
          }
        })

        res.on('error', fail)
        out.on('error', fail)
        res.pipe(out)

        out.on('finish', () => {
          clearTimeout(idleTimer)
          if (settled) return
          if (downloadedBytes < MIN_INSTALLER_BYTES) {
            fail(new Error('File pembaruan tidak lengkap atau terlalu kecil.'))
            return
          }
          if (expectedSize > 0 && downloadedBytes !== expectedSize) {
            fail(new Error('Ukuran file pembaruan tidak sesuai.'))
            return
          }
          const actualSha256 = hash.digest('hex').toLowerCase()
          if (expectedSha256 && actualSha256 !== expectedSha256) {
            fail(new Error('File pembaruan rusak (checksum SHA-256 tidak cocok).'))
            return
          }
          settled = true
          resolve({ downloadedBytes, sha256: actualSha256 })
        })
      })
      .catch((err) => {
        try {
          if (fs.existsSync(destPath)) fs.unlinkSync(destPath)
        } catch {
          // Abaikan kegagalan hapus file sementara
        }
        reject(err)
      })
  })
}

export function createAppUpdater({ app, onStateChange, onBeforeInstall }) {
  const buildInfoPath = path.resolve(__dirname, '../build/build-info.json')
  const installedRecordPath = path.join(app.getPath('userData'), 'installed-update.json')

  let state = {
    status: 'idle',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    label: '',
    tagName: '',
    assetName: '',
    size: 0,
    commitSha: '',
    htmlUrl: '',
    error: '',
    currentVersion: app.getVersion(),
  }
  let latestRelease = null
  let checkInFlight = null
  let installInFlight = false
  let startupTimer = null
  let intervalTimer = null

  const emitState = (patch) => {
    state = { ...state, ...patch }
    if (typeof onStateChange === 'function') {
      onStateChange({ ...state })
    }
    return { ...state }
  }

  const getState = () => ({ ...state })

  const checkForUpdates = async ({ silent = false } = {}) => {
    if (installInFlight || state.status === 'downloading' || state.status === 'verifying' || state.status === 'installing') {
      return getState()
    }
    if (checkInFlight) return checkInFlight

    checkInFlight = (async () => {
      if (!silent) {
        emitState({ status: 'checking', error: '' })
      }
      try {
        if (!app.isPackaged) {
          latestRelease = null
          return emitState({ status: 'up-to-date', error: '' })
        }
        const localBuildInfo = readJsonSafe(buildInfoPath)
        const installedRecord = readJsonSafe(installedRecordPath)
        const releases = await fetchReleasesJson()
        const candidate = selectLatestRelease(releases)
        const decision = evaluateUpdateAvailability({
          isPackaged: app.isPackaged,
          localBuildInfo,
          installedRecord,
          release: candidate,
        })

        if (decision.available && candidate) {
          latestRelease = candidate
          return emitState({
            status: 'available',
            progress: 0,
            downloadedBytes: 0,
            totalBytes: candidate.size,
            label: candidate.label,
            tagName: candidate.tagName,
            assetName: candidate.assetName,
            size: candidate.size,
            commitSha: candidate.commitSha,
            htmlUrl: candidate.htmlUrl,
            error: '',
          })
        }

        latestRelease = null
        return emitState({
          status: 'up-to-date',
          progress: 0,
          downloadedBytes: 0,
          totalBytes: 0,
          label: '',
          tagName: '',
          assetName: '',
          size: 0,
          commitSha: '',
          htmlUrl: '',
          error: '',
        })
      } catch (err) {
        if (silent && state.status !== 'available') {
          return emitState({ status: 'idle', error: '' })
        }
        return emitState({
          status: state.status === 'available' ? 'available' : 'error',
          error: err instanceof Error ? err.message : 'Gagal memeriksa pembaruan.',
        })
      } finally {
        checkInFlight = null
      }
    })()

    return checkInFlight
  }

  const downloadAndInstall = async () => {
    if (installInFlight) return { ok: false, error: 'Pembaruan sedang dipasang.' }
    if (!app.isPackaged) {
      return { ok: false, error: 'Pembaruan otomatis hanya aktif pada aplikasi desktop terpasang.' }
    }
    if (!latestRelease) {
      await checkForUpdates({ silent: false })
    }
    const target = latestRelease
    if (!target) {
      return { ok: false, error: 'Tidak ada pembaruan baru yang ditemukan.' }
    }

    installInFlight = true
    const tempDir = app.getPath('temp')
    const partPath = path.join(tempDir, `globaliti-update-${Date.now()}.part`)
    const installerPath = path.join(tempDir, `globaliti-update-${target.assetName}`)

    try {
      emitState({
        status: 'downloading',
        progress: 0,
        downloadedBytes: 0,
        totalBytes: target.size,
        error: '',
      })

      const result = await downloadFileWithDigest(target.downloadUrl, partPath, {
        expectedSize: target.size,
        expectedSha256: target.digest,
        onProgress: ({ downloadedBytes, totalBytes, progress }) => {
          emitState({ status: 'downloading', downloadedBytes, totalBytes, progress })
        },
      })

      emitState({
        status: 'verifying',
        progress: 100,
        downloadedBytes: result.downloadedBytes,
        totalBytes: result.downloadedBytes,
        error: '',
      })

      if (fs.existsSync(installerPath)) {
        fs.unlinkSync(installerPath)
      }
      fs.renameSync(partPath, installerPath)

      try {
        fs.mkdirSync(path.dirname(installedRecordPath), { recursive: true })
        fs.writeFileSync(
          installedRecordPath,
          JSON.stringify(
            {
              tagName: target.tagName,
              commitSha: target.commitSha,
              digest: target.digest || `sha256:${result.sha256}`,
              updatedAt: target.updatedAt,
              installedAt: new Date().toISOString(),
            },
            null,
            2,
          ),
          'utf8',
        )
      } catch {
        // Metadata penanda opsional; tetap lanjutkan pemasangan
      }

      emitState({ status: 'installing', progress: 100, error: '' })

      const child = spawn(installerPath, ['/S', '--updated', '--force-run'], {
        detached: true,
        stdio: 'ignore',
      })
      child.unref()

      if (typeof onBeforeInstall === 'function') {
        await onBeforeInstall()
      }
      app.quit()
      return { ok: true }
    } catch (err) {
      installInFlight = false
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath)
      } catch {
        // Abaikan kegagalan hapus file sementara
      }
      const message = err instanceof Error ? err.message : 'Gagal mengunduh pembaruan.'
      emitState({
        status: 'error',
        progress: 0,
        error: message,
      })
      return { ok: false, error: message }
    }
  }

  const startAutoCheck = () => {
    stopAutoCheck()
    if (!app.isPackaged) return
    startupTimer = setTimeout(() => {
      checkForUpdates({ silent: true }).catch(() => {})
    }, STARTUP_CHECK_DELAY_MS)
    intervalTimer = setInterval(() => {
      checkForUpdates({ silent: true }).catch(() => {})
    }, CHECK_INTERVAL_MS)
  }

  const stopAutoCheck = () => {
    if (startupTimer) {
      clearTimeout(startupTimer)
      startupTimer = null
    }
    if (intervalTimer) {
      clearInterval(intervalTimer)
      intervalTimer = null
    }
  }

  return {
    getState,
    checkForUpdates,
    downloadAndInstall,
    startAutoCheck,
    stopAutoCheck,
  }
}
