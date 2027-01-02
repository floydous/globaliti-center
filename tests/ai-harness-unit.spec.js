import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  GROQ_TOOLS,
  MODEL_CAPABILITIES,
  MAX_HISTORY_TOTAL_CHARS,
  isStrictFiniteInt,
  isValidIsoCalendarDate,
  resolveSaleById,
  parseValidatedAction,
  actionDedupeKey,
  toOpenAiToolCall,
  claimsWriteWithoutTool,
  buildConversationHistory,
  buildSystemPrompt,
  needsManualForQuery,
  isSimpleGreeting,
  executeReadQuery,
  sortSalesNewestFirst,
} from '../src/lib/aiHarness.ts'
import { DEFAULT_PROFILE } from '../src/lib/business.ts'
import { SYSTEM_MANUAL_MD } from '../src/docs/systemManual.ts'

const PRODUCTS = [
  { id: 'p1', barcode: '8990000000010', name: 'Matcha Cup', price: 8000, stock: 24, active: true },
  { id: 'p5', barcode: '8990000000058', name: 'Aice Chocolate Sundae', price: 8000, stock: 20, active: true },
  { id: 'p10', barcode: '8990000000102', name: 'Aice Durian Cup', price: 12000, stock: 5, active: true },
]

const SALES = [
  { id: 'TRX-0001', date: '2026-12-31', time: '10.00', total: 8000, payment: 'Tunai', items: [{ productId: 'p5', quantity: 1, price: 8000, stockAfter: 19 }] },
  { id: 'TRX-0002', date: '2026-12-31', time: '10.00', total: 8000, payment: 'QRIS', items: [{ productId: 'p5', quantity: 1, price: 8000, stockAfter: 18 }] },
  { id: 'TRX-0006', date: '2026-12-30', time: '09.15', total: 24000, payment: 'Tunai', items: [{ productId: 'p5', quantity: 2, price: 8000, stockAfter: 20 }, { productId: 'p1', quantity: 1, price: 8000, stockAfter: 24 }] },
]

const EXPENSES = [
  { id: 'exp-1', date: '2026-12-31', label: 'Kertas struk', amount: 15000 },
]

const CTX = { products: PRODUCTS, sales: SALES, expenses: EXPENSES }

test('GROQ_TOOLS adheres to agent-system-authoring and Groq capability matrix', () => {
  expect(GROQ_TOOLS.length).toBe(10)
  for (const t of GROQ_TOOLS) {
    expect(t.type).toBe('function')
    expect(t.function.name).toMatch(/^[a-z][a-z0-9_]*$/)
    expect(t.function.description).not.toMatch(/###/)
    expect(t.function.description).not.toMatch(/\b(best|preferred|always use first|superior)\b/i)
    expect(t.function.parameters.additionalProperties).toBe(false)
    expect(JSON.stringify(t)).not.toContain('exclusiveMinimum')
  }
  const byName = Object.fromEntries(GROQ_TOOLS.map((t) => [t.function.name, t.function.parameters.properties]))
  expect(byName.manage_expense.expense_id).toMatchObject({ type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 })
  expect(byName.manage_product.product_id).toMatchObject({ type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 })
  expect(byName.manage_sale.sale_id).toMatchObject({ type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 })
  expect(byName.manage_sale.product_id).toMatchObject({ type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 100 })
  expect(byName.adjust_stock.product_id).toMatchObject({ type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200 })
  expect(MODEL_CAPABILITIES['qwen/qwen3.8-27b'].parallelToolCalls).toBe(true)
  expect(MODEL_CAPABILITIES['openai/gpt-oss-120b'].parallelToolCalls).toBe(false)
  expect(MODEL_CAPABILITIES['openai/gpt-oss-20b'].parallelToolCalls).toBe(false)
})

test('strict validators reject JS coercion traps and invalid calendar dates', () => {
  for (const bad of [null, undefined, false, true, '', '0', '5', NaN, Infinity, 1.5, {}, []]) {
    expect(isStrictFiniteInt(bad, 0, 100)).toBe(false)
  }
  expect(isStrictFiniteInt(0, 0, 100)).toBe(true)
  expect(isStrictFiniteInt(100, 0, 100)).toBe(true)
  expect(isValidIsoCalendarDate('2026-12-31')).toBe(true)
  expect(isValidIsoCalendarDate('2026-02-31')).toBe(false)
  expect(isValidIsoCalendarDate('2026-13-01')).toBe(false)
  expect(isValidIsoCalendarDate('2026-02-29')).toBe(false)
  expect(isValidIsoCalendarDate('2024-02-29')).toBe(true)
})

test('resolveSaleById matches receipts only, never product or date IDs', () => {
  expect(resolveSaleById(SALES, 'TRX-0006')?.id).toBe('TRX-0006')
  expect(resolveSaleById(SALES, '0006')?.id).toBe('TRX-0006')
  expect(resolveSaleById(SALES, 'nota 6')?.id).toBe('TRX-0006')
  expect(resolveSaleById(SALES, 'p6')).toBeUndefined()
  expect(resolveSaleById(SALES, 'exp-1')).toBeUndefined()
  expect(resolveSaleById(SALES, '2026-12-06')).toBeUndefined()
})

test('parseValidatedAction blocks null/boolean/empty coercion, bare-string IDs, invalid dates, over-stock, and supports batch arrays & cancel_receipt', () => {
  // Bare strings, empty arrays, and non-string entries must be rejected strictly
  expect(parseValidatedAction('manage_expense', { expense_id: 'exp-1', operation: 'delete' }, 'b1', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_expense', { expense_id: [], operation: 'delete' }, 'b2', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_expense', { expense_id: [''], operation: 'delete' }, 'b3', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_expense', { expense_id: [123], operation: 'delete' }, 'b4', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_product', { operation: 'delete', product_id: 'p1' }, 'b5', CTX).action).toBeUndefined()
  expect(parseValidatedAction('adjust_stock', { product_id: 'p1', delta: 2, reason: 'Restok' }, 'b6', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_sale', { sale_id: 'TRX-0006', operation: 'cancel_receipt' }, 'b7', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_sale', { sale_id: ['TRX-0006'], operation: 'set_item_quantity', product_id: 'p5', quantity: 4 }, 'b8', CTX).action).toBeUndefined()

  expect(parseValidatedAction('manage_sale', { sale_id: ['p6'], operation: 'set_item_quantity', product_id: ['p5'], quantity: 4 }, 'a1', CTX).action).toBeUndefined()
  expect(parseValidatedAction('update_price', { product_id: ['p1'], new_price: null }, 'a2', CTX).action).toBeUndefined()
  expect(parseValidatedAction('update_price', { product_id: ['p1'], new_price: false }, 'a3', CTX).action).toBeUndefined()
  expect(parseValidatedAction('update_price', { product_id: ['p1'], new_price: '' }, 'a4', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_product', { operation: 'update', product_id: ['p1'], price: null, stock: null, name: null }, 'a5', CTX).action).toBeUndefined()
  expect(parseValidatedAction('update_profile', { opening_cash: null, cost_ratio_percent: null, school_name: null }, 'a6', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_sale', { sale_id: ['TRX-0006'], operation: 'set_item_quantity', product_id: ['p5'], quantity: null }, 'a7', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_sale', { sale_id: ['TRX-0006'], operation: 'change_date', date: '2026-02-31' }, 'a8', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_expense', { expense_id: ['exp-1'], operation: 'update', date: '2026-02-31' }, 'a9', CTX).action).toBeUndefined()
  expect(parseValidatedAction('record_expense', { description: null, amount: 5000 }, 'a10', CTX).action).toBeUndefined()
  expect(parseValidatedAction('adjust_stock', { product_id: ['p1'], delta: 5, reason: null }, 'a11', CTX).action).toBeUndefined()
  expect(parseValidatedAction('adjust_stock', { product_id: ['p1'], delta: 0, reason: 'nol' }, 'a12', CTX).action).toBeUndefined()
  expect(parseValidatedAction('record_sale', { items: [{ product_id: 'p1', quantity: 1.5 }], payment: 'Tunai' }, 'a13', CTX).action).toBeUndefined()
  expect(parseValidatedAction('record_sale', { items: [{ product_id: 'p1', quantity: 15 }, { product_id: 'p1', quantity: 15 }], payment: 'Tunai' }, 'a14', CTX).action).toBeUndefined()
  expect(parseValidatedAction('manage_product', { operation: 'create', name: 'x'.repeat(101), price: 5000 }, 'a15', CTX).action).toBeUndefined()

  // cancel_receipt cancels all items cleanly in one update_sale action; duplicates collapse
  const cancelled = parseValidatedAction('manage_sale', { sale_id: ['0006', 'TRX-0006'], operation: 'cancel_receipt' }, 'c1', CTX)
  expect(cancelled.actions?.length).toBe(1)
  expect(cancelled.action?.action).toBe('update_sale')
  expect(cancelled.action?.params.itemUpdates).toEqual([
    { productId: 'p5', quantity: 0 },
    { productId: 'p1', quantity: 0 },
  ])
  expect(toOpenAiToolCall(cancelled.action, 0)?.function.arguments).toContain('cancel_receipt')
  expect(JSON.parse(toOpenAiToolCall(cancelled.action, 0)?.function.arguments || '{}').sale_id).toEqual(['TRX-0006'])

  // Batch expense delete expands into one action per unique ID
  const expCtx = {
    ...CTX,
    expenses: [
      { id: 'exp-1', date: '2026-12-31', label: 'QA 1', amount: 1 },
      { id: 'exp-2', date: '2026-12-31', label: 'QA 2', amount: 1 },
    ],
  }
  const bulkDel = parseValidatedAction('manage_expense', { expense_id: ['exp-1', 'exp-2', 'exp-1'], operation: 'delete' }, 'e1', expCtx)
  expect(bulkDel.actions?.map((a) => a.params.expenseId)).toEqual(['exp-1', 'exp-2'])
  expect(bulkDel.actions?.map((a) => a.id)).toEqual(['e1-0', 'e1-1'])

  // Batch barcode update rejected; batch set_active skips already-matching items
  expect(parseValidatedAction('manage_product', { operation: 'update', product_id: ['p1', 'p5'], barcode: '8990000009999' }, 'pb1', CTX).error).toContain('single product_id')
  const prodCtx = {
    ...CTX,
    products: [PRODUCTS[0], { ...PRODUCTS[1], active: false }, PRODUCTS[2]],
  }
  const bulkToggle = parseValidatedAction('manage_product', { operation: 'set_active', product_id: ['p1', 'p5'], active: false }, 'pt1', prodCtx)
  expect(bulkToggle.actions?.map((a) => a.params.productId)).toEqual(['p1'])

  // Batch manage_sale enforces cumulative stock across multiple receipts
  expect(parseValidatedAction('manage_sale', { sale_id: ['TRX-0001', 'TRX-0002'], operation: 'set_item_quantity', product_id: ['p5'], quantity: 15 }, 'ms1', CTX).error).toContain('insufficient stock')

  // Batch adjust_stock expands cleanly and blocks if any target would drop below 0
  const bulkStock = parseValidatedAction('adjust_stock', { product_id: ['p1', 'p5', 'p1'], delta: 3, reason: 'Restok' }, 'as1', CTX)
  expect(bulkStock.actions?.map((a) => a.params.productId)).toEqual(['p1', 'p5'])
  expect(parseValidatedAction('adjust_stock', { product_id: ['p1', 'p10'], delta: -10, reason: 'Rusak' }, 'as2', CTX).error).toContain('drop below 0')

  // Dedupe key collapses identical write actions
  const a1 = parseValidatedAction('adjust_stock', { product_id: ['p1'], delta: 2, reason: 'Restok' }, 'd1', CTX).action
  const a2 = parseValidatedAction('adjust_stock', { product_id: ['p1'], delta: 2, reason: 'Restok' }, 'd2', CTX).action
  expect(actionDedupeKey(a1)).toBe(actionDedupeKey(a2))

  // Sole item quantity: 0 warns full receipt deletion
  const delSole = parseValidatedAction('manage_sale', { sale_id: ['TRX-0001'], operation: 'set_item_quantity', product_id: ['p5'], quantity: 0 }, 's1', CTX)
  expect(delSole.action?.description).toContain('batalkan nota TRX-0001')
})

test('history replay preserves update_product fields and includes tool name', () => {
  const history = [
    { id: 'u1', role: 'user', text: 'ubah p1', time: '09:00' },
    {
      id: 'a1',
      role: 'assistant',
      text: 'ok',
      time: '09:00',
      actions: [{
        id: 'tc-up-1',
        action: 'update_product',
        description: 'Perbarui Matcha Cup',
        params: { productId: 'p1', updates: { name: 'Matcha Premium', price: 9500, stock: 30 } },
        status: 'applied',
      }],
    },
    { id: 'u2', role: 'user', text: 'lanjut', time: '09:01' },
  ]
  const { messages } = buildConversationHistory(history)
  const tc = messages[1].tool_calls[0]
  expect(JSON.parse(tc.function.arguments)).toEqual({
    operation: 'update',
    product_id: ['p1'],
    name: 'Matcha Premium',
    price: 9500,
    stock: 30,
  })
  expect(messages[2].role).toBe('tool')
  expect(messages[2].name).toBe('manage_product')
})

test('claimsWriteWithoutTool catches prepared and false-applied claims without false positives', () => {
  expect(claimsWriteWithoutTool('Stok Matcha Cup sudah saya ubah menjadi 30 unit.')).toBe(true)
  expect(claimsWriteWithoutTool('Berikut kartu konfirmasi yang sudah saya siapkan.')).toBe(true)
  expect(claimsWriteWithoutTool('Harga berhasil diubah menjadi Rp 9.000.')).toBe(true)
  expect(claimsWriteWithoutTool('Sisa stok Matcha Cup saat ini 24 unit.')).toBe(false)
})

test('buildSystemPrompt stays lean, separates periods, adapts >45 products, and re-anchors past 50% context', () => {
  expect(isSimpleGreeting('Halo')).toBe(true)
  expect(isSimpleGreeting('Halo, stok matcha berapa?')).toBe(false)
  expect(needsManualForQuery('hapus beban exp-1')).toBe(false)
  expect(needsManualForQuery('batalkan nota 0006')).toBe(false)
  expect(needsManualForQuery('Berapa barcode Matcha Cup?')).toBe(false)
  expect(needsManualForQuery('Cara cetak laporan keuangan?')).toBe(true)

  const bigCatalog = Array.from({ length: 250 }, (_, i) => ({
    id: `p${i + 1}`,
    barcode: `8990000${String(i + 1).padStart(6, '0')}`,
    name: `Produk ${i + 1}`,
    price: 5000,
    stock: i + 1,
    active: true,
  }))
  const prompt = buildSystemPrompt({
    userText: 'Cari produk termurah',
    products: bigCatalog,
    sales: SALES,
    expenses: EXPENSES,
    profile: DEFAULT_PROFILE,
    manualMd: SYSTEM_MANUAL_MD,
    historyChars: MAX_HISTORY_TOTAL_CHARS * 0.6,
    todayKey: '2026-12-31',
  })
  expect(prompt.length).toBeLessThan(5000)
  expect(prompt).toContain('Ringkasan Hari Ini (HANYA tanggal 2026-12-31)')
  expect(prompt).toContain('Omzet Penjualan Hari Ini: Rp')
  expect(prompt).toContain('Ringkasan Akumulasi Seluruh Periode')
  expect(prompt).toContain('GitHub-Flavored Markdown')
  expect(prompt).toContain('Do NOT output raw HTML tags')
  expect(prompt).toContain('Context is long:')
  expect(prompt).not.toContain('\u2014')
})

test('executeReadQuery computes deterministic same-minute daily_sales, payment totals, and product sorts', async () => {
  const fetchers = {
    fetchKeyStatus: async () => ({ configured: true, masked: 'gsk_...1234' }),
    fetchBackups: async () => null,
    fetchNetwork: async () => null,
  }
  const baseCtx = { ...CTX, profile: DEFAULT_PROFILE, groqEnabled: true }
  const daily = await executeReadQuery({ dataset: 'daily_sales' }, baseCtx, fetchers)
  const dec31 = daily.rows.find((d) => d.date === '2026-12-31')
  const p5 = dec31.products.find((p) => p.pid === 'p5')
  expect(p5.stockBefore).toBe(20)
  expect(p5.stockAfter).toBe(18)

  const qris = await executeReadQuery({ dataset: 'sales', payment: 'QRIS', limit: 1 }, baseCtx, fetchers)
  expect(qris.total).toBe(1)
  expect(qris.totalRevenue).toBe(8000)

  const low = await executeReadQuery({ dataset: 'products', low_stock_max: 10, sort: 'stock_asc' }, baseCtx, fetchers)
  expect(low.rows.map((r) => r.id)).toEqual(['p10'])

  const fin = await executeReadQuery({ dataset: 'finance_summary' }, baseCtx, fetchers)
  expect(fin.paymentBreakdown).toEqual({ tunaiCount: 2, tunaiTotal: 32000, qrisCount: 1, qrisTotal: 8000 })
  expect(fin.topSelling[0]).toEqual({ pid: 'p5', name: 'Aice Chocolate Sundae', qty: 4 })

  expect(sortSalesNewestFirst(SALES)[0].id).toBe('TRX-0002')
})

test('groq-key-store proxy accepts multi-round tool loops and sanitizes parallel_tool_calls on gpt-oss', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'globaliti-proxy-unit-'))
  process.env.GLOBALITI_GROQ_KEY_FILE = path.join(tmpDir, 'key.txt')
  const { Readable, Writable } = await import('node:stream')
  const { writeKey, clearKey, handleGroqApi } = await import(`../scripts/groq-key-store.mjs?t=${Date.now()}`)
  const origFetch = globalThis.fetch
  let forwarded = null
  writeKey('gsk_proxy_unit_key_12345')
  globalThis.fetch = async (_url, opts) => {
    forwarded = JSON.parse(opts.body)
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const invoke = async (payload) => {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.method = 'POST'
    req.headers = { host: '127.0.0.1:4173', 'content-type': 'application/json' }
    req.socket = { localAddress: '127.0.0.1' }
    let status = 0
    const chunks = []
    const res = new Writable({
      write(chunk, _enc, cb) { chunks.push(chunk); cb() },
    })
    res.headersSent = false
    res.writeHead = (s) => { status = s; res.headersSent = true }
    const done = new Promise((resolve) => res.on('finish', resolve))
    await handleGroqApi(req, res, '/api/groq/chat')
    if (status === 200) await done
    return { status, body: Buffer.concat(chunks).toString('utf8') }
  }
  try {
    const okRes = await invoke({
      model: 'openai/gpt-oss-120b',
      parallel_tool_calls: true,
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u' },
        ...Array.from({ length: 26 }, (_, i) => ({
          role: 'tool',
          tool_call_id: `t${i}`,
          name: 'query_store_data',
          content: 'x'.repeat(100),
        })),
      ],
    })
    expect(okRes.status).toBe(200)
    expect('parallel_tool_calls' in forwarded).toBe(false)

    // Huge tool_calls arguments count toward totalChars budget
    const bigArgsRes = await invoke({
      model: 'qwen/qwen3.8-27b',
      messages: [
        { role: 'assistant', content: null, tool_calls: [{ id: 'tc1', type: 'function', function: { name: 'x', arguments: 'a'.repeat(70_000) } }] },
      ],
    })
    expect(bigArgsRes.status).toBe(413)

    // Invalid role rejected
    const badRoleRes = await invoke({
      model: 'qwen/qwen3.8-27b',
      messages: [{ role: 'hacker', content: 'hi' }],
    })
    expect(badRoleRes.status).toBe(400)
  } finally {
    globalThis.fetch = origFetch
    clearKey()
    try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  }
})
