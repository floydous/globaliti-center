import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { ArrowsClockwise } from '@phosphor-icons/react'
import {
  CONTEXT_BUDGET_CHARS,
  computeLiveQuotaState,
  estimateTokensFromChars,
  formatCompactTokens,
  formatResetCountdown,
  quotaToneClass,
  refreshGroqQuota,
  type ContextWindowEstimate,
  type GroqQuotaStore,
} from '../lib/groqQuota'

type AiQuotaWidgetProps = {
  quotaStore: GroqQuotaStore
  defaultModel: string
  contextEstimate: ContextWindowEstimate
  anchorName?: string
  onQuotaStoreChange: (store: GroqQuotaStore) => void
  onOpenChange?: (open: boolean) => void
}

type RingProps = {
  percent: number | null
  label: string
  valueText: string
  size: 'sm' | 'md'
}

const RING_RADIUS = 9.5
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

function QuotaRing({ percent, label, valueText, size }: RingProps) {
  const tone = quotaToneClass(percent)
  const numericVal = percent === null ? 0 : Math.min(100, Math.max(0, percent))
  const dashOffset = RING_CIRCUMFERENCE * (1 - numericVal / 100)
  return (
    <span className={`ai-quota-ring-wrap ai-quota-ring-${size}`}>
      <progress
        value={numericVal}
        max={100}
        aria-label={label}
        aria-valuetext={valueText}
        className={`ai-quota-progress-sr ${tone}`}
      />
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={`ai-quota-ring ${tone}`}
      >
        <circle
          cx="12"
          cy="12"
          r={RING_RADIUS}
          fill="none"
          className="ai-quota-ring-track"
        />
        <circle
          cx="12"
          cy="12"
          r={RING_RADIUS}
          fill="none"
          className="ai-quota-ring-fill"
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          strokeOpacity={numericVal <= 0 ? 0 : 1}
          transform="rotate(-90 12 12)"
        />
      </svg>
    </span>
  )
}

const formatClock = (epochMs: number) =>
  new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(epochMs)

const formatInt = (num: number) => new Intl.NumberFormat('id-ID').format(num)

export default function AiQuotaWidget({
  quotaStore,
  defaultModel,
  contextEstimate,
  anchorName,
  onQuotaStoreChange,
  onOpenChange,
}: AiQuotaWidgetProps) {
  const rawId = useId().replace(/:/g, '')
  const popoverId = `ai-quota-popover-${rawId}`
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [selectedModel, setSelectedModel] = useState<string>('')
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [fallbackPos, setFallbackPos] = useState<{ top: number; left: number } | null>(null)

  const modelKeys = Object.keys(quotaStore.byModel)
  const activeModel =
    (selectedModel && quotaStore.byModel[selectedModel] ? selectedModel : null) ||
    quotaStore.lastActiveModel ||
    defaultModel
  const snapshot = quotaStore.byModel[activeModel] || null
  const live = computeLiveQuotaState(snapshot, now)

  const updateFallbackPosition = useCallback(() => {
    if (typeof window === 'undefined' || typeof CSS === 'undefined') return
    if (CSS.supports('position-area: block-start')) {
      setFallbackPos(null)
      return
    }
    const trigger = triggerRef.current
    const panel = popoverRef.current
    if (!trigger || !panel) return
    const rect = (trigger.closest('.ai-input-bar') ?? trigger).getBoundingClientRect()
    const margin = 10
    const panelWidth = Math.min(312, window.innerWidth - margin * 2)
    const panelHeight = panel.offsetHeight || 280
    let left = rect.right - panelWidth
    if (left < margin) left = margin
    if (left + panelWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - panelWidth - margin)
    }
    let top = rect.top - panelHeight - 10
    if (top < margin) {
      top = Math.min(window.innerHeight - panelHeight - margin, rect.bottom + 10)
    }
    setFallbackPos({ top: Math.max(margin, top), left })
  }, [])

  useEffect(() => {
    const el = popoverRef.current
    if (!el) return
    const handleToggle = (ev: Event) => {
      const nextOpen = (ev as ToggleEvent).newState === 'open'
      setOpen(nextOpen)
      onOpenChange?.(nextOpen)
      if (nextOpen) {
        setNow(Date.now())
        setRefreshError(null)
        requestAnimationFrame(updateFallbackPosition)
      }
    }
    el.addEventListener('toggle', handleToggle)
    return () => el.removeEventListener('toggle', handleToggle)
  }, [onOpenChange, updateFallbackPosition])

  useEffect(() => {
    if (!open) return
    const tick = window.setInterval(() => setNow(Date.now()), 1000)
    const onResize = () => updateFallbackPosition()
    window.addEventListener('resize', onResize)
    return () => {
      window.clearInterval(tick)
      window.removeEventListener('resize', onResize)
    }
  }, [open, updateFallbackPosition])

  useEffect(() => {
    if (open) requestAnimationFrame(updateFallbackPosition)
  }, [open, snapshot, refreshError, updateFallbackPosition])

  const handleRefresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    setRefreshError(null)
    const result = await refreshGroqQuota(activeModel)
    setRefreshing(false)
    setNow(Date.now())
    onQuotaStoreChange(result.store)
    if (!result.ok) {
      setRefreshError(result.message || 'Gagal memperbarui kuota Groq')
    }
  }

  const budgetChars = contextEstimate.budgetChars ?? CONTEXT_BUDGET_CHARS
  const budgetTokens = Math.max(1, Math.round(budgetChars / 4))
  const instructionsTokens = estimateTokensFromChars(contextEstimate.instructionsChars)
  const conversationTokens = estimateTokensFromChars(contextEstimate.conversationChars)
  const usedTokens = instructionsTokens + conversationTokens
  const freeTokens = Math.max(0, budgetTokens - usedTokens)
  const usedPct = Math.min(100, Math.round((usedTokens / budgetTokens) * 100))
  const instructionsBarPct = Math.min(100, (instructionsTokens / budgetTokens) * 100)
  const conversationBarPct = Math.min(Math.max(0, 100 - instructionsBarPct), (conversationTokens / budgetTokens) * 100)

  const triggerValueText = live.summaryPercent !== null
    ? `Kuota Groq tersisa ${live.summaryPercent}%`
    : `Konteks terpakai ${usedPct}%`

  const triggerTitle = live.requests.available
    ? `Kuota harian: ${live.requests.percentLeft}% tersisa · Klik untuk rincian`
    : live.tokens.available
      ? `Kuota per menit: ${live.tokens.percentLeft}% tersisa · Klik untuk rincian`
      : 'Jendela konteks & kuota Groq'

  return (
    <div className="ai-quota-anchor">
      <button
        ref={triggerRef}
        type="button"
        className="ai-quota-trigger"
        aria-label="Jendela konteks dan kuota Groq"
        title={triggerTitle}
        popoverTarget={popoverId}
      >
        <QuotaRing
          percent={live.summaryPercent}
          label="Ringkasan sisa kuota Groq"
          valueText={triggerValueText}
          size="sm"
        />
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        className="ai-quota-popover"
        popover="auto"
        style={
          fallbackPos
            ? { position: 'fixed', inset: 'auto', margin: 0, top: `${fallbackPos.top}px`, left: `${fallbackPos.left}px` }
            : anchorName
              ? ({ positionAnchor: anchorName } as CSSProperties)
              : undefined
        }
      >
        <section className="ai-quota-section" aria-label="Jendela Konteks">
          <div className="ai-quota-section-head">
            <span className="ai-quota-section-title">Jendela Konteks</span>
          </div>

          <div className="ai-quota-context-summary">
            <strong className="num">{usedPct}% terpakai</strong>
            <span className="num ai-quota-muted">
              ~{formatCompactTokens(usedTokens)} / {formatCompactTokens(budgetTokens)} token
            </span>
          </div>

          <div
            className="ai-quota-bar"
            role="img"
            aria-label={`Instruksi dan tool ${formatCompactTokens(instructionsTokens)} token, percakapan ${formatCompactTokens(conversationTokens)} token, tersisa ${formatCompactTokens(freeTokens)} token`}
          >
            <span className="ai-quota-bar-inst" style={{ width: `${instructionsBarPct}%` }} />
            <span className="ai-quota-bar-conv" style={{ width: `${conversationBarPct}%` }} />
          </div>

          <dl className="ai-quota-legend">
            <div className="ai-quota-legend-row">
              <dt>
                <span className="ai-quota-dot is-inst" aria-hidden="true" />
                <span>Instruksi &amp; tool</span>
              </dt>
              <dd className="num">~{formatCompactTokens(instructionsTokens)}</dd>
            </div>
            <div className="ai-quota-legend-row">
              <dt>
                <span className="ai-quota-dot is-conv" aria-hidden="true" />
                <span>Percakapan</span>
              </dt>
              <dd className="num">~{formatCompactTokens(conversationTokens)}</dd>
            </div>
            <div className="ai-quota-legend-row">
              <dt>
                <span className="ai-quota-dot is-free" aria-hidden="true" />
                <span>Tersisa</span>
              </dt>
              <dd className="num">~{formatCompactTokens(freeTokens)}</dd>
            </div>
          </dl>
        </section>

        <section className="ai-quota-section ai-quota-section-divider" aria-label="Kuota Groq">
          <div className="ai-quota-section-head">
            <span className="ai-quota-section-title">Kuota Groq</span>
            <button
              type="button"
              className={`ai-quota-refresh-btn${refreshing ? ' is-spinning' : ''}`}
              disabled={refreshing}
              title="Kirim 1 permintaan kecil ke Groq untuk memperbarui header kuota"
              onClick={() => void handleRefresh()}
            >
              <ArrowsClockwise size={13} weight="bold" aria-hidden="true" />
              <span>{refreshing ? 'Memuat...' : 'Segarkan'}</span>
            </button>
          </div>

          <div className="ai-quota-model-row">
            {modelKeys.length > 1 ? (
              <select
                className="ai-quota-model-select"
                aria-label="Pilih model Groq"
                value={activeModel}
                onChange={(e) => setSelectedModel(e.target.value)}
              >
                {modelKeys.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            ) : (
              <span className="ai-quota-model-name">{activeModel}</span>
            )}
          </div>

          {!snapshot ? (
            <p className="ai-quota-empty">
              Belum ada data kuota. Kirim pesan untuk membaca header otomatis, atau klik Segarkan.
            </p>
          ) : (
            <div className="ai-quota-limits">
              <div className="ai-quota-limit-row">
                <div className="ai-quota-limit-info">
                  <span className="ai-quota-limit-label">Batas harian (RPD)</span>
                  <span className="ai-quota-limit-sub">
                    {live.requests.available
                      ? `${formatResetCountdown(live.requests.resetInMs)} · ${formatInt(live.requests.remaining ?? 0)}/${formatInt(live.requests.limit ?? 0)}`
                      : 'Tidak dikirim di header'}
                  </span>
                </div>
                {live.requests.available && (
                  <div className="ai-quota-limit-meter">
                    <span className="num ai-quota-limit-pct">{live.requests.percentLeft}%</span>
                    <QuotaRing
                      percent={live.requests.percentLeft}
                      label="Sisa batas permintaan harian"
                      valueText={`${live.requests.percentLeft}% tersisa`}
                      size="md"
                    />
                  </div>
                )}
              </div>

              <div className="ai-quota-limit-row">
                <div className="ai-quota-limit-info">
                  <span className="ai-quota-limit-label">Batas per menit (TPM)</span>
                  <span className="ai-quota-limit-sub">
                    {live.tokens.available
                      ? `${formatResetCountdown(live.tokens.resetInMs)} · ${formatInt(live.tokens.remaining ?? 0)}/${formatInt(live.tokens.limit ?? 0)}`
                      : 'Tidak dikirim di header'}
                  </span>
                </div>
                {live.tokens.available && (
                  <div className="ai-quota-limit-meter">
                    <span className="num ai-quota-limit-pct">{live.tokens.percentLeft}%</span>
                    <QuotaRing
                      percent={live.tokens.percentLeft}
                      label="Sisa batas token per menit"
                      valueText={`${live.tokens.percentLeft}% tersisa`}
                      size="md"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {refreshError && (
            <p className="ai-quota-error" role="alert">{refreshError}</p>
          )}

          <p className="ai-quota-footnote">
            {snapshot
              ? `Diperbarui ${formatClock(snapshot.receivedAt)} · Segarkan memakai 1 permintaan`
              : 'Header RPD & TPM diperbarui tiap pesan · Segarkan memakai 1 permintaan'}
          </p>
        </section>
      </div>
    </div>
  )
}
