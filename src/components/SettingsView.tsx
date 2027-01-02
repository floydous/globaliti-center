import { useEffect, useState } from 'react'
import {
  CaretRight,
  Check,
  CheckCircle,
  Copy,
  Warning,
  WarningCircle,
} from '@phosphor-icons/react'
import { deleteGroqKey, fetchGroqKeyStatus, saveGroqKey, testGroqKey } from '../lib/groqKey'
import { apiHeaders, getApiToken, setApiToken } from '../lib/apiAuth'
import { normalizeProfile, type BusinessProfile } from '../lib/business'
import {
  clearReturnOrigin,
  fetchBackupList,
  fetchNetworkStatus,
  getReturnOrigin,
  probeRemoteServer,
  runDailyBackup,
  type BackupListResult,
} from '../lib/store'
import type { NetworkConfig, ServerNetworkStatus } from '../types'

type SettingsViewProps = {
  onExportBackup: () => void
  onGroqKeySaved: (configured: boolean) => void
  profile: BusinessProfile
  onProfileSaved: (profile: BusinessProfile) => void
  onResetAllStock?: () => void
  productCount?: number
  onResetFinance?: () => void
  salesCount?: number
  expenseCount?: number
  zoomFactor?: number
  onSetZoom?: (zoom: number) => void
  openAdvancedSignal?: number
  onConsumeOpenAdvanced?: () => void
}

type ProfileDraft = Record<keyof BusinessProfile, string>

const toDraft = (profile: BusinessProfile): ProfileDraft =>
  Object.fromEntries(Object.entries(profile).map(([key, value]) => [key, String(value)])) as ProfileDraft

const INDO_DAYS: Record<string, string> = {
  monday: 'Senin',
  tuesday: 'Selasa',
  wednesday: 'Rabu',
  thursday: 'Kamis',
  friday: 'Jumat',
  saturday: 'Sabtu',
  sunday: 'Minggu',
}

const PROFILE_FIELDS: { key: keyof BusinessProfile; label: string; type?: 'number' }[] = [
  { key: 'unitName', label: 'Nama unit usaha' },
  { key: 'openingCash', label: 'Modal kas awal (Rp)', type: 'number' },
]

export default function SettingsView({
  onExportBackup,
  onGroqKeySaved,
  profile,
  onProfileSaved,
  onResetAllStock,
  productCount,
  onResetFinance,
  salesCount,
  expenseCount,
  zoomFactor,
  onSetZoom,
  openAdvancedSignal = 0,
  onConsumeOpenAdvanced,
}: SettingsViewProps) {
  const [apiKey, setApiKey] = useState('')
  const [maskedKey, setMaskedKey] = useState('')
  const [serverNotice, setServerNotice] = useState('')
  const [accessToken, setAccessToken] = useState(getApiToken)
  const [draft, setDraft] = useState<ProfileDraft>(() => toDraft(profile))
  const [savedNotice, setSavedNotice] = useState(false)
  const [groqSavedNotice, setGroqSavedNotice] = useState(false)
  const [testingKey, setTestingKey] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; tone?: 'success' | 'error' | 'warning'; message: string } | null>(null)
  const [backupData, setBackupData] = useState<BackupListResult | null>(null)
  const [runningBackup, setRunningBackup] = useState(false)
  const [backupNotice, setBackupNotice] = useState<{ ok: boolean; message: string } | null>(null)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [networkConfig, setNetworkConfig] = useState<NetworkConfig>({ mode: 'local', remoteUrl: '' })
  const [networkStatus, setNetworkStatus] = useState<ServerNetworkStatus | null>(null)
  const [remoteInput, setRemoteInput] = useState('')
  const [networkBusy, setNetworkBusy] = useState(false)
  const [networkFeedback, setNetworkFeedback] = useState<{ ok: boolean; message: string } | null>(null)
  const [copiedUrl, setCopiedUrl] = useState('')
  const [returnOrigin, setReturnOrigin] = useState(getReturnOrigin)
  const hasElectronNetwork = Boolean(window.electronAPI?.network)

  useEffect(() => {
    setDraft(toDraft(profile))
  }, [profile])

  useEffect(() => {
    if (openAdvancedSignal > 0) {
      setAdvancedOpen(true)
      onConsumeOpenAdvanced?.()
    }
  }, [openAdvancedSignal, onConsumeOpenAdvanced])

  useEffect(() => {
    fetchGroqKeyStatus().then((status) => {
      setMaskedKey(status.masked)
      setServerNotice(status.error ?? '')
    })
    fetchBackupList().then((data) => {
      if (data) setBackupData(data)
    })
    fetchNetworkStatus().then((status) => {
      if (status) setNetworkStatus(status)
    })
    window.electronAPI?.network?.getConfig().then((res) => {
      if (res?.ok && res.config) {
        setNetworkConfig(res.config)
        if (res.config.remoteUrl) setRemoteInput(res.config.remoteUrl)
      }
      if (res?.serverStatus) setNetworkStatus(res.serverStatus)
    }).catch(() => {})
  }, [])

  const handleToggleHostMode = async () => {
    const netApi = window.electronAPI?.network
    if (!netApi) return
    const nextEnabled = networkConfig.mode !== 'host'
    setNetworkBusy(true)
    setNetworkFeedback(null)
    const res = await netApi.setHostEnabled(nextEnabled)
    setNetworkBusy(false)
    if (res.config) setNetworkConfig(res.config)
    if (res.serverStatus) setNetworkStatus(res.serverStatus)
    if (!res.ok) {
      setNetworkFeedback({ ok: false, message: res.error || 'Gagal mengubah mode host Tailscale.' })
      return
    }
    setNetworkFeedback({
      ok: true,
      message: nextEnabled
        ? 'Akses Tailscale aktif. Komputer lain dapat terhubung menggunakan alamat di atas.'
        : 'Akses Tailscale dimatikan. Aplikasi kembali berjalan lokal saja.',
    })
  }

  const handleRefreshNetwork = async () => {
    setNetworkBusy(true)
    const status = await fetchNetworkStatus()
    if (status) setNetworkStatus(status)
    setNetworkBusy(false)
  }

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedUrl(url)
      setTimeout(() => setCopiedUrl(''), 2000)
    } catch {}
  }

  const handleTestRemote = async () => {
    const netApi = window.electronAPI?.network
    setNetworkBusy(true)
    setNetworkFeedback(null)
    const res = netApi ? await netApi.testRemote(remoteInput) : await probeRemoteServer(remoteInput)
    setNetworkBusy(false)
    if (res.ok) {
      setNetworkFeedback({ ok: true, message: `Terhubung ke ${res.url}. Siap digunakan.` })
    } else {
      setNetworkFeedback({ ok: false, message: res.error || 'Gagal menghubungi Komputer Utama.' })
    }
  }

  const handleConnectRemote = async () => {
    const netApi = window.electronAPI?.network
    setNetworkBusy(true)
    setNetworkFeedback(null)
    if (netApi) {
      const res = await netApi.connectRemote(remoteInput)
      setNetworkBusy(false)
      if (!res.ok) {
        setNetworkFeedback({ ok: false, message: res.error || 'Gagal terhubung ke Komputer Utama.' })
      }
      return
    }
    const res = await probeRemoteServer(remoteInput)
    setNetworkBusy(false)
    if (!res.ok || !res.url) {
      setNetworkFeedback({ ok: false, message: res.error || 'Gagal terhubung ke Komputer Utama.' })
      return
    }
    const target = new URL(`${res.url}/`)
    target.searchParams.set('returnTo', window.location.origin)
    window.location.assign(target.toString())
  }

  const handleSwitchToLocal = async () => {
    const netApi = window.electronAPI?.network
    if (netApi) {
      setNetworkBusy(true)
      await netApi.switchToLocal()
      setNetworkBusy(false)
      return
    }
    if (returnOrigin) {
      clearReturnOrigin()
      setReturnOrigin('')
      window.location.assign(`${returnOrigin}/`)
    }
  }

  const handleManualBackup = async () => {
    setRunningBackup(true)
    setBackupNotice(null)
    const res = await runDailyBackup()
    if (res.ok) {
      setBackupNotice({ ok: true, message: 'Cadangan hari ini berhasil dibuat!' })
      const fresh = await fetchBackupList()
      if (fresh) setBackupData(fresh)
    } else {
      setBackupNotice({ ok: false, message: 'Gagal membuat cadangan harian.' })
    }
    setRunningBackup(false)
    setTimeout(() => setBackupNotice(null), 3500)
  }

  const handleDownloadSqlite = async (url: string, fallbackFilename: string) => {
    setBackupNotice(null)
    try {
      const res = await fetch(url, { headers: apiHeaders() })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        setBackupNotice({ ok: false, message: err.error || 'Gagal mengunduh berkas database.' })
        return
      }
      const blob = await res.blob()
      const disp = res.headers.get('content-disposition') || ''
      const match = disp.match(/filename="([^"]+)"/)
      const filename = match?.[1] || fallbackFilename
      const blobUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
    } catch {
      setBackupNotice({ ok: false, message: 'Gagal menghubungi server untuk mengunduh database.' })
    }
  }

  const handleTestGroq = async () => {
    const key = apiKey.trim()
    if (!key) {
      setTestResult({ ok: false, tone: 'warning', message: 'Harap masukkan kunci API terlebih dahulu.' })
      return
    }
    setTestingKey(true)
    setTestResult(null)

    // Token yang baru diketik dipakai untuk uji ini walau belum disimpan
    setApiToken(accessToken)
    const result = await testGroqKey(key)
    setTestingKey(false)
    setTestResult({ ...result, tone: result.ok ? 'success' : 'error' })

    if (result.ok) {
      const saved = await saveGroqKey(key)
      if (saved.ok) {
        setMaskedKey(saved.masked || '')
        onGroqKeySaved(true)
      }
      setApiKey('')
    }
  }

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault()
    const normalized = normalizeProfile(draft)
    onProfileSaved(normalized)
    setDraft(toDraft(normalized))
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 2500)
  }

  const handleSaveGroq = async (e: React.FormEvent) => {
    e.preventDefault()
    setTestResult(null)
    setGroqSavedNotice(false)

    setApiToken(accessToken)

    const cleanKey = apiKey.trim()
    if (cleanKey) {
      const saved = await saveGroqKey(cleanKey)
      if (!saved.ok) {
        setTestResult({ ok: false, tone: 'error', message: saved.message || 'Gagal menyimpan kunci API Groq' })
        return
      }
      setMaskedKey(saved.masked || '')
      setApiKey('')
      onGroqKeySaved(true)
    }
    const status = await fetchGroqKeyStatus()
    setServerNotice(status.error ?? '')
    setGroqSavedNotice(true)
    setTimeout(() => setGroqSavedNotice(false), 2500)
  }

  const handleRemoveKey = async () => {
    const removed = await deleteGroqKey()
    if (!removed.ok) {
      setTestResult({ ok: false, tone: 'error', message: removed.message || 'Gagal menghapus kunci API Groq' })
      return
    }
    setMaskedKey('')
    setApiKey('')
    onGroqKeySaved(false)
    setTestResult({ ok: false, tone: 'warning', message: 'Kunci API Groq dihapus. Asisten AI dinonaktifkan.' })
  }

  return (
    <section className="settings-page">
      <div className="settings-content">
        <header className="settings-header">
          <h2>Pengaturan Sistem</h2>
          <p className="settings-sub">Identitas toko, ukuran tampilan, dan pengaturan lanjutan.</p>
        </header>

        {/* Main everyday settings sheet: clean label/control rows */}
        <div className="settings-sheet">
          <form className="settings-row" onSubmit={handleSaveProfile}>
            <div className="settings-row-meta">
              <h3>Informasi Unit Usaha</h3>
              <p>Dipakai di kop laporan dan perhitungan kas.</p>
            </div>
            <div className="settings-row-control">
              <div className="profile-grid">
                {PROFILE_FIELDS.map((field) => (
                  <label key={field.key} className="field">
                    <span>{field.label}</span>
                    <input
                      name={field.key}
                      type={field.type === 'number' ? 'number' : 'text'}
                      min={field.type === 'number' ? 0 : undefined}
                      value={draft[field.key]}
                      onChange={(e) => setDraft((current) => ({ ...current, [field.key]: e.target.value }))}
                      autoComplete="off"
                    />
                  </label>
                ))}
              </div>
              <div className="settings-row-actions">
                <button type="submit" className="primary-action">
                  <Check size={15} weight="bold" /> Simpan Pengaturan
                </button>
                {savedNotice && (
                  <span className="gc-alert is-success" role="status">
                    <CheckCircle size={15} weight="bold" aria-hidden="true" />
                    <span>Pengaturan berhasil disimpan</span>
                  </span>
                )}
              </div>
            </div>
          </form>

          {onSetZoom && (
            <section className="settings-row" aria-label="Skala Tampilan">
              <div className="settings-row-meta">
                <h3>Skala Tampilan</h3>
                <p>Pintasan: <code>Ctrl + Scroll</code> atau <code>Ctrl + 0</code>.</p>
              </div>
              <div className="settings-row-control settings-row-inline">
                <div className="zoom-controls">
                  <button
                    type="button"
                    className="secondary-button zoom-step-btn"
                    onClick={() => onSetZoom(Math.max(0.5, Math.round(((zoomFactor ?? 1.0) - 0.05) * 100) / 100))}
                    aria-label="Perkecil zoom"
                  >
                    -
                  </button>
                  <span className="zoom-value">
                    {Math.round((zoomFactor ?? 1.0) * 100)}%
                  </span>
                  <button
                    type="button"
                    className="secondary-button zoom-step-btn"
                    onClick={() => onSetZoom(Math.min(2.0, Math.round(((zoomFactor ?? 1.0) + 0.05) * 100) / 100))}
                    aria-label="Perbesar zoom"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => onSetZoom(1.0)}
                  >
                    Reset 100%
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>

        {/* Collapsible Advanced Settings */}
        <details
          className="settings-advanced"
          open={advancedOpen}
          onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
        >
          <summary className="settings-advanced-summary">
            <CaretRight className="settings-advanced-caret" size={16} weight="bold" aria-hidden="true" />
            <span className="settings-advanced-heading">
              <span className="settings-advanced-title">Advanced Settings</span>
              <span className="settings-advanced-desc">
                Jaringan, cadangan data, AI Groq, dan reset
              </span>
            </span>
          </summary>

          <div className="settings-advanced-body">
            {/* Tailscale network */}
            <section className="settings-row" aria-label="Koneksi Jaringan Tailscale">
              <div className="settings-row-meta">
                <h3>Koneksi Tailscale</h3>
                <p>Sinkronisasi database antar komputer.</p>
              </div>
              <div className="settings-row-control">
                <div className="network-status-line">
                  <span className={`status-pill ${networkConfig.mode === 'host' ? 'live' : networkConfig.mode === 'client' ? 'waiting' : 'paused'}`}>
                    {networkConfig.mode === 'host'
                      ? 'Host Tailscale'
                      : networkConfig.mode === 'client'
                      ? 'Mode Klien'
                      : networkStatus?.isLocalClient === false
                      ? 'Klien Web'
                      : 'Lokal'}
                  </span>
                  {networkConfig.mode === 'client' ? (
                    <span className="settings-hint">Terhubung ke Komputer Utama</span>
                  ) : !hasElectronNetwork || networkStatus?.isLocalClient === false ? (
                    <span className="settings-hint">
                      {networkStatus?.isLocalClient === false
                        ? 'Mode Host hanya diubah di Komputer Utama.'
                        : 'Mode Host tersedia di aplikasi desktop.'}
                    </span>
                  ) : null}
                </div>

                {networkConfig.mode === 'client' ? (
                  <div className="network-url-row">
                    <code className="network-url-code">{networkConfig.remoteUrl}</code>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={handleSwitchToLocal}
                      disabled={networkBusy}
                    >
                      Kembali ke Lokal
                    </button>
                  </div>
                ) : networkStatus?.isLocalClient !== false ? (
                  <div className="network-controls-stack">
                    {hasElectronNetwork && (
                      <div className="network-host-compact">
                        <div className="network-toggle-row">
                          <span className="settings-field-label">Mode Host (100.x.y.z)</span>
                          <div className="settings-actions-row">
                            <button
                              type="button"
                              className={networkConfig.mode === 'host' ? 'secondary-button' : 'primary-action'}
                              onClick={handleToggleHostMode}
                              disabled={networkBusy}
                            >
                              {networkConfig.mode === 'host' ? 'Matikan Host' : 'Aktifkan Host'}
                            </button>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={handleRefreshNetwork}
                              disabled={networkBusy}
                            >
                              Segarkan
                            </button>
                          </div>
                        </div>
                        {networkStatus && (
                          <div className="network-addresses">
                            {networkStatus.tailscaleUrl ? (
                              <div className="network-url-row">
                                <span className="network-url-label">IP</span>
                                <code className="network-url-code">{networkStatus.tailscaleUrl}</code>
                                <button
                                  type="button"
                                  className="secondary-button network-copy-btn"
                                  onClick={() => handleCopyUrl(networkStatus.tailscaleUrl)}
                                >
                                  <Copy size={14} />
                                  {copiedUrl === networkStatus.tailscaleUrl ? 'Tersalin' : 'Salin'}
                                </button>
                              </div>
                            ) : (
                              <p className="gc-alert is-warning is-block" role="status">
                                <Warning size={15} weight="bold" aria-hidden="true" />
                                <span>
                                  {networkStatus.tailscaleInstalled
                                    ? 'Tailscale belum terhubung.'
                                    : 'Tailscale belum terpasang.'}
                                </span>
                              </p>
                            )}
                            {networkStatus.magicDnsUrl && (
                              <div className="network-url-row">
                                <span className="network-url-label">DNS</span>
                                <code className="network-url-code">{networkStatus.magicDnsUrl}</code>
                                <button
                                  type="button"
                                  className="secondary-button network-copy-btn"
                                  onClick={() => handleCopyUrl(networkStatus.magicDnsUrl)}
                                >
                                  <Copy size={14} />
                                  {copiedUrl === networkStatus.magicDnsUrl ? 'Tersalin' : 'Salin'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="network-client-compact">
                      <span className="settings-field-label">Hubungkan ke Komputer Utama</span>
                      <div className="network-connect-row">
                        <input
                          type="text"
                          value={remoteInput}
                          onChange={(e) => setRemoteInput(e.target.value)}
                          placeholder="100.85.12.34:4173 atau pc.tailxxxx.ts.net:4173"
                          aria-label="Alamat Tailscale Komputer Utama"
                          autoComplete="off"
                        />
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={handleTestRemote}
                          disabled={networkBusy || !remoteInput.trim()}
                        >
                          Uji
                        </button>
                        <button
                          type="button"
                          className="primary-action"
                          onClick={handleConnectRemote}
                          disabled={networkBusy || !remoteInput.trim()}
                        >
                          Hubungkan
                        </button>
                      </div>
                    </div>
                  </div>
                ) : networkStatus?.isLocalClient === false ? (
                  <div className="network-url-row">
                    <code className="network-url-code">{window.location.origin}</code>
                    {returnOrigin && (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={handleSwitchToLocal}
                        disabled={networkBusy}
                      >
                        Kembali ke Lokal
                      </button>
                    )}
                  </div>
                ) : null}

                {networkFeedback && (
                  <p className={`gc-alert is-block ${networkFeedback.ok ? 'is-success' : 'is-error'}`} role={networkFeedback.ok ? 'status' : 'alert'}>
                    {networkFeedback.ok ? <CheckCircle size={15} weight="bold" aria-hidden="true" /> : <WarningCircle size={15} weight="bold" aria-hidden="true" />}
                    <span>{networkFeedback.message}</span>
                  </p>
                )}
              </div>
            </section>

            {/* Storage & 7-day rolling backups */}
            <section className="settings-row" aria-label="Penyimpanan dan Cadangan Data">
              <div className="settings-row-meta">
                <h3>Cadangan Data</h3>
                <p>SQLite lokal <code>.globaliti/store.db</code></p>
              </div>
              <div className="settings-row-control">
                <div className="settings-actions-row">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleManualBackup}
                    disabled={runningBackup}
                  >
                    {runningBackup ? 'Mencadangkan...' : 'Cadangkan Hari Ini Sekarang'}
                  </button>
                  <button type="button" className="secondary-button" onClick={onExportBackup}>
                    Unduh Cadangan
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => handleDownloadSqlite('/api/db/backup.sqlite', 'globaliti-store.sqlite')}
                    title="Unduh Database SQLite Aktif (.sqlite)"
                  >
                    Unduh SQLite
                  </button>
                </div>
                {backupNotice && (
                  <p className={`gc-alert is-block ${backupNotice.ok ? 'is-success' : 'is-error'}`} role={backupNotice.ok ? 'status' : 'alert'}>
                    {backupNotice.ok ? <CheckCircle size={15} weight="bold" aria-hidden="true" /> : <WarningCircle size={15} weight="bold" aria-hidden="true" />}
                    <span>{backupNotice.message}</span>
                  </p>
                )}

                {backupData && backupData.slots && (
                  <div className="backup-rotation-box" aria-label="Cadangan bergulir 7 hari">
                    <div className="backup-slots-grid">
                      {backupData.slots.map((s) => {
                        const dayLabel = INDO_DAYS[s.dayName] || s.dayName
                        const dateDisplay = s.date
                          ? new Date(s.date + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
                          : ''
                        const sizeDisplay = s.exists ? `${Math.round(s.size / 1024)} KB` : ''

                        return (
                          <div
                            key={s.slot}
                            className={`backup-slot-card ${s.isToday ? 'today' : ''} ${s.exists ? 'active' : 'empty'}`}
                            title={s.filename}
                          >
                            <span className="slot-day">{dayLabel}</span>
                            {s.exists ? (
                              <>
                                <span className="slot-date">{dateDisplay}</span>
                                <span className="slot-size">{sizeDisplay}</span>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadSqlite(`/api/db/backups/${s.slot}`, s.filename)}
                                  className="slot-download-btn"
                                  title={`Unduh ${s.filename}`}
                                >
                                  Unduh
                                </button>
                              </>
                            ) : (
                              <span className="slot-empty">—</span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    <p className="backup-rotation-note">
                      Cadangan otomatis 7 hari (hari ke-8 menimpa hari ke-1).
                    </p>
                  </div>
                )}
              </div>
            </section>

            {/* Groq AI integration */}
            <form className="settings-row" onSubmit={handleSaveGroq} aria-label="Kunci API Groq">
              <div className="settings-row-meta">
                <h3>Kunci API Groq</h3>
                <p>Disimpan di server lokal. Ringkasan toko dikirim ke Groq saat asisten dipakai.</p>
              </div>
              <div className="settings-row-control">
                <div className="groq-fields-grid">
                  <label className="field">
                    <span>Groq API Key</span>
                    <input
                      type="password"
                      placeholder={maskedKey ? `Tersimpan: ${maskedKey}` : 'gsk_...'}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      autoComplete="off"
                    />
                  </label>
                  <label className="field">
                    <span>Token server (opsional)</span>
                    <input
                      type="password"
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      autoComplete="off"
                      placeholder="GLOBALITI_API_TOKEN"
                    />
                  </label>
                </div>
                {serverNotice && (
                  <p className="gc-alert is-warning is-block" role="alert">
                    <Warning size={15} weight="bold" aria-hidden="true" />
                    <span>{serverNotice}</span>
                  </p>
                )}
                <div className="settings-actions-row">
                  <button type="submit" className="primary-action">
                    <Check size={15} weight="bold" /> Simpan
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={handleTestGroq}
                    disabled={testingKey || !apiKey.trim()}
                  >
                    {testingKey ? 'Menguji...' : 'Uji Koneksi'}
                  </button>
                  {maskedKey && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={handleRemoveKey}
                    >
                      Hapus Kunci
                    </button>
                  )}
                  {groqSavedNotice && (
                    <span className="gc-alert is-success" role="status">
                      <CheckCircle size={15} weight="bold" aria-hidden="true" />
                      <span>Disimpan</span>
                    </span>
                  )}
                </div>
                {testResult && (
                  <p
                    className={`gc-alert is-block ${
                      testResult.tone === 'success'
                        ? 'is-success'
                        : testResult.tone === 'warning'
                        ? 'is-warning'
                        : 'is-error'
                    }`}
                    role={testResult.ok ? 'status' : 'alert'}
                  >
                    {testResult.tone === 'success' ? (
                      <CheckCircle size={16} weight="bold" aria-hidden="true" />
                    ) : testResult.tone === 'warning' ? (
                      <Warning size={16} weight="bold" aria-hidden="true" />
                    ) : (
                      <WarningCircle size={16} weight="bold" aria-hidden="true" />
                    )}
                    <span>{testResult.message}</span>
                  </p>
                )}
              </div>
            </form>

            {/* Destructive actions */}
            {(onResetAllStock || onResetFinance) && (
              <section className="settings-danger-card" aria-label="Zona Berbahaya">
                <div className="settings-danger-head">
                  <Warning size={18} weight="bold" aria-hidden="true" />
                  <h3>Zona Berbahaya</h3>
                </div>
                {onResetAllStock && (
                  <div className="settings-danger-body">
                    <div>
                      <strong>Nolkan Semua Stok Produk</strong>
                      <p>{productCount ?? 0} produk menjadi stok 0.</p>
                    </div>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={onResetAllStock}
                    >
                      Nolkan Semua Stok
                    </button>
                  </div>
                )}
                {onResetFinance && (
                  <div className="settings-danger-body">
                    <div>
                      <strong>Reset Data Keuangan</strong>
                      <p>Hapus {salesCount ?? 0} nota dan {expenseCount ?? 0} beban.</p>
                    </div>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={onResetFinance}
                    >
                      Reset Data Keuangan
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        </details>
      </div>
    </section>
  )
}
