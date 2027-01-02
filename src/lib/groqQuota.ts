import { apiHeaders } from './apiAuth'

export const GROQ_QUOTA_STORAGE_KEY = 'globaliti_groq_quota_v1'
export const CONTEXT_BUDGET_CHARS = 64_000
export const CONTEXT_BUDGET_TOKENS = Math.round(CONTEXT_BUDGET_CHARS / 4)

export type GroqRateLimitSnapshot = {
  model: string
  receivedAt: number
  limitRequests: number | null
  remainingRequests: number | null
  resetRequestsMs: number | null
  limitTokens: number | null
  remainingTokens: number | null
  resetTokensMs: number | null
  retryAfterMs: number | null
}

export type GroqQuotaStore = {
  lastActiveModel: string | null
  byModel: Record<string, GroqRateLimitSnapshot>
}

export type ContextWindowEstimate = {
  instructionsChars: number
  conversationChars: number
  budgetChars?: number
}

const emptyStore = (): GroqQuotaStore => ({ lastActiveModel: null, byModel: {} })

const parseNonNegativeNumber = (raw: unknown): number | null => {
  if (raw === null || raw === undefined || raw === '') return null
  const num = Number(raw)
  return Number.isFinite(num) && num >= 0 ? num : null
}

// Parses Groq duration headers like "2h24m0s", "2m59.56s", "7.66s", "105ms", "1d2h", or bare seconds "2".
export function parseGroqDurationMs(raw: unknown): number | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim().toLowerCase()
  if (!text) return null
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const secs = Number(text)
    return Number.isFinite(secs) && secs >= 0 ? Math.round(secs * 1000) : null
  }
  const unitMs: Record<string, number> = {
    d: 86_400_000,
    h: 3_600_000,
    m: 60_000,
    s: 1_000,
    ms: 1,
  }
  const re = /(\d+(?:\.\d+)?)(ms|d|h|m|s)/g
  let total = 0
  let matched = false
  let consumed = ''
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    matched = true
    consumed += m[0]
    total += Number(m[1]) * unitMs[m[2]]
  }
  if (!matched || consumed !== text) return null
  return Number.isFinite(total) && total >= 0 ? Math.round(total) : null
}

function snapshotFromHeaderMap(
  getHeader: (name: string) => string | null,
  fallbackModel: string,
  receivedAt: number
): GroqRateLimitSnapshot | null {
  const limitRequests = parseNonNegativeNumber(getHeader('x-ratelimit-limit-requests'))
  const remainingRequests = parseNonNegativeNumber(getHeader('x-ratelimit-remaining-requests'))
  const resetRequestsMs = parseGroqDurationMs(getHeader('x-ratelimit-reset-requests'))
  const limitTokens = parseNonNegativeNumber(getHeader('x-ratelimit-limit-tokens'))
  const remainingTokens = parseNonNegativeNumber(getHeader('x-ratelimit-remaining-tokens'))
  const resetTokensMs = parseGroqDurationMs(getHeader('x-ratelimit-reset-tokens'))
  const retryAfterMs = parseGroqDurationMs(getHeader('retry-after'))

  const hasAny =
    limitRequests !== null ||
    remainingRequests !== null ||
    resetRequestsMs !== null ||
    limitTokens !== null ||
    remainingTokens !== null ||
    resetTokensMs !== null ||
    retryAfterMs !== null

  if (!hasAny) return null

  const modelHeader = getHeader('x-globaliti-model')
  const model = (modelHeader && modelHeader.trim()) || fallbackModel || 'groq'

  return {
    model,
    receivedAt,
    limitRequests,
    remainingRequests,
    resetRequestsMs,
    limitTokens,
    remainingTokens,
    resetTokensMs,
    retryAfterMs,
  }
}

export function parseGroqRateLimitHeaders(
  headers: Headers,
  fallbackModel: string,
  now = Date.now()
): GroqRateLimitSnapshot | null {
  return snapshotFromHeaderMap((name) => headers.get(name), fallbackModel, now)
}

export function parseGroqRateLimitPayload(raw: unknown): GroqRateLimitSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as { model?: unknown; receivedAt?: unknown; headers?: unknown }
  if (typeof rec.model !== 'string' || !rec.model.trim()) return null
  if (!rec.headers || typeof rec.headers !== 'object' || Array.isArray(rec.headers)) return null
  const map = rec.headers as Record<string, unknown>
  const receivedAt = typeof rec.receivedAt === 'number' && Number.isFinite(rec.receivedAt) ? rec.receivedAt : Date.now()
  return snapshotFromHeaderMap(
    (name) => (typeof map[name] === 'string' ? (map[name] as string) : null),
    rec.model.trim(),
    receivedAt
  )
}

export function loadGroqQuotaStore(): GroqQuotaStore {
  try {
    const raw = window.localStorage.getItem(GROQ_QUOTA_STORAGE_KEY)
    if (!raw) return emptyStore()
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyStore()
    const byModel: Record<string, GroqRateLimitSnapshot> = {}
    if (parsed.byModel && typeof parsed.byModel === 'object' && !Array.isArray(parsed.byModel)) {
      for (const [key, val] of Object.entries(parsed.byModel)) {
        if (!val || typeof val !== 'object' || Array.isArray(val)) continue
        const s = val as Partial<GroqRateLimitSnapshot>
        if (typeof s.model !== 'string' || typeof s.receivedAt !== 'number') continue
        byModel[key] = {
          model: s.model,
          receivedAt: s.receivedAt,
          limitRequests: parseNonNegativeNumber(s.limitRequests),
          remainingRequests: parseNonNegativeNumber(s.remainingRequests),
          resetRequestsMs: parseNonNegativeNumber(s.resetRequestsMs),
          limitTokens: parseNonNegativeNumber(s.limitTokens),
          remainingTokens: parseNonNegativeNumber(s.remainingTokens),
          resetTokensMs: parseNonNegativeNumber(s.resetTokensMs),
          retryAfterMs: parseNonNegativeNumber(s.retryAfterMs),
        }
      }
    }
    const lastActiveModel = typeof parsed.lastActiveModel === 'string' && byModel[parsed.lastActiveModel]
      ? parsed.lastActiveModel
      : Object.keys(byModel)[0] || null
    return { lastActiveModel, byModel }
  } catch {
    return emptyStore()
  }
}

export function saveGroqQuotaSnapshot(snapshot: GroqRateLimitSnapshot): GroqQuotaStore {
  const current = loadGroqQuotaStore()
  const next: GroqQuotaStore = {
    lastActiveModel: snapshot.model,
    byModel: {
      ...current.byModel,
      [snapshot.model]: snapshot,
    },
  }
  try {
    window.localStorage.setItem(GROQ_QUOTA_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // storage unavailable or full — keep in-memory state working
  }
  return next
}

export function saveGroqQuotaMap(rateLimits: unknown): GroqQuotaStore | null {
  if (!rateLimits || typeof rateLimits !== 'object' || Array.isArray(rateLimits)) return null
  let latest: GroqQuotaStore | null = null
  for (const raw of Object.values(rateLimits as Record<string, unknown>)) {
    const snap = parseGroqRateLimitPayload(raw)
    if (snap) latest = saveGroqQuotaSnapshot(snap)
  }
  return latest
}

export type QuotaWindowState = {
  available: boolean
  limit: number | null
  remaining: number | null
  percentLeft: number | null
  resetInMs: number | null
  hasReset: boolean
}

function computeWindow(
  limit: number | null,
  remaining: number | null,
  resetMs: number | null,
  receivedAt: number,
  now: number
): QuotaWindowState {
  if (limit === null || limit <= 0 || remaining === null) {
    return { available: false, limit, remaining, percentLeft: null, resetInMs: null, hasReset: false }
  }
  const resetAt = resetMs !== null ? receivedAt + resetMs : null
  const resetInMs = resetAt !== null ? Math.max(0, resetAt - now) : null
  const hasReset = resetAt !== null && now >= resetAt
  const effectiveRemaining = hasReset ? limit : Math.min(limit, Math.max(0, remaining))
  const percentLeft = Math.round((effectiveRemaining / limit) * 100)
  return {
    available: true,
    limit,
    remaining: effectiveRemaining,
    percentLeft: Math.min(100, Math.max(0, percentLeft)),
    resetInMs,
    hasReset,
  }
}

export function computeLiveQuotaState(snapshot: GroqRateLimitSnapshot | null, now = Date.now()) {
  if (!snapshot) {
    return {
      requests: computeWindow(null, null, null, 0, now),
      tokens: computeWindow(null, null, null, 0, now),
      summaryPercent: null as number | null,
    }
  }
  const requests = computeWindow(
    snapshot.limitRequests,
    snapshot.remainingRequests,
    snapshot.resetRequestsMs,
    snapshot.receivedAt,
    now
  )
  const tokens = computeWindow(
    snapshot.limitTokens,
    snapshot.remainingTokens,
    snapshot.resetTokensMs,
    snapshot.receivedAt,
    now
  )
  // Ring button prioritizes daily quota (RPD); falls back to TPM if RPD is absent.
  const summaryPercent = requests.percentLeft ?? tokens.percentLeft
  return { requests, tokens, summaryPercent }
}

export function formatResetCountdown(ms: number | null): string {
  if (ms === null) return 'Waktu reset belum tersedia'
  if (ms <= 0) return 'Sudah direset'
  if (ms < 1000) return 'Reset < 1 dtk'
  const totalSec = Math.ceil(ms / 1000)
  if (totalSec < 60) return `Reset dalam ${totalSec} dtk`
  const days = Math.floor(totalSec / 86_400)
  const hours = Math.floor((totalSec % 86_400) / 3_600)
  const minutes = Math.floor((totalSec % 3_600) / 60)
  const seconds = totalSec % 60
  if (days > 0) return hours > 0 ? `Reset dalam ${days}h ${hours}j` : `Reset dalam ${days}h`
  if (hours > 0) return minutes > 0 ? `Reset dalam ${hours}j ${minutes}m` : `Reset dalam ${hours}j`
  return seconds > 0 ? `Reset dalam ${minutes}m ${seconds}d` : `Reset dalam ${minutes}m`
}

export function estimateTokensFromChars(chars: number): number {
  return Math.max(0, Math.ceil(chars / 4))
}

export function formatCompactTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens)
  const k = tokens / 1000
  return `${k >= 10 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')}K`
}

export function quotaToneClass(percentLeft: number | null): 'is-empty' | 'is-ok' | 'is-warn' | 'is-low' {
  if (percentLeft === null) return 'is-empty'
  if (percentLeft < 20) return 'is-low'
  if (percentLeft < 50) return 'is-warn'
  return 'is-ok'
}

export async function refreshGroqQuota(preferredModel?: string): Promise<{
  ok: boolean
  store: GroqQuotaStore
  message?: string
}> {
  try {
    const res = await fetch('/api/groq/test', {
      method: 'POST',
      headers: apiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(
        preferredModel ? { model: preferredModel, singleModel: true } : {}
      ),
    })
    const data = await res.json().catch(() => ({}))
    const updatedStore = saveGroqQuotaMap(data.rateLimits) || loadGroqQuotaStore()
    if (!res.ok) {
      return { ok: false, store: updatedStore, message: data.message || 'Gagal memperbarui kuota Groq' }
    }
    if (!data.ok) {
      return { ok: false, store: updatedStore, message: data.message || 'Gagal memperbarui kuota Groq' }
    }
    return { ok: true, store: updatedStore }
  } catch {
    return { ok: false, store: loadGroqQuotaStore(), message: 'Server lokal tidak dapat diakses' }
  }
}
