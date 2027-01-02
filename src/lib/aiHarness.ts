import type { AiAction, AiMessage, Expense, PaymentHotkeys, Product, Sale } from '../types.ts'
import { generateEan13 } from './barcode.ts'
import { costRatio, type BusinessProfile } from './business.ts'
import { groupSalesByDay, localDateKey } from './dailySales.ts'
import { estimateCost } from './hpp.ts'

export const MAX_AI_AMOUNT = 1_000_000_000
export const MAX_OPENING_CASH = 1_000_000_000_000
export const AI_HOTKEY_PATTERN = /^(F([1-9]|1[0-2])|[A-Za-z0-9])$/
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
export const MAX_HISTORY_MESSAGES = 6
export const MAX_HISTORY_ITEM_CHARS = 600
export const MAX_HISTORY_TOTAL_CHARS = 2_400
export const MAX_USER_INPUT_CHARS = 2_000
export const MAX_AI_COMPLETION_TOKENS = 1_200
export const MAX_READ_TOOL_ROUNDS = 4
export const MAX_READ_RESULT_CHARS = 8_000
export const MAX_INLINE_PRODUCTS = 45
export const MAX_INLINE_SALES = 8
export const MAX_INLINE_EXPENSES = 5

export const GROQ_FALLBACK_CHAIN = [
  'qwen/qwen3.8-27b',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
] as const

export const MODEL_CAPABILITIES: Record<string, { parallelToolCalls: boolean }> = {
  'qwen/qwen3.8-27b': { parallelToolCalls: true },
  'openai/gpt-oss-120b': { parallelToolCalls: false },
  'openai/gpt-oss-20b': { parallelToolCalls: false },
}

export const formatRupiah = (value: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(value)

export const numericSaleId = (id: string) => Number(String(id || '').replace(/\D/g, '')) || 0

// Deterministic newest-first ordering so daily_sales stockBefore/stockAfter never invert
// when two receipts share the same date and minute or mix ":" and "." time separators.
export function sortSalesNewestFirst(sales: Sale[]): Sale[] {
  return [...sales].sort(
    (a, b) =>
      (b.date || '').localeCompare(a.date || '') ||
      numericSaleId(b.id) - numericSaleId(a.id) ||
      (b.time || '').localeCompare(a.time || '') ||
      b.id.localeCompare(a.id)
  )
}

export function sortExpensesNewestFirst(expenses: Expense[]): Expense[] {
  return [...expenses].sort(
    (a, b) => (b.date || '').localeCompare(a.date || '') || b.id.localeCompare(a.id)
  )
}

// ===== Strict runtime validators (zero JS null/boolean/"" coercion traps) =====

export function isStrictFiniteInt(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  )
}

export function isStrictFiniteNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function isStrictString(value: unknown, maxLen: number, allowEmpty = false): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!allowEmpty && !trimmed) return false
  return trimmed.length <= maxLen
}

export function isValidIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d
}

// Accepts exact ID (TRX-0006) or pure numeric / TRX / nota prefix; NEVER matches "p6" or "2026-12-06".
export function resolveSaleById(sales: Sale[], rawId: unknown): Sale | undefined {
  if (typeof rawId !== 'string') return undefined
  const clean = rawId.trim()
  if (!clean) return undefined
  const exact = sales.find((s) => s.id.toLowerCase() === clean.toLowerCase())
  if (exact) return exact
  const match = clean.match(/^(?:(?:trx|nota)[-_\s]*)?0*(\d{1,6})$/i)
  if (!match) return undefined
  const num = Number(match[1])
  if (!Number.isFinite(num) || num <= 0) return undefined
  return sales.find((s) => numericSaleId(s.id) === num)
}

// Compact 10-tool OpenAI-compatible catalog (R-TOOL-01..11).
// update_price is consolidated into manage_product(operation="update", price=...) to eliminate routing overlap.
export const GROQ_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'query_store_data',
      description:
        'Reads live store data immediately (no approval card). Datasets: sales (newest first, payment filter, totals), daily_sales (newest day, stockBefore/stockAfter), expenses (newest first, totalAmount), products (sortable, low_stock_max, barcodes, deletedProductIds), finance_summary (Laba Rugi, Neraca, paymentBreakdown, topSelling), settings_and_status (profile, hotkeys, backups, Tailscale, masked Groq). Do NOT use to write; use the matching write tool.',
      parameters: {
        type: 'object',
        properties: {
          dataset: { type: 'string', enum: ['sales', 'daily_sales', 'expenses', 'products', 'finance_summary', 'settings_and_status'], description: 'Dataset name.' },
          date_from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Start YYYY-MM-DD (incl.).' },
          date_to: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'End YYYY-MM-DD (incl.).' },
          search: { type: 'string', description: 'Substring filter (ID/name/barcode/label).' },
          payment: { type: 'string', enum: ['Tunai', 'QRIS'], description: 'Sales payment filter.' },
          include_inactive: { type: 'boolean', description: 'Products: include inactive (default true).' },
          low_stock_max: { type: 'integer', minimum: 0, maximum: MAX_AI_AMOUNT, description: 'Products: stock <= value.' },
          sort: { type: 'string', enum: ['stock_asc', 'stock_desc', 'price_asc', 'price_desc', 'name_asc', 'sold_desc'], description: 'Products sort.' },
          limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Max rows (default 25).' },
          offset: { type: 'integer', minimum: 0, maximum: 100000, description: 'Row offset (default 0).' },
        },
        required: ['dataset'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'record_sale',
      description:
        'Proposes card to log a new sale and deduct stock. Do NOT use to edit/cancel an existing receipt (use manage_sale), restock/damage/opname (use adjust_stock), or expenses (use record_expense).',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            description: 'Sold items.',
            items: {
              type: 'object',
              properties: {
                product_id: { type: 'string', description: 'Catalog ID, e.g. p1.' },
                quantity: { type: 'integer', minimum: 1, maximum: 10000, description: 'Units (1-10000, <= stock).' },
              },
              required: ['product_id', 'quantity'],
              additionalProperties: false,
            },
          },
          payment: { type: 'string', enum: ['Tunai', 'QRIS'], description: 'Tunai or QRIS.' },
        },
        required: ['items', 'payment'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_sale',
      description:
        'Proposes one confirmation card per matched receipt to edit or cancel existing receipts (e.g. ["TRX-0006"] or ["0006"]), syncing stock and total. Ops: set_item_quantity (0 removes), cancel_item, cancel_receipt (restores all items), change_payment, change_date. Do NOT use for new sales (use record_sale) or non-receipt stock edits (use adjust_stock).',
      parameters: {
        type: 'object',
        properties: {
          sale_id: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200, description: 'One or more receipt IDs, e.g. ["TRX-0006", "0007"].' },
          operation: { type: 'string', enum: ['set_item_quantity', 'cancel_item', 'cancel_receipt', 'change_payment', 'change_date'], description: 'Edit op.' },
          product_id: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 100, description: 'One or more product IDs for set_item_quantity/cancel_item, e.g. ["p1", "p5"].' },
          quantity: { type: 'integer', minimum: 0, maximum: 10000, description: 'Target qty (0 removes) or return qty (>=1), applied per matched item.' },
          payment: { type: 'string', enum: ['Tunai', 'QRIS'], description: 'New method.' },
          date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Calendar YYYY-MM-DD.' },
        },
        required: ['sale_id', 'operation'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'adjust_stock',
      description:
        'Proposes one confirmation card per product to adjust stock (+/-) for restock, damage/loss, or opname. Applies the same delta and reason to every ID in product_id. Do NOT use for sales (use record_sale), receipt edits (use manage_sale), expenses (use record_expense), or catalog edits (use manage_product).',
      parameters: {
        type: 'object',
        properties: {
          product_id: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200, description: 'One or more catalog IDs, e.g. ["p1", "p2"].' },
          delta: { type: 'integer', minimum: -100000, maximum: 100000, description: 'Non-zero delta; final stock >= 0.' },
          reason: { type: 'string', description: 'Indonesian reason (1-120 chars).' },
        },
        required: ['product_id', 'delta', 'reason'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'record_expense',
      description:
        'Proposes card to log a new operating expense. Do NOT use for sales (use record_sale), stock edits (use adjust_stock), or editing/deleting an existing expense (use manage_expense).',
      parameters: {
        type: 'object',
        properties: {
          description: { type: 'string', description: 'Indonesian label (1-120 chars).' },
          amount: { type: 'integer', minimum: 1, maximum: MAX_AI_AMOUNT, description: 'Rupiah int (1-1e9).' },
        },
        required: ['description', 'amount'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_expense',
      description:
        'Proposes one confirmation card per expense ID to update or delete existing expenses in a single call. Applies supplied update fields to every ID in expense_id. Do NOT use for new expenses (use record_expense).',
      parameters: {
        type: 'object',
        properties: {
          expense_id: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200, description: 'One or more expense IDs, e.g. ["exp-1", "exp-2"].' },
          operation: { type: 'string', enum: ['update', 'delete'], description: 'update or delete.' },
          description: { type: 'string', description: 'Label (1-120 chars).' },
          amount: { type: 'integer', minimum: 1, maximum: MAX_AI_AMOUNT, description: 'Rupiah int (1-1e9).' },
          date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Calendar YYYY-MM-DD.' },
        },
        required: ['expense_id', 'operation'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'manage_product',
      description:
        'Proposes confirmation card(s) to create one product, or update (name/barcode/price/absolute stock), set_active, or delete one or more catalog products. Applies supplied update fields or active status to every ID in product_id; barcode updates require a single ID. Do NOT use for relative stock deltas/opname (use adjust_stock) or sales (use record_sale).',
      parameters: {
        type: 'object',
        properties: {
          operation: { type: 'string', enum: ['create', 'update', 'set_active', 'delete'], description: 'Catalog op.' },
          product_id: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200, description: 'One or more catalog IDs for update/set_active/delete, e.g. ["p1", "p2"]. Omit for create.' },
          name: { type: 'string', description: 'Name (1-100 create, 1-200 update).' },
          barcode: { type: 'string', description: 'Unique barcode (1-100; auto EAN-13 if omitted on create; single ID only on update).' },
          price: { type: 'integer', minimum: 0, maximum: MAX_AI_AMOUNT, description: 'Rupiah int (0-1e9).' },
          stock: { type: 'integer', minimum: 0, maximum: MAX_AI_AMOUNT, description: 'Int (0-1e9; default 0 create).' },
          active: { type: 'boolean', description: 'POS visibility (set_active).' },
        },
        required: ['operation'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_payment_hotkeys',
      description:
        'Proposes card to change distinct POS shortcuts for Tunai and QRIS. Do NOT use for sales (use record_sale) or profile edits (use update_profile).',
      parameters: {
        type: 'object',
        properties: {
          tunai: { type: 'string', pattern: '^(F([1-9]|1[0-2])|[A-Za-z0-9])$', description: 'Alphanumeric or F1-F12.' },
          qris: { type: 'string', pattern: '^(F([1-9]|1[0-2])|[A-Za-z0-9])$', description: 'Alphanumeric or F1-F12, != tunai.' },
        },
        required: ['tunai', 'qris'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_profile',
      description:
        'Proposes card to update store profile or accounting params (omit unchanged fields, never pass null). Do NOT use for hotkeys (use update_payment_hotkeys), sales, or expenses.',
      parameters: {
        type: 'object',
        properties: {
          unit_name: { type: 'string', description: 'Unit name (1-160 chars).' },
          school_name: { type: 'string', description: 'School (max 300 chars).' },
          foundation_name: { type: 'string', description: 'Foundation (max 300 chars).' },
          address: { type: 'string', description: 'Address (max 300 chars).' },
          phone: { type: 'string', description: 'Phone (max 300 chars).' },
          email: { type: 'string', description: 'Email (max 300 chars).' },
          website: { type: 'string', description: 'Website (max 300 chars).' },
          opening_cash: { type: 'integer', minimum: 0, maximum: MAX_OPENING_CASH, description: 'Rupiah int (0-1e12).' },
          cost_ratio_percent: { type: 'number', minimum: 0, maximum: 100, description: 'HPP percent (0-100).' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_maintenance_action',
      description:
        'Proposes card for run_backup, clear_sample_data, reset_all_stock, or reset_finance. Do NOT use for one product or expense (use manage_product or manage_expense).',
      parameters: {
        type: 'object',
        properties: {
          operation: { type: 'string', enum: ['run_backup', 'clear_sample_data', 'reset_all_stock', 'reset_finance'], description: 'Maintenance op.' },
          restore_stock: { type: 'boolean', description: 'reset_finance: restore stock (default true).' },
        },
        required: ['operation'],
        additionalProperties: false,
      },
    },
  },
] as const

export const WRITE_ONLY_GROQ_TOOLS = GROQ_TOOLS.filter((t) => t.function.name !== 'query_store_data')

export const TEXT_ACTION_FALLBACK_GUIDE = `
### Fallback Text Action Format
Use a fenced \`\`\`action JSON block ONLY when requesting a change; omit it for plain Q&A.
- record_sale: {"type":"record_sale","items":[{"product_id":"p1","quantity":2}],"payment":"Tunai"}
- manage_sale: {"type":"manage_sale","sale_id":["TRX-0006"],"operation":"set_item_quantity","product_id":["p5"],"quantity":4}
- adjust_stock: {"type":"adjust_stock","product_id":["p2"],"delta":4,"reason":"Stok masuk"}
- record_expense: {"type":"record_expense","description":"Beli kertas HVS","amount":50000}
- manage_expense: {"type":"manage_expense","expense_id":["exp-1"],"operation":"delete"}
- update_price: {"type":"update_price","product_id":["p1"],"new_price":9000}
- manage_product: {"type":"manage_product","operation":"create","name":"Oreo Cup","price":7000,"stock":10}
- update_payment_hotkeys: {"type":"update_payment_hotkeys","tunai":"1","qris":"2"}
- update_profile: {"type":"update_profile","opening_cash":500000}
- run_maintenance_action: {"type":"run_maintenance_action","operation":"run_backup"}`

// ===== Validation & Action Parsing =====

export type ActionContext = {
  products: Product[]
  sales: Sale[]
  expenses: Expense[]
}

export type ParseActionResult =
  | { action: AiAction; actions: AiAction[]; error?: undefined }
  | { action?: undefined; actions?: undefined; error: string }

function parseStringIdList(
  value: unknown,
  fieldName: string,
  maxItems = 200
): { ids: string[]; error?: undefined } | { ids?: undefined; error: string } {
  if (!Array.isArray(value)) {
    return { error: `${fieldName} must be an array of non-empty strings, e.g. ["id-1"]` }
  }
  if (value.length === 0 || value.length > maxItems) {
    return { error: `${fieldName} must contain 1 to ${maxItems} entries` }
  }
  const seen = new Set<string>()
  const ids: string[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) {
      return { error: `${fieldName} entries must be non-empty strings` }
    }
    const clean = item.trim()
    if (!seen.has(clean)) {
      seen.add(clean)
      ids.push(clean)
    }
  }
  return { ids }
}

function okActions(actions: AiAction[]): ParseActionResult {
  return { action: actions[0], actions }
}

function actionIdFor(fallbackId: string, index: number, total: number): string {
  return total === 1 ? fallbackId : `${fallbackId}-${index}`
}

export function parseValidatedAction(
  name: string,
  parsed: unknown,
  fallbackId: string,
  ctx: ActionContext
): ParseActionResult {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { error: 'arguments must be a JSON object' }
  }
  const p = parsed as Record<string, unknown>
  const { products, sales, expenses } = ctx

  if (name === 'record_sale') {
    let rawItems: unknown[] = []
    if (Array.isArray(p.items) && p.items.length > 0) {
      rawItems = p.items
    } else if ((p.product_id !== undefined || p.productId !== undefined) && p.quantity !== undefined) {
      rawItems = [{ product_id: p.product_id ?? p.productId, quantity: p.quantity }]
    }
    if (rawItems.length === 0 || rawItems.length > 100) return { error: 'items must contain 1 to 100 entries' }
    const saleItems: Array<{ productId: string; quantity: number; price: number }> = []
    const qtyByProduct = new Map<string, number>()
    for (const rawIt of rawItems) {
      if (!rawIt || typeof rawIt !== 'object' || Array.isArray(rawIt)) return { error: 'invalid sale item object' }
      const it = rawIt as Record<string, unknown>
      const rawPid = it.product_id ?? it.productId
      if (typeof rawPid !== 'string' || !rawPid.trim()) return { error: 'product_id must be a non-empty string' }
      const pid = rawPid.trim()
      if (!isStrictFiniteInt(it.quantity, 1, 10000)) return { error: `quantity for ${pid} must be an integer 1-10000` }
      const prod = products.find((item) => item.id === pid)
      if (!prod) return { error: `product ${pid} not found` }
      const nextQty = (qtyByProduct.get(prod.id) ?? 0) + it.quantity
      if (nextQty > prod.stock) return { error: `insufficient stock for ${prod.name} (available ${prod.stock})` }
      qtyByProduct.set(prod.id, nextQty)
      saleItems.push({ productId: prod.id, quantity: it.quantity, price: prod.price })
    }
    if (p.payment !== 'Tunai' && p.payment !== 'QRIS') return { error: 'payment must be Tunai or QRIS' }
    const total = saleItems.reduce((s, it) => s + it.price * it.quantity, 0)
    const payment: 'Tunai' | 'QRIS' = p.payment
    return okActions([{
      id: fallbackId,
      action: 'record_sale',
      description:
        typeof p.description === 'string' && p.description.trim()
          ? p.description.trim().slice(0, 140)
          : `Catat transaksi penjualan ${saleItems.length} produk (${formatRupiah(total)}) via ${payment}`,
      params: { items: saleItems, payment },
      status: 'pending',
    }])
  }

  if (name === 'manage_sale') {
    const parsedSaleIds = parseStringIdList(p.sale_id ?? p.saleId, 'sale_id', 200)
    if (!parsedSaleIds.ids) return { error: parsedSaleIds.error }
    const seenSales = new Set<string>()
    const targetSales: Sale[] = []
    for (const rawSid of parsedSaleIds.ids) {
      const resolved = resolveSaleById(sales, rawSid)
      if (!resolved) return { error: `sale_id ${rawSid} not found; pass exact receipt IDs such as ["TRX-0006"]` }
      if (!seenSales.has(resolved.id)) {
        seenSales.add(resolved.id)
        targetSales.push(resolved)
      }
    }
    const op = typeof p.operation === 'string' ? p.operation : ''
    if (op === 'cancel_receipt') {
      const nonEmpty = targetSales.filter((s) => s.items.length > 0)
      if (nonEmpty.length === 0) return { error: 'receipt has no items' }
      return okActions(nonEmpty.map((targetSale, idx) => ({
        id: actionIdFor(fallbackId, idx, nonEmpty.length),
        action: 'update_sale',
        description: `Batalkan seluruh nota ${targetSale.id} (${formatRupiah(targetSale.total)})`,
        params: {
          saleId: targetSale.id,
          itemUpdates: targetSale.items.map((it) => ({ productId: it.productId, quantity: 0 })),
        },
        status: 'pending',
      })))
    }
    if (op === 'cancel_item') {
      const parsedPids = parseStringIdList(p.product_id ?? p.productId, 'product_id', 100)
      if (!parsedPids.ids) return { error: parsedPids.error }
      const actions: AiAction[] = []
      const singlePair = targetSales.length === 1 && parsedPids.ids.length === 1
      for (const targetSale of targetSales) {
        for (const pid of parsedPids.ids) {
          const existing = targetSale.items.find((it) => it.productId === pid)
          if (!existing) {
            if (singlePair) return { error: `product ${pid} not in receipt ${targetSale.id}` }
            continue
          }
          if (!isStrictFiniteInt(p.quantity, 1, existing.quantity)) {
            return { error: `quantity for ${pid} in ${targetSale.id} must be integer 1-${existing.quantity}` }
          }
          const prodName = products.find((item) => item.id === pid)?.name ?? pid
          actions.push({
            id: '',
            action: 'cancel_sale_item',
            description: `Batalkan ${p.quantity} unit ${prodName} dari nota ${targetSale.id}`,
            params: { saleId: targetSale.id, productId: pid, quantity: p.quantity },
            status: 'pending',
          })
        }
      }
      if (actions.length === 0) return { error: 'no specified products found in specified receipts' }
      return okActions(actions.map((act, idx) => ({ ...act, id: actionIdFor(fallbackId, idx, actions.length) })))
    }
    if (op === 'set_item_quantity') {
      const parsedPids = parseStringIdList(p.product_id ?? p.productId, 'product_id', 100)
      if (!parsedPids.ids) return { error: parsedPids.error }
      if (!isStrictFiniteInt(p.quantity, 0, 10000)) return { error: 'quantity must be integer 0-10000' }
      const remainingStock = new Map(products.map((item) => [item.id, item.stock]))
      const actions: AiAction[] = []
      const singlePair = targetSales.length === 1 && parsedPids.ids.length === 1
      for (const targetSale of targetSales) {
        for (const pid of parsedPids.ids) {
          const existing = targetSale.items.find((it) => it.productId === pid)
          const prod = products.find((item) => item.id === pid)
          if (!existing && !prod) return { error: `product ${pid} not found` }
          if (!existing && p.quantity === 0) {
            if (singlePair) return { error: 'cannot set missing item quantity to 0' }
            continue
          }
          const oldQty = existing?.quantity ?? 0
          const diff = p.quantity - oldQty
          if (diff === 0 && existing) {
            if (singlePair) return { error: 'new quantity equals current quantity' }
            continue
          }
          if (prod) {
            const avail = remainingStock.get(prod.id) ?? prod.stock
            if (avail - diff < 0) return { error: `insufficient stock for ${prod.name} (available ${avail})` }
            remainingStock.set(prod.id, avail - diff)
          }
          const prodName = prod?.name ?? pid
          const deletesWholeReceipt = p.quantity === 0 && targetSale.items.length === 1 && Boolean(existing)
          actions.push({
            id: '',
            action: 'update_sale',
            description: deletesWholeReceipt
              ? `Hapus ${prodName} dan batalkan nota ${targetSale.id}`
              : p.quantity === 0
                ? `Hapus ${prodName} dari nota ${targetSale.id}`
                : `Koreksi nota ${targetSale.id}: ${prodName} ${oldQty} → ${p.quantity} unit`,
            params: { saleId: targetSale.id, itemUpdates: [{ productId: pid, quantity: p.quantity }] },
            status: 'pending',
          })
        }
      }
      if (actions.length === 0) return { error: 'no effective item quantity changes for specified receipts' }
      return okActions(actions.map((act, idx) => ({ ...act, id: actionIdFor(fallbackId, idx, actions.length) })))
    }
    if (op === 'change_payment') {
      if (p.payment !== 'Tunai' && p.payment !== 'QRIS') return { error: 'payment must be Tunai or QRIS' }
      const changed = targetSales.filter((s) => s.payment !== p.payment)
      if (changed.length === 0) {
        return { error: targetSales.length === 1 ? 'payment already matches receipt' : 'payment already matches all specified receipts' }
      }
      return okActions(changed.map((targetSale, idx) => ({
        id: actionIdFor(fallbackId, idx, changed.length),
        action: 'update_sale',
        description: `Ubah pembayaran nota ${targetSale.id}: ${targetSale.payment} → ${p.payment}`,
        params: { saleId: targetSale.id, payment: p.payment },
        status: 'pending',
      })))
    }
    if (op === 'change_date') {
      if (!isValidIsoCalendarDate(p.date)) return { error: 'date must be a valid calendar YYYY-MM-DD' }
      const changed = targetSales.filter((s) => s.date !== p.date)
      if (changed.length === 0) {
        return { error: targetSales.length === 1 ? 'date already matches receipt' : 'date already matches all specified receipts' }
      }
      return okActions(changed.map((targetSale, idx) => ({
        id: actionIdFor(fallbackId, idx, changed.length),
        action: 'update_sale',
        description: `Ubah tanggal nota ${targetSale.id}: ${targetSale.date || '-'} → ${p.date}`,
        params: { saleId: targetSale.id, date: p.date },
        status: 'pending',
      })))
    }
    return { error: `unknown manage_sale operation: ${op}` }
  }

  if (name === 'adjust_stock') {
    const parsedPids = parseStringIdList(p.product_id ?? p.productId, 'product_id', 200)
    if (!parsedPids.ids) return { error: parsedPids.error }
    if (!isStrictFiniteInt(p.delta, -100000, 100000) || p.delta === 0) {
      return { error: 'delta must be a non-zero integer between -100000 and 100000' }
    }
    const rawReason = p.reason ?? p.description
    if (!isStrictString(rawReason, 120)) return { error: 'reason must be a non-empty string (1-120 chars)' }
    const reason = rawReason.trim()
    const delta = p.delta
    const matchedProducts: Product[] = []
    for (const pid of parsedPids.ids) {
      const prod = products.find((item) => item.id === pid)
      if (!prod) return { error: `product ${pid} not found` }
      if (prod.stock + delta < 0) return { error: `stock for ${prod.name} would drop below 0 (available ${prod.stock})` }
      matchedProducts.push(prod)
    }
    return okActions(matchedProducts.map((prod, idx) => ({
      id: actionIdFor(fallbackId, idx, matchedProducts.length),
      action: 'adjust_stock',
      description: `${delta > 0 ? 'Tambah' : 'Kurangi'} stok ${prod.name} sebanyak ${Math.abs(delta)} (${reason})`,
      params: { productId: prod.id, delta, reason },
      status: 'pending',
    })))
  }

  if (name === 'record_expense') {
    if (!isStrictString(p.description, 120)) return { error: 'description must be a non-empty string (1-120 chars)' }
    if (!isStrictFiniteInt(p.amount, 1, MAX_AI_AMOUNT)) {
      return { error: `amount must be integer 1-${MAX_AI_AMOUNT}` }
    }
    const desc = p.description.trim()
    return okActions([{
      id: fallbackId,
      action: 'record_expense',
      description: `Catat beban ${desc} senilai ${formatRupiah(p.amount)}`,
      params: { description: desc, amount: p.amount },
      status: 'pending',
    }])
  }

  if (name === 'manage_expense') {
    const parsedEids = parseStringIdList(p.expense_id ?? p.expenseId, 'expense_id', 200)
    if (!parsedEids.ids) return { error: parsedEids.error }
    const matchedExpenses: Expense[] = []
    for (const eid of parsedEids.ids) {
      const existing = expenses.find((e) => e.id === eid)
      if (!existing) return { error: `expense ${eid} not found` }
      matchedExpenses.push(existing)
    }
    const op = typeof p.operation === 'string' ? p.operation : ''
    if (op === 'delete') {
      return okActions(matchedExpenses.map((existing, idx) => ({
        id: actionIdFor(fallbackId, idx, matchedExpenses.length),
        action: 'delete_expense',
        description: `Hapus beban ${existing.label} (${formatRupiah(existing.amount)})`,
        params: { expenseId: existing.id },
        status: 'pending',
      })))
    }
    if (op === 'update') {
      let label: string | undefined
      let amount: number | undefined
      let date: string | undefined
      if (p.description !== undefined) {
        if (!isStrictString(p.description, 120)) return { error: 'description must be non-empty string (1-120 chars)' }
        label = p.description.trim()
      }
      if (p.amount !== undefined) {
        if (!isStrictFiniteInt(p.amount, 1, MAX_AI_AMOUNT)) return { error: `amount must be integer 1-${MAX_AI_AMOUNT}` }
        amount = p.amount
      }
      if (p.date !== undefined) {
        if (!isValidIsoCalendarDate(p.date)) return { error: 'date must be a valid calendar YYYY-MM-DD' }
        date = p.date
      }
      if (label === undefined && amount === undefined && date === undefined) {
        return { error: 'provide at least one field to update' }
      }
      return okActions(matchedExpenses.map((existing, idx) => ({
        id: actionIdFor(fallbackId, idx, matchedExpenses.length),
        action: 'update_expense',
        description: `Perbarui beban ${label ?? existing.label} (${formatRupiah(amount ?? existing.amount)})`,
        params: {
          expenseId: existing.id,
          ...(label !== undefined ? { label } : {}),
          ...(amount !== undefined ? { amount } : {}),
          ...(date !== undefined ? { date } : {}),
        },
        status: 'pending',
      })))
    }
    return { error: `unknown manage_expense operation: ${op}` }
  }

  // Accepted for backwards compatibility with saved chat history and fallback blocks
  if (name === 'update_price') {
    const parsedPids = parseStringIdList(p.product_id ?? p.productId, 'product_id', 200)
    if (!parsedPids.ids) return { error: parsedPids.error }
    const rawPrice = p.new_price !== undefined ? p.new_price : p.newPrice
    if (!isStrictFiniteInt(rawPrice, 0, MAX_AI_AMOUNT)) {
      return { error: `new_price must be integer 0-${MAX_AI_AMOUNT}` }
    }
    const matchedProducts: Product[] = []
    for (const pid of parsedPids.ids) {
      const prod = products.find((item) => item.id === pid)
      if (!prod) return { error: `product ${pid} not found` }
      matchedProducts.push(prod)
    }
    return okActions(matchedProducts.map((prod, idx) => ({
      id: actionIdFor(fallbackId, idx, matchedProducts.length),
      action: 'update_price',
      description: `Ubah harga jual ${prod.name} menjadi ${formatRupiah(rawPrice)}`,
      params: { productId: prod.id, newPrice: rawPrice },
      status: 'pending',
    })))
  }

  if (name === 'manage_product') {
    const op = typeof p.operation === 'string' ? p.operation : ''
    if (op === 'create') {
      if (!isStrictString(p.name, 100)) return { error: 'name must be non-empty string (1-100 chars)' }
      if (!isStrictFiniteInt(p.price, 0, MAX_AI_AMOUNT)) return { error: `price must be integer 0-${MAX_AI_AMOUNT}` }
      let stock = 0
      if (p.stock !== undefined) {
        if (!isStrictFiniteInt(p.stock, 0, MAX_AI_AMOUNT)) return { error: `stock must be integer 0-${MAX_AI_AMOUNT}` }
        stock = p.stock
      }
      const existingBarcodes = new Set(products.map((item) => item.barcode))
      let rawBc = ''
      if (p.barcode !== undefined) {
        if (typeof p.barcode !== 'string') return { error: 'barcode must be a string' }
        rawBc = p.barcode.trim()
        if (rawBc.length > 100) return { error: 'barcode max 100 chars' }
        if (rawBc && existingBarcodes.has(rawBc)) return { error: `barcode ${rawBc} already exists` }
      }
      const cleanName = p.name.trim()
      const barcode = rawBc || generateEan13(existingBarcodes)
      return okActions([{
        id: fallbackId,
        action: 'add_product',
        description: `Tambah produk baru ${cleanName} (${formatRupiah(p.price)}, stok ${stock})`,
        params: {
          product: { name: cleanName, barcode, price: p.price, stock, ...(!rawBc ? { barcodeGenerated: true } : {}) },
        },
        status: 'pending',
      }])
    }
    const parsedPids = parseStringIdList(p.product_id ?? p.productId, 'product_id', 200)
    if (!parsedPids.ids) return { error: parsedPids.error }
    const matchedProducts: Product[] = []
    for (const pid of parsedPids.ids) {
      const prod = products.find((item) => item.id === pid)
      if (!prod) return { error: `product ${pid} not found` }
      matchedProducts.push(prod)
    }
    if (op === 'update') {
      const updates: Record<string, unknown> = {}
      if (p.name !== undefined) {
        if (!isStrictString(p.name, 200)) return { error: 'name must be non-empty string (1-200 chars)' }
        updates.name = p.name.trim()
      }
      if (p.barcode !== undefined) {
        if (matchedProducts.length > 1) return { error: 'barcode can only be updated for a single product_id at a time' }
        if (!isStrictString(p.barcode, 100)) return { error: 'barcode must be non-empty string (1-100 chars)' }
        const bc = p.barcode.trim()
        const singleProd = matchedProducts[0]
        if (bc !== singleProd.barcode && products.some((item) => item.id !== singleProd.id && item.barcode === bc)) {
          return { error: `barcode ${bc} already exists` }
        }
        updates.barcode = bc
        updates.barcodeGenerated = false
      }
      if (p.price !== undefined) {
        if (!isStrictFiniteInt(p.price, 0, MAX_AI_AMOUNT)) return { error: `price must be integer 0-${MAX_AI_AMOUNT}` }
        updates.price = p.price
      }
      if (p.stock !== undefined) {
        if (!isStrictFiniteInt(p.stock, 0, MAX_AI_AMOUNT)) return { error: `stock must be integer 0-${MAX_AI_AMOUNT}` }
        updates.stock = p.stock
      }
      if (Object.keys(updates).length === 0) return { error: 'provide at least one field to update' }
      return okActions(matchedProducts.map((prod, idx) => ({
        id: actionIdFor(fallbackId, idx, matchedProducts.length),
        action: 'update_product',
        description: `Perbarui produk ${prod.name}`,
        params: { productId: prod.id, updates: { ...updates } },
        status: 'pending',
      })))
    }
    if (op === 'set_active') {
      if (typeof p.active !== 'boolean') return { error: 'active must be a boolean' }
      const changed = matchedProducts.filter((prod) => prod.active !== p.active)
      if (changed.length === 0) {
        return { error: matchedProducts.length === 1 ? 'product active status already matches' : 'all specified products already match active status' }
      }
      return okActions(changed.map((prod, idx) => ({
        id: actionIdFor(fallbackId, idx, changed.length),
        action: 'toggle_product_active',
        description: `${p.active ? 'Aktifkan' : 'Nonaktifkan'} produk ${prod.name}`,
        params: { productId: prod.id, active: p.active },
        status: 'pending',
      })))
    }
    if (op === 'delete') {
      return okActions(matchedProducts.map((prod, idx) => ({
        id: actionIdFor(fallbackId, idx, matchedProducts.length),
        action: 'delete_product',
        description: `Hapus produk ${prod.name} dari katalog (stok ${prod.stock})`,
        params: { productId: prod.id },
        status: 'pending',
      })))
    }
    return { error: `unknown manage_product operation: ${op}` }
  }

  if (name === 'update_payment_hotkeys') {
    if (typeof p.tunai !== 'string' || typeof p.qris !== 'string') return { error: 'tunai and qris must be strings' }
    const tunai = p.tunai.trim().toUpperCase()
    const qris = p.qris.trim().toUpperCase()
    if (!AI_HOTKEY_PATTERN.test(tunai) || !AI_HOTKEY_PATTERN.test(qris) || tunai === qris) {
      return { error: 'hotkeys must be distinct alphanumeric or F1-F12 keys' }
    }
    return okActions([{
      id: fallbackId,
      action: 'update_payment_hotkeys',
      description: `Ubah hotkey pembayaran: Tunai [${tunai}], QRIS [${qris}]`,
      params: { tunai, qris },
      status: 'pending',
    }])
  }

  if (name === 'update_profile') {
    const updates: Partial<BusinessProfile> = {}
    if (p.unit_name !== undefined) {
      if (!isStrictString(p.unit_name, 160)) return { error: 'unit_name must be non-empty string (1-160 chars)' }
      updates.unitName = p.unit_name.trim()
    }
    const fieldMap: Array<[string, keyof BusinessProfile]> = [
      ['school_name', 'schoolName'],
      ['foundation_name', 'foundationName'],
      ['address', 'address'],
      ['phone', 'phone'],
      ['email', 'email'],
      ['website', 'website'],
    ]
    for (const [snake, camel] of fieldMap) {
      if (p[snake] !== undefined) {
        if (!isStrictString(p[snake], 300, true)) return { error: `${snake} must be a string (max 300 chars)` }
        ;(updates as Record<string, unknown>)[camel] = (p[snake] as string).trim()
      }
    }
    if (p.opening_cash !== undefined) {
      if (!isStrictFiniteInt(p.opening_cash, 0, MAX_OPENING_CASH)) {
        return { error: `opening_cash must be integer 0-${MAX_OPENING_CASH}` }
      }
      updates.openingCash = p.opening_cash
    }
    if (p.cost_ratio_percent !== undefined) {
      if (!isStrictFiniteNumber(p.cost_ratio_percent, 0, 100)) {
        return { error: 'cost_ratio_percent must be number 0-100' }
      }
      updates.costRatioPercent = p.cost_ratio_percent
    }
    if (Object.keys(updates).length === 0) return { error: 'provide at least one valid profile field' }
    return okActions([{
      id: fallbackId,
      action: 'update_profile',
      description: 'Perbarui profil & pengaturan usaha',
      params: { updates },
      status: 'pending',
    }])
  }

  if (name === 'run_maintenance_action') {
    const op = typeof p.operation === 'string' ? p.operation : ''
    if (op === 'run_backup') {
      return okActions([{
        id: fallbackId,
        action: 'run_backup',
        description: 'Buat cadangan database SQLite hari ini',
        params: {},
        status: 'pending',
      }])
    }
    if (op === 'clear_sample_data') {
      return okActions([{
        id: fallbackId,
        action: 'clear_sample_data',
        description: 'Hapus seluruh nota dan beban contoh bawaan',
        params: {},
        status: 'pending',
      }])
    }
    if (op === 'reset_all_stock') {
      return okActions([{
        id: fallbackId,
        action: 'reset_all_stock',
        description: `Nolkan stok seluruh ${products.length} produk`,
        params: {},
        status: 'pending',
      }])
    }
    if (op === 'reset_finance') {
      if (p.restore_stock !== undefined && typeof p.restore_stock !== 'boolean') {
        return { error: 'restore_stock must be a boolean' }
      }
      const restoreStock = p.restore_stock !== false
      return okActions([{
        id: fallbackId,
        action: 'reset_finance',
        description: `Reset seluruh data keuangan (${sales.length} nota, ${expenses.length} beban)${restoreStock ? ' dan kembalikan stok' : ''}`,
        params: { restoreStock },
        status: 'pending',
      }])
    }
    return { error: `unknown run_maintenance_action operation: ${op}` }
  }

  return { error: `unknown tool: ${name}` }
}

export function actionDedupeKey(action: AiAction): string {
  return JSON.stringify({ action: action.action, params: action.params })
}

export function toOpenAiToolCall(
  act: AiAction,
  idx: number
): { id: string; type: 'function'; function: { name: string; arguments: string } } | null {
  const id = act.id || `hist-tc-${idx}`
  if (act.action === 'record_sale' && Array.isArray(act.params?.items)) {
    return {
      id,
      type: 'function',
      function: {
        name: 'record_sale',
        arguments: JSON.stringify({
          items: act.params.items.map((it: { productId?: string; product_id?: string; quantity: number }) => ({
            product_id: String(it.productId ?? it.product_id ?? ''),
            quantity: Number(it.quantity),
          })),
          payment: act.params.payment === 'QRIS' ? 'QRIS' : 'Tunai',
        }),
      },
    }
  }
  if (act.action === 'adjust_stock') {
    return {
      id,
      type: 'function',
      function: {
        name: 'adjust_stock',
        arguments: JSON.stringify({
          product_id: [String(act.params?.productId ?? act.params?.product_id ?? '')],
          delta: Number(act.params?.delta),
          reason: String(act.params?.reason ?? ''),
        }),
      },
    }
  }
  if (act.action === 'record_expense') {
    return {
      id,
      type: 'function',
      function: {
        name: 'record_expense',
        arguments: JSON.stringify({
          description: String(act.params?.description ?? ''),
          amount: Number(act.params?.amount),
        }),
      },
    }
  }
  if (act.action === 'update_price') {
    return {
      id,
      type: 'function',
      function: {
        name: 'manage_product',
        arguments: JSON.stringify({
          operation: 'update',
          product_id: [String(act.params?.productId ?? act.params?.product_id ?? '')],
          price: Number(act.params?.newPrice ?? act.params?.new_price),
        }),
      },
    }
  }
  if (act.action === 'update_payment_hotkeys') {
    return {
      id,
      type: 'function',
      function: {
        name: 'update_payment_hotkeys',
        arguments: JSON.stringify({
          tunai: String(act.params?.tunai ?? ''),
          qris: String(act.params?.qris ?? ''),
        }),
      },
    }
  }
  if (act.action === 'update_sale') {
    const firstUpd = Array.isArray(act.params?.itemUpdates) ? act.params.itemUpdates[0] : null
    const allZero =
      Array.isArray(act.params?.itemUpdates) &&
      act.params.itemUpdates.length > 1 &&
      act.params.itemUpdates.every((u: { quantity: number }) => Number(u.quantity) === 0)
    return {
      id,
      type: 'function',
      function: {
        name: 'manage_sale',
        arguments: JSON.stringify({
          sale_id: [String(act.params?.saleId ?? '')],
          operation: allZero
            ? 'cancel_receipt'
            : firstUpd
              ? 'set_item_quantity'
              : act.params?.payment
                ? 'change_payment'
                : 'change_date',
          ...(!allZero && firstUpd ? { product_id: [String(firstUpd.productId)], quantity: Number(firstUpd.quantity) } : {}),
          ...(act.params?.payment ? { payment: act.params.payment } : {}),
          ...(act.params?.date ? { date: act.params.date } : {}),
        }),
      },
    }
  }
  if (act.action === 'cancel_sale_item') {
    return {
      id,
      type: 'function',
      function: {
        name: 'manage_sale',
        arguments: JSON.stringify({
          sale_id: [String(act.params?.saleId ?? '')],
          operation: 'cancel_item',
          product_id: [String(act.params?.productId ?? '')],
          quantity: Number(act.params?.quantity),
        }),
      },
    }
  }
  if (act.action === 'update_expense' || act.action === 'delete_expense') {
    return {
      id,
      type: 'function',
      function: {
        name: 'manage_expense',
        arguments: JSON.stringify({
          expense_id: [String(act.params?.expenseId ?? '')],
          operation: act.action === 'delete_expense' ? 'delete' : 'update',
          ...(act.params?.label ? { description: act.params.label } : {}),
          ...(act.params?.amount != null ? { amount: Number(act.params.amount) } : {}),
          ...(act.params?.date ? { date: act.params.date } : {}),
        }),
      },
    }
  }
  if (act.action === 'add_product' || act.action === 'update_product' || act.action === 'toggle_product_active' || act.action === 'delete_product') {
    const updates = act.params?.updates && typeof act.params.updates === 'object' ? act.params.updates : {}
    return {
      id,
      type: 'function',
      function: {
        name: 'manage_product',
        arguments: JSON.stringify({
          operation: act.action === 'add_product' ? 'create' : act.action === 'update_product' ? 'update' : act.action === 'toggle_product_active' ? 'set_active' : 'delete',
          ...(act.params?.productId ? { product_id: [String(act.params.productId)] } : {}),
          ...(act.action === 'add_product' && act.params?.product
            ? {
                name: act.params.product.name,
                price: act.params.product.price,
                stock: act.params.product.stock,
              }
            : {}),
          ...(act.action === 'update_product'
            ? {
                ...(updates.name !== undefined ? { name: updates.name } : {}),
                ...(updates.barcode !== undefined ? { barcode: updates.barcode } : {}),
                ...(updates.price !== undefined ? { price: updates.price } : {}),
                ...(updates.stock !== undefined ? { stock: updates.stock } : {}),
              }
            : {}),
          ...(typeof act.params?.active === 'boolean' ? { active: act.params.active } : {}),
        }),
      },
    }
  }
  if (act.action === 'update_profile') {
    const u = act.params?.updates && typeof act.params.updates === 'object' ? act.params.updates : {}
    return {
      id,
      type: 'function',
      function: {
        name: 'update_profile',
        arguments: JSON.stringify({
          ...(u.unitName !== undefined ? { unit_name: u.unitName } : {}),
          ...(u.schoolName !== undefined ? { school_name: u.schoolName } : {}),
          ...(u.foundationName !== undefined ? { foundation_name: u.foundationName } : {}),
          ...(u.address !== undefined ? { address: u.address } : {}),
          ...(u.phone !== undefined ? { phone: u.phone } : {}),
          ...(u.email !== undefined ? { email: u.email } : {}),
          ...(u.website !== undefined ? { website: u.website } : {}),
          ...(u.openingCash !== undefined ? { opening_cash: u.openingCash } : {}),
          ...(u.costRatioPercent !== undefined ? { cost_ratio_percent: u.costRatioPercent } : {}),
        }),
      },
    }
  }
  if (act.action === 'run_backup' || act.action === 'clear_sample_data' || act.action === 'reset_all_stock' || act.action === 'reset_finance') {
    return {
      id,
      type: 'function',
      function: {
        name: 'run_maintenance_action',
        arguments: JSON.stringify({
          operation: act.action,
          ...(typeof act.params?.restoreStock === 'boolean' ? { restore_stock: act.params.restoreStock } : {}),
        }),
      },
    }
  }
  return null
}

// Catches both hallucinated "I prepared a card" claims and false "already saved/changed" claims.
export function claimsWriteWithoutTool(cleanText: string): boolean {
  return (
    /(?:telah|sudah)\s+(?:saya\s+)?(?:menyiapkan|siapkan|buatkan|dibuatkan)\s+(?:dua\s+|beberapa\s+)?(?:kartu|pencatatan|penyesuaian|perubahan|koreksi|tindakan)/i.test(cleanText) ||
    /(?:berikut|ini)\s+(?:adalah\s+)?kartu\s+konfirmasi/i.test(cleanText) ||
    /(?:stok|harga|nota|beban|produk|transaksi|profil|hotkey)\b[^.\n]{0,40}\b(?:sudah|telah)\s+(?:saya\s+)?(?:ubah|diubah|perbarui|diperbarui|hapus|dihapus|catat|dicatat|batalkan|dibatalkan|tambahkan|ditambahkan|kurangi|dikurangi|sesuaikan|disesuaikan|simpan|disimpan)/i.test(cleanText) ||
    /berhasil\s+(?:diubah|diperbarui|dihapus|dicatat|dibatalkan|ditambahkan|dikurangi|disesuaikan|disimpan)\b/i.test(cleanText)
  )
}

export function buildConversationHistory(history: AiMessage[]): {
  messages: Array<Record<string, unknown>>
  historyChars: number
} {
  const priorHistory = history.slice(0, -1).slice(-MAX_HISTORY_MESSAGES)
  const conversationMessages: Array<Record<string, unknown>> = []
  let historyChars = 0
  for (let i = priorHistory.length - 1; i >= 0; i -= 1) {
    const m = priorHistory[i]
    const msgActions = m.role === 'assistant'
      ? (m.actions && m.actions.length > 0 ? m.actions : (m.action ? [m.action] : []))
      : []
    if (msgActions.length > 0) {
      const mapped = msgActions
        .map((act, idx) => ({ act, tc: toOpenAiToolCall(act, i * 10 + idx) }))
        .filter((entry): entry is { act: AiAction; tc: { id: string; type: 'function'; function: { name: string; arguments: string } } } => entry.tc !== null)
      if (mapped.length > 0) {
        const turnMessages: Array<Record<string, unknown>> = [
          { role: 'assistant', content: null, tool_calls: mapped.map((e) => e.tc) },
          ...mapped.map(({ act, tc }) => ({
            role: 'tool',
            tool_call_id: tc.id,
            name: tc.function.name,
            content: JSON.stringify({ status: act.status }),
          })),
        ]
        const turnChars = mapped.reduce((sum, { tc }) => sum + tc.function.arguments.length + 28, 0)
        if (historyChars + turnChars > MAX_HISTORY_TOTAL_CHARS) break
        historyChars += turnChars
        conversationMessages.unshift(...turnMessages)
        continue
      }
    }
    const rawText = m.text.trim()
    if (!rawText) continue
    const content = rawText.length > MAX_HISTORY_ITEM_CHARS
      ? `${rawText.slice(0, MAX_HISTORY_ITEM_CHARS - 3)}...`
      : rawText
    if (historyChars + content.length > MAX_HISTORY_TOTAL_CHARS) break
    historyChars += content.length
    conversationMessages.unshift({
      role: m.role === 'user' ? 'user' : 'assistant',
      content,
    })
  }
  return { messages: conversationMessages, historyChars }
}

// ===== Prompt Builder (token-lean, adaptive to store size & query intent) =====

export function needsManualForQuery(userText: string): boolean {
  const q = userText.toLowerCase()
  const howTo = /(?:cara|panduan|bagaimana|tutorial|ajarin|petunjuk|langkah|gimana|fungsi|fitur|menu|tab\b)/i.test(q)
  const settingsTopic = /(?:cetak|pdf|tailscale|groq|pengaturan|hotkey|shortcut|barcode)/i.test(q)
  const plainReadBarcode = /\b(?:berapa|apa|cek|tampilkan|lihat|list)\s+(?:nomor\s+)?barcode\b/i.test(q)
  if (plainReadBarcode && !howTo) return false
  return howTo || settingsTopic
}

export function isSimpleGreeting(userText: string): boolean {
  return /^(halo|hai|hi|hey|hei|pagi|siang|sore|malam|selamat\s+(?:pagi|siang|sore|malam)|terima\s+kasih|makasih|thanks|thank\s+you|assalamualaikum|tes|test)[\s?!.]*$/i.test(userText.trim())
}

export function buildSystemPrompt(params: {
  userText: string
  products: Product[]
  sales: Sale[]
  expenses: Expense[]
  profile: BusinessProfile
  paymentHotkeys?: PaymentHotkeys
  manualMd: string
  historyChars?: number
  todayKey?: string
}): string {
  const { userText, products, sales, expenses, profile, paymentHotkeys, manualMd, historyChars = 0 } = params
  const todayKey = params.todayKey ?? localDateKey()
  const ratio = costRatio(profile)

  const summarizeFinance = (saleRows: Sale[], expRows: Expense[]) => {
    const revenue = saleRows.reduce((s, x) => s + x.total, 0)
    const cogs = saleRows.reduce(
      (s, x) => s + x.items.reduce((itemSum, it) => itemSum + estimateCost(it.price, ratio) * it.quantity, 0),
      0
    )
    const expenseTotal = expRows.reduce((s, x) => s + x.amount, 0)
    const grossProfit = revenue - cogs
    const netProfit = grossProfit - expenseTotal
    return { revenue, cogs, grossProfit, expenseTotal, netProfit }
  }

  const todaySales = sales.filter((s) => s.date === todayKey)
  const todayExpenses = expenses.filter((e) => e.date === todayKey)
  const todayStats = summarizeFinance(todaySales, todayExpenses)
  const allStats = summarizeFinance(sales, expenses)
  const sortedSales = sortSalesNewestFirst(sales)
  const sortedExpenses = sortExpensesNewestFirst(expenses)
  const greetingOnly = isSimpleGreeting(userText)
  const needsManual = !greetingOnly && needsManualForQuery(userText)
  const needsBarcodes = !greetingOnly && /(?:barcode|kode|scan|ean)/i.test(userText)

  const summarizeTopSelling = (rows: Sale[]) => {
    const counts: Record<string, number> = {}
    rows.forEach((s) => {
      s.items.forEach((it) => {
        counts[it.productId] = (counts[it.productId] || 0) + it.quantity
      })
    })
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([pid, qty]) => {
        const prod = products.find((item) => item.id === pid)
        return `${prod ? prod.name : pid}(${qty})`
      })
      .join(', ')
  }

  let dataSection: string
  if (greetingOnly) {
    dataSection = `- Unit: ${profile.unitName} (${profile.schoolName}) | Tgl: ${todayKey}
- Ringkasan Hari Ini (HANYA tanggal ${todayKey}):
  - Omzet Penjualan Hari Ini: ${formatRupiah(todayStats.revenue)} (${todaySales.length} nota) | HPP: ${formatRupiah(todayStats.cogs)} | Laba Bersih: ${formatRupiah(todayStats.netProfit)}
- Ringkasan Akumulasi Seluruh Periode: ${formatRupiah(allStats.revenue)} (${sales.length} nota), Beban ${formatRupiah(allStats.expenseTotal)} (${expenses.length}), Laba Bersih ${formatRupiah(allStats.netProfit)}, Produk: ${products.length}`
  } else {
    const shownSales = sortedSales.slice(0, MAX_INLINE_SALES)
    const recentSalesDetail = shownSales.map((s) => {
      const itemsStr = s.items.map((it) => {
        const prod = products.find((item) => item.id === it.productId)
        return `${prod ? prod.name : it.productId} x${it.quantity}@${it.price}`
      }).join(', ')
      return `${s.id}|${s.date || '-'} ${s.time}|${itemsStr}|${s.total}|${s.payment}`
    }).join('\n')

    const shownExpenses = sortedExpenses.slice(0, MAX_INLINE_EXPENSES)
    const recentExpenseDetail = shownExpenses.map((e) => `${e.id}|${e.date}|${e.label}|${e.amount}`).join('\n')

    let catalogBlock: string
    if (products.length <= MAX_INLINE_PRODUCTS) {
      catalogBlock = products.map((p) => {
        const bc = needsBarcodes ? `|${p.barcode}` : ''
        return `${p.id}|${p.name}${bc}|${p.stock}|${p.price}|${p.active ? 1 : 0}`
      }).join('\n')
    } else {
      const lowStock = [...products].sort((a, b) => a.stock - b.stock).slice(0, 8)
      const inactiveCount = products.filter((p) => !p.active).length
      catalogBlock = `(${products.length} produk, ${inactiveCount} nonaktif; panggil query_store_data dataset="products" untuk cari/filter lengkap)\nStok terendah:\n` +
        lowStock.map((p) => `${p.id}|${p.name}${needsBarcodes ? `|${p.barcode}` : ''}|${p.stock}|${p.price}|${p.active ? 1 : 0}`).join('\n')
    }

    dataSection = `- Unit: ${profile.unitName} (${profile.schoolName}) | Tgl Lokal: ${todayKey} | Kas Awal: ${formatRupiah(profile.openingCash)} | HPP: ${profile.costRatioPercent}% | Hotkey: Tunai=${paymentHotkeys?.tunai || '1'}, QRIS=${paymentHotkeys?.qris || '2'}
- Ringkasan Hari Ini (HANYA tanggal ${todayKey}):
  - Omzet Penjualan Hari Ini: ${formatRupiah(todayStats.revenue)} (${todaySales.length} nota) | HPP: ${formatRupiah(todayStats.cogs)} | Laba Kotor: ${formatRupiah(todayStats.grossProfit)} | Beban: ${formatRupiah(todayStats.expenseTotal)} (${todayExpenses.length}) | Laba Bersih: ${formatRupiah(todayStats.netProfit)}
  - Terlaris Hari Ini: ${summarizeTopSelling(todaySales) || '-'}
- Ringkasan Akumulasi Seluruh Periode (sama dengan tab Laba Rugi):
  - Total Penjualan: ${formatRupiah(allStats.revenue)} (${sales.length} nota) | HPP: ${formatRupiah(allStats.cogs)} | Laba Kotor: ${formatRupiah(allStats.grossProfit)} | Beban: ${formatRupiah(allStats.expenseTotal)} (${expenses.length}) | Laba Bersih: ${formatRupiah(allStats.netProfit)}
  - Terlaris All-Time: ${summarizeTopSelling(sales) || '-'}
- Nota (${shownSales.length}/${sales.length}; format id|tgl jam|items|total|bayar):
${recentSalesDetail || '(kosong)'}
- Beban (${shownExpenses.length}/${expenses.length}; format id|tgl|label|nominal):
${recentExpenseDetail || '(kosong)'}
- Katalog (${products.length}; format id|nama${needsBarcodes ? '|bc' : ''}|stok|harga|aktif):
${catalogBlock}`
  }

  const manualSection = needsManual ? `\n### Feature Guide\n<manual_reference>\n${manualMd.trim()}\n</manual_reference>\n` : ''
  const reanchor = historyChars > MAX_HISTORY_TOTAL_CHARS * 0.5 ? '\n- Context is long: re-verify IDs, periods, and write-tool approvals before replying.' : ''

  return `### Tool Approval
query_store_data runs immediately without approval. Every write tool only creates a pending confirmation card awaiting cashier approval before saving.

### Store Data Snapshot
<store_data>
${dataSection}
</store_data>
${manualSection}
### Rules
- Answer concisely in polite Indonesian using only <store_data>, query_store_data results${needsManual ? ', and <manual_reference>' : ''}.
- Call query_store_data before answering when data is missing from the snapshot (older/all receipts, daily stock before/after, full expenses, Neraca/payment breakdown, large catalog search/barcodes, deleted IDs, profile, backups, Tailscale/Groq status).
- Format every reply in GitHub-Flavored Markdown (bold, italic, inline code, headings, lists, GFM tables with | --- | for 3+ rows, blockquotes, ---). Do NOT output raw HTML tags or fenced code blocks.
- Do NOT use em-dash (U+2014); use "-", commas, or periods.
- Do NOT mix periods ("hari ini" = ONLY ${todayKey}; "semua/keseluruhan" = Akumulasi Seluruh Periode) or omit HPP from profit/loss.
- Do NOT claim data is inaccessible before checking query_store_data, and Do NOT claim a write is already saved or prepared without invoking the matching write tool.
- Do NOT invoke write tools for Q&A, greetings, missing IDs/quantities, or invalid values (over-stock, negative price/stock, duplicate hotkeys).
- For valid write requests targeting multiple records, pass all exact matching IDs in the tool's ID array (e.g. ["exp-1", "exp-2"]) instead of stopping at one row; emit multiple tools for distinct actions.

### Final Check
GFM Markdown only (no raw HTML/fenced code blocks), no U+2014, separate Hari Ini vs Akumulasi, include HPP, query missing data first, pass all matching IDs in ID arrays for bulk edits, treat writes as pending approval.${reanchor}`
}

// ===== Read Query Engine (server-equivalent deterministic sorting & aggregation) =====

export type StatusFetchers = {
  fetchKeyStatus: () => Promise<{ configured: boolean; masked: string }>
  fetchBackups: () => Promise<{
    todaySlot: number
    totalBackupsRun: number
    lastRunDate: string | null
    slots: Array<{ slot: number; dayName: string; exists: boolean; isToday: boolean; date: string | null; size: number }>
  } | null>
  fetchNetwork: () => Promise<{
    isLocalClient: boolean
    hostEnabled: boolean
    tailscaleInstalled: boolean
    tailscaleRunning: boolean
    tailscaleUrl: string
    magicDnsUrl: string
  } | null>
}

export async function executeReadQuery(
  args: Record<string, unknown>,
  ctx: ActionContext & { profile: BusinessProfile; paymentHotkeys?: PaymentHotkeys; deletedProductIds?: string[]; groqEnabled?: boolean },
  fetchers: StatusFetchers
): Promise<Record<string, unknown>> {
  const { products, sales, expenses, profile, paymentHotkeys, deletedProductIds = [], groqEnabled = false } = ctx
  const dataset = typeof args?.dataset === 'string' ? args.dataset : ''
  const dateFrom = isValidIsoCalendarDate(args?.date_from) ? args.date_from : ''
  const dateTo = isValidIsoCalendarDate(args?.date_to) ? args.date_to : ''
  const search = typeof args?.search === 'string' ? args.search.trim().toLowerCase() : ''
  const paymentFilter = args?.payment === 'Tunai' || args?.payment === 'QRIS' ? args.payment : ''
  const limit = isStrictFiniteInt(args?.limit, 1, 200) ? args.limit : 25
  const offset = isStrictFiniteInt(args?.offset, 0, 100000) ? args.offset : 0
  const ratio = costRatio(profile)

  const inDateRange = (date?: string) => {
    if (!dateFrom && !dateTo) return true
    if (!date) return false
    return (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo)
  }
  const productNameOf = (pid: string) => products.find((p) => p.id === pid)?.name ?? 'Produk dihapus'
  const sortedSales = sortSalesNewestFirst(sales)

  let payload: Record<string, unknown>

  if (dataset === 'sales') {
    const filtered = sortedSales.filter((s) => {
      if (!inDateRange(s.date)) return false
      if (paymentFilter && s.payment !== paymentFilter) return false
      if (!search) return true
      if (s.id.toLowerCase().includes(search) || s.payment.toLowerCase().includes(search) || (s.date || '').includes(search)) return true
      return s.items.some((it) => it.productId.toLowerCase().includes(search) || productNameOf(it.productId).toLowerCase().includes(search))
    })
    const totalRevenue = filtered.reduce((sum, s) => sum + s.total, 0)
    const totalItems = filtered.reduce((sum, s) => sum + s.items.reduce((a, it) => a + it.quantity, 0), 0)
    const rows = filtered.slice(offset, offset + limit).map((s) => ({
      id: s.id,
      date: s.date || null,
      time: s.time,
      payment: s.payment,
      total: s.total,
      ...(s.sample ? { sample: true } : {}),
      items: s.items.map((it) => ({
        pid: it.productId,
        name: productNameOf(it.productId),
        qty: it.quantity,
        price: it.price,
        ...(it.stockAfter != null ? { stockBefore: it.stockAfter + it.quantity, stockAfter: it.stockAfter } : {}),
      })),
    }))
    payload = { dataset, total: filtered.length, totalRevenue, totalItems, offset, limit, hasMore: offset + rows.length < filtered.length, rows }
  } else if (dataset === 'daily_sales') {
    const filteredSales = sortedSales.filter((s) => inDateRange(s.date) && (!paymentFilter || s.payment === paymentFilter))
    const allDays = groupSalesByDay(filteredSales, (price) => estimateCost(price, ratio)).filter((d) => {
      if (!search) return true
      if ((d.date || '').includes(search)) return true
      return d.products.some((p) => p.productId.toLowerCase().includes(search) || productNameOf(p.productId).toLowerCase().includes(search))
    })
    const rows = allDays.slice(offset, offset + limit).map((d) => ({
      date: d.date,
      noteCount: d.sales.length,
      saleIds: d.sales.map((s) => s.id),
      itemsSold: d.items,
      revenue: d.revenue,
      cogs: d.cost,
      grossProfit: d.revenue - d.cost,
      products: d.products.map((p) => ({
        pid: p.productId,
        name: productNameOf(p.productId),
        qty: p.quantity,
        rev: p.revenue,
        ...(p.before !== null ? { stockBefore: p.before } : {}),
        ...(p.remaining !== null ? { stockAfter: p.remaining } : {}),
      })),
    }))
    payload = { dataset, totalDays: allDays.length, offset, limit, hasMore: offset + rows.length < allDays.length, rows }
  } else if (dataset === 'expenses') {
    const filtered = sortExpensesNewestFirst(expenses).filter((e) => {
      if (!inDateRange(e.date)) return false
      if (!search) return true
      return e.id.toLowerCase().includes(search) || e.label.toLowerCase().includes(search) || e.date.includes(search)
    })
    const rows = filtered.slice(offset, offset + limit).map((e) => ({
      id: e.id,
      date: e.date,
      label: e.label,
      amount: e.amount,
      ...(e.sample ? { sample: true } : {}),
    }))
    payload = {
      dataset,
      total: filtered.length,
      totalAmount: filtered.reduce((sum, e) => sum + e.amount, 0),
      offset,
      limit,
      hasMore: offset + rows.length < filtered.length,
      rows,
    }
  } else if (dataset === 'products') {
    const includeInactive = args?.include_inactive !== false
    const lowStockMax = isStrictFiniteInt(args?.low_stock_max, 0, MAX_AI_AMOUNT) ? args.low_stock_max : null
    const sortKey = typeof args?.sort === 'string' ? args.sort : ''
    const soldCounts: Record<string, number> = {}
    if (sortKey === 'sold_desc') {
      sales.forEach((s) => s.items.forEach((it) => { soldCounts[it.productId] = (soldCounts[it.productId] || 0) + it.quantity }))
    }
    const filtered = products.filter((p) => {
      if (!includeInactive && !p.active) return false
      if (lowStockMax !== null && p.stock > lowStockMax) return false
      if (!search) return true
      return p.id.toLowerCase().includes(search) || p.name.toLowerCase().includes(search) || p.barcode.toLowerCase().includes(search)
    })
    const sorted = [...filtered].sort((a, b) => {
      switch (sortKey) {
        case 'stock_asc': return a.stock - b.stock || a.name.localeCompare(b.name, 'id')
        case 'stock_desc': return b.stock - a.stock || a.name.localeCompare(b.name, 'id')
        case 'price_asc': return a.price - b.price || a.name.localeCompare(b.name, 'id')
        case 'price_desc': return b.price - a.price || a.name.localeCompare(b.name, 'id')
        case 'name_asc': return a.name.localeCompare(b.name, 'id')
        case 'sold_desc': return (soldCounts[b.id] || 0) - (soldCounts[a.id] || 0) || a.name.localeCompare(b.name, 'id')
        default: return 0
      }
    })
    const rows = sorted.slice(offset, offset + limit).map((p) => ({
      id: p.id,
      name: p.name,
      bc: p.barcode,
      ...(p.barcodeGenerated ? { gen: true } : {}),
      price: p.price,
      cost: estimateCost(p.price, ratio),
      stock: p.stock,
      active: p.active,
    }))
    payload = {
      dataset,
      total: sorted.length,
      totalStockUnits: sorted.reduce((sum, p) => sum + p.stock, 0),
      deletedProductIds,
      offset,
      limit,
      hasMore: offset + rows.length < sorted.length,
      rows,
    }
  } else if (dataset === 'finance_summary') {
    const rangeSales = sortedSales.filter((s) => inDateRange(s.date))
    const rangeExpenses = expenses.filter((e) => inDateRange(e.date))
    const calcPnl = (sRows: Sale[], eRows: Expense[]) => {
      const revenue = sRows.reduce((s, x) => s + x.total, 0)
      const cogs = sRows.reduce((s, x) => s + x.items.reduce((a, it) => a + estimateCost(it.price, ratio) * it.quantity, 0), 0)
      const expenseTotal = eRows.reduce((s, x) => s + x.amount, 0)
      return {
        noteCount: sRows.length,
        expenseCount: eRows.length,
        revenue,
        estimatedCogs: cogs,
        grossProfit: revenue - cogs,
        expenses: expenseTotal,
        netIncome: revenue - cogs - expenseTotal,
      }
    }
    const allPnl = calcPnl(sales, expenses)
    const rangePnl = calcPnl(rangeSales, rangeExpenses)
    const tunaiSales = rangeSales.filter((s) => s.payment === 'Tunai')
    const qrisSales = rangeSales.filter((s) => s.payment === 'QRIS')
    const counts: Record<string, number> = {}
    rangeSales.forEach((s) => s.items.forEach((it) => { counts[it.productId] = (counts[it.productId] || 0) + it.quantity }))
    const topSelling = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([pid, qty]) => ({ pid, name: productNameOf(pid), qty }))
    const inventoryValue = products.reduce((sum, p) => sum + p.stock * estimateCost(p.price, ratio), 0)
    const cashInHand = profile.openingCash + allPnl.revenue - allPnl.expenses
    const totalAssets = cashInHand + inventoryValue
    payload = {
      dataset,
      filter: { dateFrom: dateFrom || null, dateTo: dateTo || null },
      incomeStatement: rangePnl,
      paymentBreakdown: {
        tunaiCount: tunaiSales.length,
        tunaiTotal: tunaiSales.reduce((s, x) => s + x.total, 0),
        qrisCount: qrisSales.length,
        qrisTotal: qrisSales.reduce((s, x) => s + x.total, 0),
      },
      topSelling,
      balanceSheet: {
        openingCash: profile.openingCash,
        costRatioPercent: profile.costRatioPercent,
        cashInHand,
        inventoryValue,
        totalAssets,
        totalLiabilities: 0,
        retainedEarnings: allPnl.netIncome,
        initialEquity: totalAssets - allPnl.netIncome,
      },
      hasSampleData: sales.some((s) => s.sample) || expenses.some((e) => e.sample),
    }
  } else if (dataset === 'settings_and_status') {
    const [keyStatus, backups, network] = await Promise.all([
      fetchers.fetchKeyStatus().catch(() => ({ configured: groqEnabled, masked: '' })),
      fetchers.fetchBackups().catch(() => null),
      fetchers.fetchNetwork().catch(() => null),
    ])
    payload = {
      dataset,
      profile,
      paymentHotkeys: paymentHotkeys ?? { tunai: '1', qris: '2' },
      groq: { configured: keyStatus.configured, masked: keyStatus.masked },
      backups: backups
        ? {
            todaySlot: backups.todaySlot,
            totalBackupsRun: backups.totalBackupsRun,
            lastRunDate: backups.lastRunDate,
            slots: backups.slots.map((s) => ({ slot: s.slot, dayName: s.dayName, exists: s.exists, isToday: s.isToday, date: s.date, size: s.size })),
          }
        : null,
      network: network
        ? {
            isLocalClient: network.isLocalClient,
            hostEnabled: network.hostEnabled,
            tailscaleInstalled: network.tailscaleInstalled,
            tailscaleRunning: network.tailscaleRunning,
            tailscaleUrl: network.tailscaleUrl,
            magicDnsUrl: network.magicDnsUrl,
          }
        : null,
    }
  } else {
    return { error: `Unknown dataset: ${dataset}` }
  }

  const encoded = JSON.stringify(payload)
  if (encoded.length <= MAX_READ_RESULT_CHARS) return payload

  if (Array.isArray(payload.rows)) {
    const rows = payload.rows as unknown[]
    const shrunk: unknown[] = []
    for (const row of rows) {
      const probe = JSON.stringify({ ...payload, rows: [...shrunk, row], truncated: true, hasMore: true })
      if (probe.length > MAX_READ_RESULT_CHARS) break
      shrunk.push(row)
    }
    return { ...payload, rows: shrunk, truncated: true, hasMore: true, nextOffset: offset + shrunk.length }
  }
  return { dataset, truncated: true, note: 'Response exceeded size cap; narrow date_from/date_to or search.' }
}
