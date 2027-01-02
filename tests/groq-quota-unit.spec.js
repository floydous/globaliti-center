import { test, expect } from '@playwright/test'
import {
  parseGroqDurationMs,
  parseGroqRateLimitHeaders,
  parseGroqRateLimitPayload,
  computeLiveQuotaState,
  formatResetCountdown,
  estimateTokensFromChars,
  formatCompactTokens,
  quotaToneClass,
} from '../src/lib/groqQuota.ts'

test('parseGroqDurationMs parses Groq reset strings and bare seconds', () => {
  expect(parseGroqDurationMs('2h24m0s')).toBe(8_640_000)
  expect(parseGroqDurationMs('2m59.56s')).toBe(179_560)
  expect(parseGroqDurationMs('7.66s')).toBe(7_660)
  expect(parseGroqDurationMs('105ms')).toBe(105)
  expect(parseGroqDurationMs('1d2h')).toBe(93_600_000)
  expect(parseGroqDurationMs('4')).toBe(4_000)
  expect(parseGroqDurationMs('')).toBeNull()
  expect(parseGroqDurationMs('invalid')).toBeNull()
  expect(parseGroqDurationMs(null)).toBeNull()
})

test('parseGroqRateLimitHeaders extracts RPD/TPM/retry-after and model header', () => {
  const headers = new Headers({
    'x-ratelimit-limit-requests': '100',
    'x-ratelimit-remaining-requests': '90',
    'x-ratelimit-reset-requests': '2h24m0s',
    'x-ratelimit-limit-tokens': '8000',
    'x-ratelimit-remaining-tokens': '7986',
    'x-ratelimit-reset-tokens': '105ms',
    'x-globaliti-model': 'qwen/qwen3.8-27b',
  })
  const snap = parseGroqRateLimitHeaders(headers, 'fallback-model', 1_000_000)
  expect(snap).toEqual({
    model: 'qwen/qwen3.8-27b',
    receivedAt: 1_000_000,
    limitRequests: 100,
    remainingRequests: 90,
    resetRequestsMs: 8_640_000,
    limitTokens: 8000,
    remainingTokens: 7986,
    resetTokensMs: 105,
    retryAfterMs: null,
  })
  expect(parseGroqRateLimitHeaders(new Headers(), 'm', 1)).toBeNull()
})

test('parseGroqRateLimitPayload handles test endpoint payload shape', () => {
  const snap = parseGroqRateLimitPayload({
    model: 'openai/gpt-oss-120b',
    receivedAt: 5000,
    headers: {
      'x-ratelimit-limit-requests': '1000',
      'x-ratelimit-remaining-requests': '0',
      'x-ratelimit-reset-requests': '1m30s',
      'retry-after': '12',
    },
  })
  expect(snap?.model).toBe('openai/gpt-oss-120b')
  expect(snap?.remainingRequests).toBe(0)
  expect(snap?.retryAfterMs).toBe(12_000)
  expect(parseGroqRateLimitPayload({ model: '', headers: {} })).toBeNull()
})

test('computeLiveQuotaState ticks countdown and resets to full after window elapses', () => {
  const snap = {
    model: 'qwen/qwen3.8-27b',
    receivedAt: 10_000,
    limitRequests: 100,
    remainingRequests: 40,
    resetRequestsMs: 60_000,
    limitTokens: 8000,
    remainingTokens: 1000,
    resetTokensMs: 5_000,
    retryAfterMs: null,
  }
  const mid = computeLiveQuotaState(snap, 12_000)
  expect(mid.requests.percentLeft).toBe(40)
  expect(mid.requests.resetInMs).toBe(58_000)
  expect(mid.requests.hasReset).toBe(false)
  expect(mid.tokens.percentLeft).toBe(13)
  expect(mid.summaryPercent).toBe(40)

  const afterTpm = computeLiveQuotaState(snap, 16_000)
  expect(afterTpm.tokens.hasReset).toBe(true)
  expect(afterTpm.tokens.percentLeft).toBe(100)
  expect(afterTpm.tokens.remaining).toBe(8000)
  expect(afterTpm.requests.percentLeft).toBe(40)

  const afterAll = computeLiveQuotaState(snap, 80_000)
  expect(afterAll.requests.hasReset).toBe(true)
  expect(afterAll.requests.percentLeft).toBe(100)
  expect(afterAll.summaryPercent).toBe(100)
})

test('format helpers output clean Indonesian labels and semantic tones', () => {
  expect(formatResetCountdown(null)).toBe('Waktu reset belum tersedia')
  expect(formatResetCountdown(0)).toBe('Sudah direset')
  expect(formatResetCountdown(105)).toBe('Reset < 1 dtk')
  expect(formatResetCountdown(12_000)).toBe('Reset dalam 12 dtk')
  expect(formatResetCountdown(8_640_000)).toBe('Reset dalam 2j 24m')
  expect(formatResetCountdown(93_600_000)).toBe('Reset dalam 1h 2j')
  expect(estimateTokensFromChars(10)).toBe(3)
  expect(formatCompactTokens(850)).toBe('850')
  expect(formatCompactTokens(3450)).toBe('3.5K')
  expect(formatCompactTokens(16000)).toBe('16K')
  expect(quotaToneClass(null)).toBe('is-empty')
  expect(quotaToneClass(10)).toBe('is-low')
  expect(quotaToneClass(35)).toBe('is-warn')
  expect(quotaToneClass(80)).toBe('is-ok')
})
