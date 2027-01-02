import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'

test.describe('Tailscale Network & Concurrent Multi-Client Sync', () => {
  let tmpDir
  let server
  let baseUrl
  let tailscaleMod
  let authMod
  let serveMod
  let sqliteMod

  test.beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'globaliti-tailscale-test-'))
    process.env.GLOBALITI_DB_FILE = path.join(tmpDir, 'store.db')
    const suffix = `?t=${Date.now()}`
    tailscaleMod = await import(`../scripts/tailscale.mjs${suffix}`)
    authMod = await import(`../scripts/groq-key-store.mjs${suffix}`)
    sqliteMod = await import(`../scripts/sqlite-store.mjs${suffix}`)
    serveMod = await import(`../scripts/serve.mjs${suffix}`)

    server = await serveMod.startServer(0, '127.0.0.1')
    const addr = server.address()
    baseUrl = `http://127.0.0.1:${addr.port}`
  })

  test.afterAll(async () => {
    if (serveMod) {
      await serveMod.stopAllListeners()
    }
    if (server) {
      await new Promise((resolve) => {
        try {
          server.closeAllConnections?.()
          server.close(() => resolve())
        } catch {
          resolve()
        }
      })
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {}
  })

  test('validates Tailscale IPv4 CGNAT range and MagicDNS hostnames', () => {
    expect(tailscaleMod.isTailscaleIpv4('100.64.0.1')).toBe(true)
    expect(tailscaleMod.isTailscaleIpv4('100.101.202.3')).toBe(true)
    expect(tailscaleMod.isTailscaleIpv4('100.127.255.254')).toBe(true)
    expect(tailscaleMod.isTailscaleIpv4('::ffff:100.80.10.20')).toBe(true)

    expect(tailscaleMod.isTailscaleIpv4('100.63.255.255')).toBe(false)
    expect(tailscaleMod.isTailscaleIpv4('100.128.0.1')).toBe(false)
    expect(tailscaleMod.isTailscaleIpv4('192.168.1.10')).toBe(false)
    expect(tailscaleMod.isTailscaleIpv4('127.0.0.1')).toBe(false)

    expect(tailscaleMod.isTailscaleHostname('100.80.10.20')).toBe(true)
    expect(tailscaleMod.isTailscaleHostname('pc-kasir.tail1a2b3c.ts.net')).toBe(true)
    expect(tailscaleMod.isTailscaleHostname('evil.example.com')).toBe(false)
  })

  test('authorize() allows loopback and Tailscale sockets while blocking spoofing', () => {
    const prevToken = process.env.GLOBALITI_API_TOKEN
    delete process.env.GLOBALITI_API_TOKEN
    try {
      expect(authMod.authorize({ headers: { host: '127.0.0.1:4173' }, socket: { localAddress: '127.0.0.1' } })).toBeNull()
      expect(authMod.authorize({ headers: { host: '[::1]:4173' }, socket: { localAddress: '::1' } })).toBeNull()
      expect(authMod.authorize({ headers: { host: '100.88.12.34:4173' }, socket: { localAddress: '100.88.12.34' } })).toBeNull()
      expect(authMod.authorize({ headers: { host: 'pc-kasir.tail1234.ts.net:4173' }, socket: { localAddress: '100.88.12.34' } })).toBeNull()

      const blockedEvil = authMod.authorize({ headers: { host: 'evil.com:4173' }, socket: { localAddress: '100.88.12.34' } })
      expect(blockedEvil?.status).toBe(403)

      const blockedLan = authMod.authorize({ headers: { host: '192.168.1.50:4173' }, socket: { localAddress: '192.168.1.50' } })
      expect(blockedLan?.status).toBe(403)

      const blockedCrossOrigin = authMod.authorize({
        headers: { host: '100.88.12.34:4173', origin: 'https://attacker.example' },
        socket: { localAddress: '100.88.12.34' },
      })
      expect(blockedCrossOrigin?.status).toBe(403)
    } finally {
      if (prevToken !== undefined) process.env.GLOBALITI_API_TOKEN = prevToken
    }
  })

  test('health and network status endpoints respond cleanly', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`)
    expect(healthRes.status).toBe(200)
    const health = await healthRes.json()
    expect(health.ok).toBe(true)
    expect(health.app).toBe('globaliti-center')
    expect(typeof health.rev).toBe('number')
    expect(health.isLocalClient).toBe(true)

    const netRes = await fetch(`${baseUrl}/api/network/status`)
    expect(netRes.status).toBe(200)
    const net = await netRes.json()
    expect(net.ok).toBe(true)
    expect(net.isLocalClient).toBe(true)
    expect(typeof net.hostEnabled).toBe('boolean')
  })

  test('concurrent sales assign unique IDs and prevent overselling the last item', async () => {
    // Seed product with stock = 10 and product with stock = 1
    const res1 = await fetch(`${baseUrl}/api/db/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-a' },
      body: JSON.stringify({ id: 'sync-p-ten', name: 'Sync Ten', barcode: '9990000000011', price: 5000, stock: 10 }),
    })
    expect(res1.status).toBe(201)

    const res2 = await fetch(`${baseUrl}/api/db/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-a' },
      body: JSON.stringify({ id: 'sync-p-one', name: 'Sync One', barcode: '9990000000028', price: 7000, stock: 1 }),
    })
    expect(res2.status).toBe(201)

    // Two clients simultaneously buy 1 unit each of stock=10 product
    const [buyA, buyB] = await Promise.all([
      fetch(`${baseUrl}/api/db/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-a' },
        body: JSON.stringify({ items: [{ productId: 'sync-p-ten', quantity: 1, price: 5000 }], payment: 'Tunai' }),
      }),
      fetch(`${baseUrl}/api/db/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-b' },
        body: JSON.stringify({ items: [{ productId: 'sync-p-ten', quantity: 1, price: 5000 }], payment: 'QRIS' }),
      }),
    ])
    expect(buyA.status).toBe(201)
    expect(buyB.status).toBe(201)
    const saleA = (await buyA.json()).sale
    const saleB = (await buyB.json()).sale
    expect(saleA.id).not.toBe(saleB.id)

    // Two clients simultaneously try to buy the last 1 unit
    const [lastA, lastB] = await Promise.all([
      fetch(`${baseUrl}/api/db/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-a' },
        body: JSON.stringify({ items: [{ productId: 'sync-p-one', quantity: 1, price: 7000 }], payment: 'Tunai' }),
      }),
      fetch(`${baseUrl}/api/db/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-b' },
        body: JSON.stringify({ items: [{ productId: 'sync-p-one', quantity: 1, price: 7000 }], payment: 'QRIS' }),
      }),
    ])
    const statuses = [lastA.status, lastB.status].sort()
    expect(statuses).toEqual([201, 409])

    const winnerBody = lastA.status === 201 ? await lastA.json() : await lastB.json()
    const loserBody = lastA.status === 409 ? await lastA.json() : await lastB.json()
    expect(loserBody.code).toBe('INSUFFICIENT_STOCK')

    const store = sqliteMod.getStoreData()
    expect(store.products.find((p) => p.id === 'sync-p-ten')?.stock).toBe(8)
    expect(store.products.find((p) => p.id === 'sync-p-one')?.stock).toBe(0)

    // Cancel winning sale item restores stock back to 1
    const cancelRes = await fetch(`${baseUrl}/api/db/sales/${encodeURIComponent(winnerBody.sale.id)}/cancel-item`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-b' },
      body: JSON.stringify({ productId: 'sync-p-one', quantity: 1 }),
    })
    expect(cancelRes.status).toBe(200)
    const cancelJson = await cancelRes.json()
    expect(cancelJson.deletedSale).toBe(true)
    expect(sqliteMod.getStoreData().products.find((p) => p.id === 'sync-p-one')?.stock).toBe(1)
  })

  test('guards full snapshot writes with rev conflict and blocks duplicate barcodes', async () => {
    const staleRes = await fetch(`${baseUrl}/api/db/store`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRev: 1, data: { products: [], sales: [], expenses: [] } }),
    })
    expect(staleRes.status).toBe(409)
    const staleJson = await staleRes.json()
    expect(staleJson.code).toBe('REV_CONFLICT')

    const missingRevRes = await fetch(`${baseUrl}/api/db/store`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ products: [], sales: [], expenses: [] }),
    })
    expect(missingRevRes.status).toBe(409)
    expect((await missingRevRes.json()).code).toBe('REV_REQUIRED')

    const badRoleRes = await fetch(`${baseUrl}/api/db/ai-messages/upsert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ id: 'bad-role', role: 'system', text: 'hijack', time: '00:00' }] }),
    })
    expect(badRoleRes.status).toBe(400)

    const dupRes = await fetch(`${baseUrl}/api/db/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Dup Product', barcode: '9990000000011', price: 3000, stock: 5 }),
    })
    expect(dupRes.status).toBe(409)
    const dupJson = await dupRes.json()
    expect(dupJson.code).toBe('DUPLICATE_BARCODE')
  })

  test('merges concurrent AI messages without clobbering either client', async () => {
    await Promise.all([
      fetch(`${baseUrl}/api/db/ai-messages/upsert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-a' },
        body: JSON.stringify({ messages: [{ id: 'm-a', role: 'user', text: 'Halo dari A', time: '09:00' }] }),
      }),
      fetch(`${baseUrl}/api/db/ai-messages/upsert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-b' },
        body: JSON.stringify({ messages: [{ id: 'm-b', role: 'user', text: 'Halo dari B', time: '09:00' }] }),
      }),
    ])
    const store = sqliteMod.getStoreData()
    const ids = store.aiMessages.map((m) => m.id)
    expect(ids).toContain('m-a')
    expect(ids).toContain('m-b')
  })

  test('SSE /api/db/events broadcasts change events to connected clients', async () => {
    const receivedChange = new Promise((resolve, reject) => {
      const req = http.get(`${baseUrl}/api/db/events`, (res) => {
        let buffer = ''
        res.on('data', (chunk) => {
          buffer += chunk.toString('utf8')
          if (buffer.includes('event: ready') && !buffer.includes('event: change')) {
            // Trigger a write from another client
            fetch(`${baseUrl}/api/db/expenses`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'client-b' },
              body: JSON.stringify({ label: 'Tinta SSE', amount: 25000, date: '2026-12-26' }),
            }).catch(reject)
          }
          if (buffer.includes('event: change')) {
            req.destroy()
            resolve(buffer)
          }
        })
      })
      req.on('error', (err) => {
        if (err.code !== 'ECONNRESET') reject(err)
      })
      setTimeout(() => {
        req.destroy()
        reject(new Error('SSE change event timed out'))
      }, 4000)
    })

    const raw = await receivedChange
    expect(raw).toContain('event: change')
    expect(raw).toContain('"scope":"expenses"')
  })

  test('rejects negative, empty, float, and non-finite numbers on atomic endpoints with 400', async () => {
    const createNegPrice = await fetch(`${baseUrl}/api/db/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Neg Price', barcode: '9990000000099', price: -1, stock: 5 }),
    })
    expect(createNegPrice.status).toBe(400)

    const createFloatStock = await fetch(`${baseUrl}/api/db/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Float Stock', barcode: '9990000000098', price: 5000, stock: 2.5 }),
    })
    expect(createFloatStock.status).toBe(400)

    const createEmptyPrice = await fetch(`${baseUrl}/api/db/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Empty Price', barcode: '9990000000097', price: '', stock: 5 }),
    })
    expect(createEmptyPrice.status).toBe(400)

    const prevPrice = sqliteMod.getStoreData().products.find((p) => p.id === 'p1')?.price
    const updateNegPrice = await fetch(`${baseUrl}/api/db/products/p1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ price: -100 }),
    })
    expect(updateNegPrice.status).toBe(400)
    expect(sqliteMod.getStoreData().products.find((p) => p.id === 'p1')?.price).toBe(prevPrice)

    const badDelta = await fetch(`${baseUrl}/api/db/products/p1/stock`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: 1.5 }),
    })
    expect(badDelta.status).toBe(400)

    const badExpense = await fetch(`${baseUrl}/api/db/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Neg Exp', amount: -500, date: '2026-12-26' }),
    })
    expect(badExpense.status).toBe(400)

    const badSalePrice = await fetch(`${baseUrl}/api/db/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ productId: 'p1', quantity: 1, price: -1 }], payment: 'Tunai' }),
    })
    expect(badSalePrice.status).toBe(400)
  })

  test('enforces server-side catalog pricing, strict enums/types, bounds, and Content-Type on atomic endpoints', async () => {
    const p1Before = sqliteMod.getStoreData().products.find((p) => p.id === 'p1')
    expect(p1Before).toBeDefined()

    // F-01: tampered price rejected with 409; omitted price derives from catalog
    const tamperedSale = await fetch(`${baseUrl}/api/db/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ productId: 'p1', quantity: 1, price: 1 }], payment: 'Tunai' }),
    })
    expect(tamperedSale.status).toBe(409)
    expect((await tamperedSale.json()).code).toBe('PRICE_MISMATCH')
    expect(sqliteMod.getStoreData().products.find((p) => p.id === 'p1')?.stock).toBe(p1Before.stock)

    const catalogSaleRes = await fetch(`${baseUrl}/api/db/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ productId: 'p1', quantity: 2 }], payment: 'QRIS', date: '2026-12-27', time: '08.40' }),
    })
    expect(catalogSaleRes.status).toBe(201)
    const catalogSale = (await catalogSaleRes.json()).sale
    expect(catalogSale.total).toBe(p1Before.price * 2)

    // F-03: cancel-item rejects non-positive / invalid quantities
    for (const badQty of [-5, 0, 1.5, 'abc', null, undefined]) {
      const cancelRes = await fetch(`${baseUrl}/api/db/sales/${encodeURIComponent(catalogSale.id)}/cancel-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: 'p1', quantity: badQty }),
      })
      expect(cancelRes.status, `cancel-item qty=${String(badQty)}`).toBe(400)
    }
    expect(sqliteMod.getStoreData().products.find((p) => p.id === 'p1')?.stock).toBe(p1Before.stock - 2)

    // Valid full cancel cleans up stock
    const validCancel = await fetch(`${baseUrl}/api/db/sales/${encodeURIComponent(catalogSale.id)}/cancel-item`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productId: 'p1', quantity: 2 }),
    })
    expect(validCancel.status).toBe(200)
    expect(sqliteMod.getStoreData().products.find((p) => p.id === 'p1')?.stock).toBe(p1Before.stock)

    // F-04: invalid payment, date, and time rejected with 400
    for (const badSale of [
      { items: [{ productId: 'p1', quantity: 1 }], payment: 'Bitcoin' },
      { items: [{ productId: 'p1', quantity: 1 }], payment: 'Tunai', date: 'not-a-date' },
      { items: [{ productId: 'p1', quantity: 1 }], payment: 'Tunai', date: '2026-02-31' },
      { items: [{ productId: 'p1', quantity: 1 }], payment: 'Tunai', time: 'pagi' },
    ]) {
      const res = await fetch(`${baseUrl}/api/db/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(badSale),
      })
      expect(res.status, JSON.stringify(badSale)).toBe(400)
    }

    // F-05: expense label length, date validity, and payload size limit
    const tooLongLabel = await fetch(`${baseUrl}/api/db/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'x'.repeat(121), amount: 1000, date: '2026-12-27' }),
    })
    expect(tooLongLabel.status).toBe(400)

    const badExpenseDate = await fetch(`${baseUrl}/api/db/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Tanggal salah', amount: 1000, date: '2026-02-30' }),
    })
    expect(badExpenseDate.status).toBe(400)

    const hugeExpense = await fetch(`${baseUrl}/api/db/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'x'.repeat(100_000), amount: 1000, date: '2026-12-27' }),
    })
    expect(hugeExpense.status).toBe(413)

    // F-A6: expenses can be deleted via DELETE /api/db/expenses/:id
    const createdExp = await fetch(`${baseUrl}/api/db/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Beban Hapus Uji', amount: 15000, date: '2026-12-27' }),
    })
    expect(createdExp.status).toBe(201)
    const expId = (await createdExp.json()).expense.id
    const delExp = await fetch(`${baseUrl}/api/db/expenses/${encodeURIComponent(expId)}`, { method: 'DELETE' })
    expect(delExp.status).toBe(200)
    expect(sqliteMod.getStoreData().expenses.some((e) => e.id === expId)).toBe(false)
    const delExpAgain = await fetch(`${baseUrl}/api/db/expenses/${encodeURIComponent(expId)}`, { method: 'DELETE' })
    expect(delExpAgain.status).toBe(404)

    // F-06 & F-10: meta schema validation
    for (const badMeta of [
      {},
      { zoom: 1.5 },
      { profile: { openingCash: -50000 } },
      { profile: { costRatioPercent: 150 } },
      { profile: { unknownField: 'x' } },
      { profile: { unitName: '   ' } },
    ]) {
      const res = await fetch(`${baseUrl}/api/db/meta`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(badMeta),
      })
      expect(res.status, JSON.stringify(badMeta)).toBe(400)
    }

    // F-07: active toggle requires strict boolean
    for (const badActive of ['yes', 1, null, {}]) {
      const res = await fetch(`${baseUrl}/api/db/products/p1/active`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: badActive }),
      })
      expect(res.status, `active=${JSON.stringify(badActive)}`).toBe(400)
    }
    expect(sqliteMod.getStoreData().products.find((p) => p.id === 'p1')?.active).toBe(true)

    // F-08 & F-12: reject text/plain Content-Type and non-object JSON
    const plainProduct = await fetch(`${baseUrl}/api/db/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ name: 'Plain', barcode: '9990000000888', price: 1000, stock: 1 }),
    })
    expect(plainProduct.status).toBe(415)

    for (const badBody of ['null', '[1,2,3]', '"str"']) {
      const res = await fetch(`${baseUrl}/api/db/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: badBody,
      })
      expect(res.status, `products ${badBody}`).toBe(400)
      const json = await res.json()
      expect(json.error).toContain('objek JSON')
    }
  })

  test('live Nota cancel modal updates and auto-closes without phantom reopen on remote changes', async ({ browser }) => {
    const createRes = await fetch(`${baseUrl}/api/db/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'remote-b' },
      body: JSON.stringify({ items: [{ productId: 'p1', quantity: 2 }], payment: 'Tunai', date: '2026-12-30', time: '10.00' }),
    })
    expect(createRes.status).toBe(201)
    const saleId = (await createRes.json()).sale.id

    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } })
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => false })
    })
    const page = await ctx.newPage()
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
      await page.locator(`.pos-note-row[data-sale-id="${saleId}"] .pos-note-head`).click()
      await page.locator(`.pos-note-row[data-sale-id="${saleId}"] .pos-note-cancel`).click()

      const dialog = page.getByRole('dialog', { name: 'Batalkan Pembelian Barang' })
      await expect(dialog).toBeVisible()
      await expect(dialog).toContainText('Terbeli di nota: 2 unit')

      // Remote cancels 1 of 2 units -> dialog updates live to 1 unit
      const partialRes = await fetch(`${baseUrl}/api/db/sales/${encodeURIComponent(saleId)}/cancel-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'remote-b' },
        body: JSON.stringify({ productId: 'p1', quantity: 1 }),
      })
      expect(partialRes.status).toBe(200)
      await expect(dialog).toContainText('Terbeli di nota: 1 unit', { timeout: 5000 })

      // Remote cancels final unit -> dialog auto-closes cleanly
      const fullRes = await fetch(`${baseUrl}/api/db/sales/${encodeURIComponent(saleId)}/cancel-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'remote-b' },
        body: JSON.stringify({ productId: 'p1', quantity: 1 }),
      })
      expect(fullRes.status).toBe(200)
      await expect(dialog).toBeHidden({ timeout: 5000 })

      // Remote creates a new sale reusing the deleted sale ID -> dialog must NOT phantom-reopen
      const recreateRes = await fetch(`${baseUrl}/api/db/sales`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'remote-b' },
        body: JSON.stringify({ items: [{ productId: 'p1', quantity: 1 }], payment: 'QRIS', date: '2026-12-30', time: '10.05' }),
      })
      expect(recreateRes.status).toBe(201)
      const recreatedId = (await recreateRes.json()).sale.id
      await expect(page.locator(`.pos-note-row[data-sale-id="${recreatedId}"]`)).toBeVisible({ timeout: 5000 })
      await expect(dialog).toBeHidden()

      // Cleanup recreated sale
      await fetch(`${baseUrl}/api/db/sales/${encodeURIComponent(recreatedId)}/cancel-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-globaliti-client': 'remote-b' },
        body: JSON.stringify({ productId: 'p1', quantity: 1 }),
      })
    } finally {
      await ctx.close()
    }
  })

  test('web mode exposes remote host probe and client connect UI', async ({ browser }) => {
    const badCt = await fetch(`${baseUrl}/api/network/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ url: baseUrl }),
    })
    expect(badCt.status).toBe(415)

    const badJson = await fetch(`${baseUrl}/api/network/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: 'null',
    })
    expect(badJson.status).toBe(400)

    const badUrl = await fetch(`${baseUrl}/api/network/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://user:pass@100.80.10.20:4173' }),
    })
    expect(badUrl.status).toBe(200)
    expect((await badUrl.json()).ok).toBe(false)

    const okProbe = await fetch(`${baseUrl}/api/network/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: baseUrl }),
    })
    expect(okProbe.status).toBe(200)
    const okJson = await okProbe.json()
    expect(okJson.ok).toBe(true)
    expect(okJson.url).toBe(baseUrl)
    expect(typeof okJson.rev).toBe('number')

    const crossSite = await fetch(`${baseUrl}/api/network/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ url: baseUrl }),
    })
    expect(crossSite.status).toBe(403)

    // Verify browser UI in web mode (no window.electronAPI)
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } })
    const page = await ctx.newPage()
    try {
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: 'Pengaturan' }).click()
      await page.locator('.settings-advanced > summary').click()

      const input = page.getByLabel('Alamat Tailscale Komputer Utama')
      await expect(input).toBeVisible()
      await expect(page.getByRole('button', { name: 'Aktifkan Host' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Hubungkan' })).toBeVisible()

      await input.fill(baseUrl)
      await page.getByRole('button', { name: 'Uji', exact: true }).click()
      await expect(page.getByRole('status').filter({ hasText: `Terhubung ke ${baseUrl}` })).toBeVisible()

      // Verify remote web client shows disconnect button for valid loopback returnTo
      // and ignores non-loopback returnTo (prevents open redirect)
      await page.route('**/api/network/status', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            isLocalClient: false,
            hostEnabled: true,
            tailscaleInstalled: true,
            tailscaleRunning: true,
            tailscaleIp: '100.80.10.20',
            tailscaleIps: ['100.80.10.20'],
            magicDns: '',
            port: 4173,
            tailscaleUrl: 'http://100.80.10.20:4173',
            magicDnsUrl: '',
          }),
        }),
      )
      await page.goto(`${baseUrl}/?returnTo=${encodeURIComponent('https://evil.example')}`, { waitUntil: 'networkidle' })
      expect(page.url()).toBe(`${baseUrl}/`)
      await page.getByRole('button', { name: 'Pengaturan' }).click()
      await page.locator('.settings-advanced > summary').click()
      await expect(page.getByText('Klien Web')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Kembali ke Lokal' })).toHaveCount(0)

      await page.goto(`${baseUrl}/?returnTo=${encodeURIComponent('http://localhost:5173')}`, { waitUntil: 'networkidle' })
      expect(page.url()).toBe(`${baseUrl}/`)
      await page.getByRole('button', { name: 'Pengaturan' }).click()
      await page.locator('.settings-advanced > summary').click()
      await expect(page.getByRole('button', { name: 'Kembali ke Lokal' })).toBeVisible()
    } finally {
      await ctx.close()
    }
  })
})
