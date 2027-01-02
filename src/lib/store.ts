import type { AiMessage, Expense, PaymentHotkeys, Product, Sale, SaleItem, ServerNetworkStatus } from '../types'
import { normalizeProfile, type BusinessProfile } from './business'
import { markLegacyExpenses, markLegacySales } from './sampleData'
import { apiHeaders } from './apiAuth'

export type StoreData = {
  products: Product[]
  sales: Sale[]
  expenses: Expense[]
  aiMessages: AiMessage[]
  paymentHotkeys?: PaymentHotkeys
  profile?: BusinessProfile
  // Produk bawaan yang sudah dihapus; dicatat supaya tidak muncul lagi saat aplikasi dimuat ulang
  deletedProductIds?: string[]
}

export const STORE_KEY = 'globaliti_store_v1'

export const CLIENT_ID = (() => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {}
  return `client-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
})()

function storeHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return apiHeaders({ ...extra, 'x-globaliti-client': CLIENT_ID })
}

export type ApiResult<T = Record<string, unknown>> = {
  ok: boolean
  status?: number
  error?: string
  code?: string
  rev?: number
  available?: number
  productId?: string
} & Partial<T>

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: storeHeaders((init.headers as Record<string, string>) || {}),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || json.ok === false) {
      return {
        ok: false,
        status: res.status,
        error: json.error || json.message || `HTTP ${res.status}`,
        code: json.code,
        rev: typeof json.rev === 'number' ? json.rev : undefined,
        available: typeof json.available === 'number' ? json.available : undefined,
        productId: typeof json.productId === 'string' ? json.productId : undefined,
      } as ApiResult<T>
    }
    return { ...json, ok: true, status: res.status } as ApiResult<T>
  } catch {
    return { ok: false, status: 0, error: 'Tidak dapat menghubungi server' } as ApiResult<T>
  }
}

export function normalizeStoreData(source: any): Partial<StoreData> {
  if (!source || typeof source !== 'object') return {}
  const sales = (Array.isArray(source.sales) ? source.sales : []).map((sale: Sale & { operator?: string }) => {
    const { operator: _removed, ...rest } = sale
    return rest
  })
  const products = (Array.isArray(source.products) ? source.products : []).map((product: Product & Record<string, unknown>) => {
    const { category: _c, unit: _u, cost: _m, reorderPoint: _rp, ...rest } = product
    return rest
  })
  const expenses = (Array.isArray(source.expenses) ? source.expenses : []).map((expense: Expense & { category?: string }) => {
    const { category: _c, ...rest } = expense
    return rest
  })
  return {
    ...source,
    sales: markLegacySales(sales),
    products,
    expenses: markLegacyExpenses(expenses),
    profile: normalizeProfile(source.profile),
    deletedProductIds: Array.isArray(source.deletedProductIds)
      ? source.deletedProductIds.filter((id: unknown) => typeof id === 'string')
      : [],
  }
}

export function loadStore(): Partial<StoreData> {
  const raw = localStorage.getItem(STORE_KEY)
  if (!raw) return {}
  const saved = JSON.parse(raw)
  if (
    saved.version !== 1 ||
    !saved.data ||
    !['products', 'sales', 'expenses', 'aiMessages'].every((key) => Array.isArray(saved.data[key]))
  ) {
    throw new Error('Format penyimpanan tidak didukung')
  }
  return normalizeStoreData(saved.data)
}

export function saveStoreLocal(data: StoreData) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data }))
  } catch {
    // Abaikan kegagalan kuota localStorage
  }
}

export async function syncToServer(data: StoreData, expectedRev?: number): Promise<ApiResult<{ rev: number }>> {
  const body = expectedRev != null ? { expectedRev, data } : data
  return requestJson<{ rev: number }>('/api/db/store', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function saveStore(data: StoreData) {
  saveStoreLocal(data)

  // Di lingkungan pengujian otomatis (Playwright / WebDriver), isolasi data antar-worker
  // dijaga agar pengujian paralel tidak saling mengotori state server.
  if (typeof navigator !== 'undefined' && navigator.webdriver) return

  // Simpan langsung ke server SQLite lokal secara asynchronous tanpa penundaan
  syncToServer(data).catch(() => {})
}

export async function fetchServerStore(): Promise<{ ok: boolean; data?: Partial<StoreData>; empty?: boolean; isDefaultSeed?: boolean; rev?: number }> {
  try {
    const res = await fetch('/api/db/store', {
      headers: storeHeaders(),
    })
    if (!res.ok) return { ok: false }
    const json = await res.json()
    if (!json.ok) return { ok: false }
    const rev = typeof json.rev === 'number' ? json.rev : (typeof json.data?.rev === 'number' ? json.data.rev : undefined)
    if (json.empty) return { ok: true, empty: true, isDefaultSeed: Boolean(json.isDefaultSeed), rev }
    if (json.data) {
      const normalized = normalizeStoreData(json.data)
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data: normalized }))
      } catch {}
      return { ok: true, data: normalized, empty: false, isDefaultSeed: Boolean(json.isDefaultSeed), rev }
    }
    return { ok: true, empty: true, isDefaultSeed: Boolean(json.isDefaultSeed), rev }
  } catch {
    return { ok: false }
  }
}

export async function migrateLocalStoreToServer(data: StoreData): Promise<{ ok: boolean; migrated: boolean; rev?: number }> {
  try {
    const res = await fetch('/api/db/migrate', {
      method: 'POST',
      headers: storeHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(data),
    })
    const json = await res.json()
    return {
      ok: Boolean(json.ok),
      migrated: Boolean(json.ok && json.migrated),
      rev: typeof json.rev === 'number' ? json.rev : undefined,
    }
  } catch {
    return { ok: false, migrated: false }
  }
}

export function apiCreateSale(payload: { items: SaleItem[]; payment: 'Tunai' | 'QRIS'; date?: string; time?: string }) {
  return requestJson<{ rev: number; sale: Sale; products: Product[] }>('/api/db/sales', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiUpdateSale(
  saleId: string,
  payload: {
    itemUpdates?: Array<{ productId: string; quantity: number }>
    payment?: 'Tunai' | 'QRIS'
    date?: string
  }
) {
  return requestJson<{
    rev: number
    saleId: string
    deletedSale: boolean
    sale: Sale | null
    products: Product[]
  }>(`/api/db/sales/${encodeURIComponent(saleId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiCancelSaleItem(saleId: string, productId: string, quantity: number) {
  return requestJson<{
    rev: number
    saleId: string
    productId: string
    productName: string
    cancelledQty: number
    refundAmount: number
    deletedSale: boolean
    sale: Sale | null
    product: Product | null
  }>(`/api/db/sales/${encodeURIComponent(saleId)}/cancel-item`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ productId, quantity }),
  })
}

export function apiCreateProduct(payload: Partial<Product> & { name: string; barcode: string }) {
  return requestJson<{ rev: number; product: Product }>('/api/db/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiUpdateProduct(id: string, payload: Partial<Product>) {
  return requestJson<{ rev: number; product: Product }>(`/api/db/products/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiAdjustProductStock(id: string, payload: { delta?: number; setStock?: number }) {
  return requestJson<{ rev: number; product: Product }>(`/api/db/products/${encodeURIComponent(id)}/stock`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiToggleProductActive(id: string, active: boolean) {
  return requestJson<{ rev: number; product: Product }>(`/api/db/products/${encodeURIComponent(id)}/active`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active }),
  })
}

export function apiReorderProducts(ids: string[]) {
  return requestJson<{ rev: number }>('/api/db/products/reorder', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  })
}

export function apiDeleteProduct(id: string) {
  return requestJson<{ rev: number; deletedId: string; deletedProductIds: string[] }>(`/api/db/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function apiCreateExpense(payload: Omit<Expense, 'id'> & { id?: string }) {
  return requestJson<{ rev: number; expense: Expense }>('/api/db/expenses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiUpdateExpense(
  id: string,
  payload: { label?: string; amount?: number; date?: string }
) {
  return requestJson<{ rev: number; expense: Expense }>(`/api/db/expenses/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiDeleteExpense(id: string) {
  return requestJson<{ rev: number; deletedId: string }>(`/api/db/expenses/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export function apiClearSampleData() {
  return requestJson<{ rev: number }>('/api/db/clear-sample', { method: 'POST' })
}

export function apiResetAllStock() {
  return requestJson<{ rev: number }>('/api/db/reset-stock', { method: 'POST' })
}

export function apiResetFinance(restoreStock: boolean) {
  return requestJson<{ rev: number }>('/api/db/reset-finance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ restoreStock }),
  })
}

export function apiUpdateMeta(payload: {
  profile?: BusinessProfile
  paymentHotkeys?: PaymentHotkeys
  deletedProductIds?: string[]
}) {
  return requestJson<{ rev: number }>('/api/db/meta', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function apiUpsertAiMessages(messages: AiMessage[]) {
  return requestJson<{ rev: number; messages: AiMessage[] }>('/api/db/ai-messages/upsert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  })
}

export function apiClearAiMessages(welcomeMessage: AiMessage) {
  return requestJson<{ rev: number; messages: AiMessage[] }>('/api/db/ai-messages', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ welcomeMessage }),
  })
}

export async function fetchNetworkStatus(): Promise<ServerNetworkStatus | null> {
  try {
    const res = await fetch('/api/network/status', { headers: storeHeaders() })
    if (!res.ok) return null
    const json = await res.json()
    return json.ok ? (json as ServerNetworkStatus) : null
  } catch {
    return null
  }
}

const RETURN_ORIGIN_KEY = 'globaliti_return_origin'

function normalizeLocalReturnOrigin(raw: string | null): string {
  if (!raw) return ''
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    if (parsed.username || parsed.password) return ''
    const host = parsed.hostname.toLowerCase()
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') return ''
    return parsed.origin
  } catch {
    return ''
  }
}

export function captureReturnOrigin(): string {
  if (typeof window === 'undefined') return ''
  try {
    const url = new URL(window.location.href)
    const raw = url.searchParams.get('returnTo')
    if (raw !== null) {
      const valid = normalizeLocalReturnOrigin(raw)
      if (valid) sessionStorage.setItem(RETURN_ORIGIN_KEY, valid)
      url.searchParams.delete('returnTo')
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
      if (valid) return valid
    }
    return normalizeLocalReturnOrigin(sessionStorage.getItem(RETURN_ORIGIN_KEY))
  } catch {
    return ''
  }
}

export function getReturnOrigin(): string {
  if (typeof window === 'undefined') return ''
  try {
    return normalizeLocalReturnOrigin(sessionStorage.getItem(RETURN_ORIGIN_KEY))
  } catch {
    return ''
  }
}

export function clearReturnOrigin(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(RETURN_ORIGIN_KEY)
  } catch {}
}

export async function probeRemoteServer(url: string): Promise<{
  ok: boolean
  url?: string
  rev?: number
  error?: string
}> {
  try {
    const res = await fetch('/api/network/probe', {
      method: 'POST',
      headers: storeHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ url }),
    })
    const json = await res.json().catch(() => null)
    if (!res.ok) {
      return { ok: false, error: json?.error || `Permintaan gagal (HTTP ${res.status})` }
    }
    return json && typeof json === 'object' ? json : { ok: false, error: 'Respons server tidak valid.' }
  } catch {
    return { ok: false, error: 'Gagal menghubungi server lokal untuk memeriksa alamat.' }
  }
}

export type StoreEventPayload = {
  rev: number
  scope?: string
  clientId?: string
  ts?: number
}

export function subscribeStoreEvents(handlers: {
  onReady?: (payload: { rev: number }) => void
  onChange?: (payload: StoreEventPayload) => void
  onConnectionChange?: (connected: boolean) => void
}): () => void {
  if (typeof EventSource === 'undefined') return () => {}
  const source = new EventSource('/api/db/events')

  source.addEventListener('open', () => {
    handlers.onConnectionChange?.(true)
  })

  source.addEventListener('ready', (event) => {
    handlers.onConnectionChange?.(true)
    try {
      const data = JSON.parse((event as MessageEvent).data)
      if (typeof data?.rev === 'number') handlers.onReady?.({ rev: data.rev })
    } catch {}
  })

  source.addEventListener('change', (event) => {
    try {
      const data = JSON.parse((event as MessageEvent).data)
      if (typeof data?.rev === 'number') handlers.onChange?.(data as StoreEventPayload)
    } catch {}
  })

  source.addEventListener('error', () => {
    handlers.onConnectionChange?.(false)
  })

  return () => {
    source.close()
  }
}

export interface BackupSlotItem {
  slot: number
  dayName: string
  label: string
  filename: string
  exists: boolean
  isToday: boolean
  size: number
  date: string | null
  timestamp: string | null
}

export interface BackupListResult {
  ok: boolean
  todaySlot: number
  todayDayName: string
  totalBackupsRun: number
  lastRunDate: string | null
  slots: BackupSlotItem[]
}

export async function fetchBackupList(): Promise<BackupListResult | null> {
  try {
    const res = await fetch('/api/db/backups', { headers: storeHeaders() })
    if (!res.ok) return null
    const json = await res.json()
    return json.ok ? json : null
  } catch {
    return null
  }
}

export async function runDailyBackup(): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch('/api/db/backups/run', {
      method: 'POST',
      headers: storeHeaders({ 'Content-Type': 'application/json' }),
      body: '{}',
    })
    if (!res.ok) return { ok: false }
    const json = await res.json()
    return json
  } catch {
    return { ok: false }
  }
}
