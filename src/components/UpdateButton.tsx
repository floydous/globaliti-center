import { useEffect, useState } from 'react'
import { ArrowClockwise, Check, DownloadSimple, WarningCircle } from '@phosphor-icons/react'
import type { AppUpdateState } from '../types'

interface UpdateButtonProps {
  onError?: (message: string) => void
}

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export default function UpdateButton({ onError }: UpdateButtonProps) {
  const [state, setState] = useState<AppUpdateState | null>(null)

  useEffect(() => {
    const updater = window.electronAPI?.updater
    if (!updater) return

    let active = true
    updater.getState().then((initial) => {
      if (active && initial) setState(initial)
    }).catch(() => {})

    const unsubscribe = updater.onStateChange((next) => {
      if (active && next) setState(next)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  if (!state) return null
  if (state.status === 'idle' || state.status === 'checking' || state.status === 'up-to-date') {
    return null
  }

  const handleClick = async () => {
    const updater = window.electronAPI?.updater
    if (!updater) return
    if (state.status === 'error' && !state.tagName) {
      const res = await updater.check()
      if (!res.ok && res.error) onError?.(res.error)
      return
    }
    const res = await updater.downloadAndInstall()
    if (!res.ok && res.error) {
      onError?.(res.error)
    }
  }

  if (state.status === 'downloading') {
    const pct = Math.max(0, Math.min(100, Math.round(state.progress || 0)))
    return (
      <button
        type="button"
        className="update-btn is-downloading"
        disabled
        aria-live="polite"
        aria-label={`Mengunduh pembaruan ${pct}%`}
        title={state.totalBytes > 0 ? `${formatMb(state.downloadedBytes)} / ${formatMb(state.totalBytes)}` : 'Mengunduh pembaruan...'}
      >
        <span className="update-btn-progress" style={{ width: `${pct}%` }} aria-hidden="true" />
        <span className="update-btn-content">
          <DownloadSimple size={14} weight="bold" aria-hidden="true" />
          <span>Mengunduh {pct}%</span>
        </span>
      </button>
    )
  }

  if (state.status === 'verifying') {
    return (
      <button type="button" className="update-btn is-busy" disabled aria-live="polite">
        <Check size={14} weight="bold" aria-hidden="true" />
        <span>Memverifikasi...</span>
      </button>
    )
  }

  if (state.status === 'installing') {
    return (
      <button type="button" className="update-btn is-busy" disabled aria-live="polite">
        <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
        <span>Memasang...</span>
      </button>
    )
  }

  if (state.status === 'error') {
    return (
      <button
        type="button"
        className="update-btn is-error"
        onClick={handleClick}
        title={state.error || 'Gagal memperbarui aplikasi. Klik untuk mencoba lagi.'}
        aria-label="Pembaruan gagal, coba lagi"
      >
        <WarningCircle size={14} weight="bold" aria-hidden="true" />
        <span>Coba lagi</span>
      </button>
    )
  }

  const sizeLabel = formatMb(state.size)
  const tooltipParts = [
    state.label ? `Versi ${state.label}` : 'Versi terbaru',
    sizeLabel,
    'Klik untuk mengunduh dan memasang otomatis.',
  ].filter(Boolean)

  return (
    <button
      type="button"
      className="update-btn is-available"
      onClick={handleClick}
      title={tooltipParts.join(' · ')}
      aria-label={`Update tersedia${state.label ? ` ${state.label}` : ''}`}
    >
      <DownloadSimple size={14} weight="bold" aria-hidden="true" />
      <span>
        Update<span className="update-btn-detail"> tersedia</span>
      </span>
    </button>
  )
}
