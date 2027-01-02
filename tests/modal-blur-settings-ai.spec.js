import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mockGroqStatus, mockGroqChat } from './helpers/groqKey.js'

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173'

test('Advanced Settings resets to collapsed every time Settings is opened', async ({ page }) => {
  await mockGroqStatus(page, { enabled: false })
  await page.goto(BASE_URL)

  // Direct open: collapsed
  await page.locator('.sidebar').getByRole('button', { name: 'Pengaturan', exact: true }).click()
  await expect(page.locator('.settings-advanced')).not.toHaveAttribute('open', '')

  // Locked AI CTA opens Advanced Settings once
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  await page.getByRole('button', { name: 'Buka Pengaturan', exact: true }).click()
  await expect(page.locator('.settings-advanced')).toHaveAttribute('open', '')

  // Leave and reopen via sidebar: MUST be collapsed again
  await page.locator('.sidebar').getByRole('button', { name: 'Kasir POS', exact: true }).click()
  await page.locator('.sidebar').getByRole('button', { name: 'Pengaturan', exact: true }).click()
  await expect(page.locator('.settings-advanced')).not.toHaveAttribute('open', '')

  // Manually open, leave, reopen: still collapsed
  await page.locator('.settings-advanced > summary').click()
  await expect(page.locator('.settings-advanced')).toHaveAttribute('open', '')
  await page.locator('.sidebar').getByRole('button', { name: 'Katalog & Stok', exact: true }).click()
  await page.locator('.sidebar').getByRole('button', { name: 'Pengaturan', exact: true }).click()
  await expect(page.locator('.settings-advanced')).not.toHaveAttribute('open', '')
})

test('every modal backdrop blurs the full viewport including sidebar and topbar', async ({ page }) => {
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))

  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  await page.addInitScript((todayKey) => {
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: new Date().toISOString(),
      data: {
        products: [],
        sales: [
          {
            id: 'TRX-0001',
            date: todayKey,
            time: '10:00',
            total: 16000,
            payment: 'Tunai',
            items: [{ productId: 'p5', quantity: 2, price: 8000, stockAfter: 16 }],
          },
        ],
        expenses: [
          { id: 'exp-1', label: 'Kertas HVS', amount: 50000, date: todayKey },
        ],
        aiMessages: [],
      },
    }))
  }, today)

  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto(BASE_URL)

  const assertFullViewportBlur = async (selector, label) => {
    const backdrop = page.locator(selector).last()
    await expect(backdrop, `${label} backdrop visible`).toBeVisible()
    // Wait past any 240ms view animation so final state is verified
    await page.waitForTimeout(260)
    const info = await backdrop.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const s = getComputedStyle(el)
      const hitCorner = document.elementFromPoint(16, 16)
      return {
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        vw: window.innerWidth,
        vh: window.innerHeight,
        backdropFilter: s.backdropFilter,
        bg: s.backgroundColor,
        cornerIsBackdrop: hitCorner === el || el.contains(hitCorner),
        cornerTag: hitCorner?.className || hitCorner?.tagName || '',
      }
    })
    expect(info.x, `${label} x`).toBeLessThanOrEqual(0)
    expect(info.y, `${label} y`).toBeLessThanOrEqual(0)
    expect(info.width, `${label} width`).toBeGreaterThanOrEqual(info.vw - 1)
    expect(info.height, `${label} height`).toBeGreaterThanOrEqual(info.vh - 1)
    expect(info.backdropFilter, `${label} blur`).toBe('blur(3px)')
    expect(info.bg, `${label} bg`).toBe('rgba(18, 23, 28, 0.44)')
    expect(info.cornerIsBackdrop, `${label} covers sidebar corner (hit=${info.cornerTag})`).toBe(true)
  }

  // Delete expense modal (image 2) & resulting notice modal (image 3)
  await page.getByRole('button', { name: 'Laporan Keuangan', exact: true }).click()
  await page.locator('.sidebar-subnav').getByRole('button', { name: 'Beban Operasional', exact: true }).click()
  await page.locator('button[aria-label^="Hapus beban "]').first().click()
  await assertFullViewportBlur('.modal-backdrop-globaliti', 'delete-expense')
  await page.getByRole('dialog').getByRole('button', { name: 'Hapus beban' }).click()
  await assertFullViewportBlur('.notice-modal-backdrop', 'notice-after-delete')
  await page.getByRole('button', { name: 'Tutup', exact: true }).click()

  // Add expense modal
  await page.getByRole('button', { name: 'Catat Beban', exact: true }).click()
  await assertFullViewportBlur('.modal-backdrop-globaliti', 'add-expense')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click()

  // Formal financial report preview
  await page.getByRole('button', { name: 'Cetak Laporan Keuangan', exact: true }).click()
  await assertFullViewportBlur('.preview-modal-overlay', 'finance-preview')
  await page.keyboard.press('Escape')

  // Daily sales preview
  await page.locator('.sidebar-subnav').getByRole('button', { name: 'Penjualan Harian', exact: true }).click()
  await page.getByRole('button', { name: 'Cetak Laporan Penjualan', exact: true }).click()
  await assertFullViewportBlur('.preview-modal-overlay', 'daily-preview')
  await page.keyboard.press('Escape')

  // Cancel sale item modal (PosNotesPanel portal)
  await page.getByRole('button', { name: 'Kasir POS', exact: true }).click()
  await page.locator('.pos-note-head').first().click()
  await page.locator('.pos-note-cancel').first().click()
  await assertFullViewportBlur('.modal-backdrop-globaliti', 'cancel-sale-item')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click()

  // Barcode print dialog
  await page.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()
  await page.getByRole('button', { name: 'Cetak barcode', exact: true }).click()
  await assertFullViewportBlur('.modal-backdrop-globaliti', 'barcode-print')
  await page.getByRole('dialog').getByRole('button', { name: 'Tutup', exact: true }).last().click()

  expect(errors).toEqual([])
})

test('SQLite atomic updateSaleAtomic and updateExpenseAtomic validate invariants', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'globaliti-ai-atomic-'))
  process.env.GLOBALITI_DB_FILE = path.join(tmpDir, 'store.db')
  const mod = await import(`../scripts/sqlite-store.mjs?t=${Date.now()}`)

  try {
    mod.getDb()
    // Initial p5 stock = 20
    const created = mod.createSaleAtomic({
      items: [{ productId: 'p5', quantity: 2, price: 8000 }],
      payment: 'Tunai',
      date: '2026-12-31',
      time: '22.12',
    })
    expect(created.sale.items[0].stockAfter).toBe(18)

    // Correct receipt quantity 2 -> 4 (deducts 2 more from stock: 18 -> 16)
    const updated = mod.updateSaleAtomic(created.sale.id, {
      itemUpdates: [{ productId: 'p5', quantity: 4 }],
    })
    expect(updated.ok).toBe(true)
    expect(updated.deletedSale).toBe(false)
    expect(updated.sale.total).toBe(32000)
    expect(updated.sale.items[0].quantity).toBe(4)
    expect(updated.sale.items[0].stockAfter).toBe(16)
    expect(updated.products[0].stock).toBe(16)

    // Reject over-stock correction (20 total -> cannot set to 25)
    expect(() => mod.updateSaleAtomic(created.sale.id, {
      itemUpdates: [{ productId: 'p5', quantity: 25 }],
    })).toThrow(/Stok/)
    expect(mod.getStoreData().products.find((p) => p.id === 'p5').stock).toBe(16)

    // Setting sole item qty to 0 restores stock and deletes receipt
    const removed = mod.updateSaleAtomic(created.sale.id, {
      itemUpdates: [{ productId: 'p5', quantity: 0 }],
    })
    expect(removed.deletedSale).toBe(true)
    expect(mod.getStoreData().products.find((p) => p.id === 'p5').stock).toBe(20)
    expect(mod.getStoreData().sales.length).toBe(0)

    // Expense update atomic
    const exp = mod.createExpenseAtomic({ label: 'Tinta', amount: 25000, date: '2026-12-31' })
    const expUpd = mod.updateExpenseAtomic(exp.expense.id, { label: 'Tinta Printer', amount: 30000 })
    expect(expUpd.expense.label).toBe('Tinta Printer')
    expect(expUpd.expense.amount).toBe(30000)
    expect(() => mod.updateExpenseAtomic(exp.expense.id, { amount: 0 })).toThrow()
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    } catch {}
  }
})

test('AI auto-executes query_store_data for full history and guards every write behind confirmation', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  const requestBodies = []
  await mockGroqChat(page, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}')
    requestBodies.push(body)

    if (requestBodies.length === 1) {
      // Turn 1 round 1: AI calls read-only query_store_data for sales (>10 receipts) & daily_sales & settings
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [{
            message: {
              content: '',
              tool_calls: [
                { id: 'r-sales', type: 'function', function: { name: 'query_store_data', arguments: JSON.stringify({ dataset: 'sales' }) } },
                { id: 'r-daily', type: 'function', function: { name: 'query_store_data', arguments: JSON.stringify({ dataset: 'daily_sales' }) } },
                { id: 'r-fin', type: 'function', function: { name: 'query_store_data', arguments: JSON.stringify({ dataset: 'finance_summary' }) } },
                { id: 'r-status', type: 'function', function: { name: 'query_store_data', arguments: JSON.stringify({ dataset: 'settings_and_status' }) } },
              ],
            },
          }],
        }),
      })
      return
    }
    if (requestBodies.length === 2) {
      // Turn 1 round 2: final answer after reading complete live datasets
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [{ message: { content: 'Seluruh 12 nota berhasil dibaca dari data toko.' } }],
        }),
      })
      return
    }
    if (requestBodies.length === 3) {
      // Turn 2: "nota 0006 sebenarnya sundae nya 4x" -> guarded manage_sale confirmation card
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [{
            message: {
              content: 'Saya telah menyiapkan kartu konfirmasi koreksi nota **TRX-0006**.',
              tool_calls: [
                {
                  id: 'w-sale-6',
                  type: 'function',
                  function: {
                    name: 'manage_sale',
                    arguments: JSON.stringify({
                      sale_id: ['0006'],
                      operation: 'set_item_quantity',
                      product_id: ['p5'],
                      quantity: 4,
                    }),
                  },
                },
              ],
            },
          }],
        }),
      })
      return
    }
    // Turn 3: profile + expense delete + product toggle -> all guarded
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{
          message: {
            content: 'Kartu konfirmasi sudah siap.',
            tool_calls: [
              { id: 'w-prof', type: 'function', function: { name: 'update_profile', arguments: JSON.stringify({ opening_cash: 250000, cost_ratio_percent: 60 }) } },
              { id: 'w-exp', type: 'function', function: { name: 'manage_expense', arguments: JSON.stringify({ expense_id: ['exp-1'], operation: 'delete' }) } },
              { id: 'w-prod', type: 'function', function: { name: 'manage_product', arguments: JSON.stringify({ operation: 'set_active', product_id: ['p1'], active: false }) } },
            ],
          },
        }],
      }),
    })
  })

  await page.addInitScript(() => {
    const sales = Array.from({ length: 12 }, (_, idx) => {
      const n = 12 - idx
      const id = `TRX-${String(n).padStart(4, '0')}`
      if (n === 6) {
        return {
          id,
          date: '2026-12-31',
          time: '22.12',
          total: 24000,
          payment: 'Tunai',
          items: [
            { productId: 'p5', quantity: 2, price: 8000, stockAfter: 18 },
            { productId: 'p1', quantity: 1, price: 8000, stockAfter: 23 },
          ],
        }
      }
      return {
        id,
        date: n > 8 ? '2026-12-31' : '2026-12-08',
        time: `10.${String(n).padStart(2, '0')}`,
        total: 8000,
        payment: 'Tunai',
        items: [{ productId: 'p1', quantity: 1, price: 8000, stockAfter: 24 - n }],
      }
    })
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: new Date().toISOString(),
      data: {
        products: [],
        sales,
        expenses: [{ id: 'exp-1', label: 'Beban Lama', amount: 15000, date: '2026-12-08' }],
        aiMessages: [],
      },
    }))
  })

  await page.goto(BASE_URL)
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  const log = page.getByRole('log')

  // Turn 1: Read-only loop executes automatically with ZERO confirmation cards
  await input.fill('List semua penjualan dan penjualan harian beserta neraca dan status cadangan')
  await input.press('Enter')
  await expect(log).toContainText('Seluruh 12 nota berhasil dibaca')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)

  // Verify the 4 tool payloads sent back to Groq include ALL 12 sales, stockBefore/stockAfter, balanceSheet, and masked Groq only
  const round2Msgs = requestBodies[1].messages
  const salesToolMsg = JSON.parse(round2Msgs.find((m) => m.role === 'tool' && m.tool_call_id === 'r-sales').content)
  expect(salesToolMsg.total).toBe(12)
  expect(salesToolMsg.rows.length).toBe(12)
  expect(salesToolMsg.rows.some((r) => r.id === 'TRX-0001')).toBe(true)

  const dailyToolMsg = JSON.parse(round2Msgs.find((m) => m.role === 'tool' && m.tool_call_id === 'r-daily').content)
  expect(dailyToolMsg.totalDays).toBe(2)
  const dec31 = dailyToolMsg.rows.find((d) => d.date === '2026-12-31')
  const sundae = dec31.products.find((p) => p.pid === 'p5')
  expect(sundae.stockBefore).toBe(20)
  expect(sundae.stockAfter).toBe(18)

  const finToolMsg = JSON.parse(round2Msgs.find((m) => m.role === 'tool' && m.tool_call_id === 'r-fin').content)
  expect(finToolMsg.balanceSheet.totalAssets).toBeGreaterThan(0)

  const statusToolMsg = JSON.parse(round2Msgs.find((m) => m.role === 'tool' && m.tool_call_id === 'r-status').content)
  expect(statusToolMsg.groq.configured).toBe(true)
  expect(statusToolMsg.groq.masked).not.toContain('gsk_live')

  // Turn 2: "nota 0006 sebenarnya sundae nya 4x" -> card only, NO mutation yet
  await input.fill('nota 0006 sebenarnya sundae nya 4x')
  await input.press('Enter')
  const saleCard = page.locator('.tool-call-card').filter({ hasText: 'Koreksi Nota' }).first()
  await expect(saleCard).toBeVisible()
  await expect(saleCard).toContainText('TRX-0006')
  await expect(saleCard).toContainText('2 → 4 unit')
  await expect(saleCard).toContainText('Rp 24.000 → Rp 40.000')

  // Apply confirmation card -> updates receipt AND deducts stock
  await saleCard.getByRole('button', { name: 'Terapkan Perubahan' }).click()
  await expect(saleCard).toContainText('Telah Diterapkan')

  // Turn 3: profile, delete expense, toggle product -> 3 guarded cards
  await input.fill('Ubah modal kas awal 250000, rasio HPP 60%, hapus beban lama, nonaktifkan Matcha Cup')
  await input.press('Enter')
  await expect(page.locator('.tool-call-card')).toHaveCount(4) // 1 applied + 3 pending
  await page.getByRole('button', { name: /Terapkan Semua \(3\)/ }).click()

  // Verify actual state reflected in Kasir POS (Aice Chocolate Sundae 20 - 2 = 18; Matcha Cup deactivated)
  await page.locator('.sidebar').getByRole('button', { name: 'Kasir POS', exact: true }).click()
  await expect(page.locator('.product-grid').getByRole('button', { name: /18\s+Aice Chocolate Sundae/i })).toBeVisible()
  await expect(page.locator('.product-grid').getByRole('button', { name: /Matcha Cup/i })).toHaveCount(0)
  await page.getByRole('button', { name: 'Lihat semua 12 nota', exact: true }).click()
  await expect(page.locator('.pos-notes-list')).toContainText('4x Aice Chocolate Sundae')
  await expect(page.locator('.pos-notes-list')).toContainText('40.000')
})

test('AI API failure shows warning banner and restores sent message to input without fake replies', async ({ page }) => {
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await mockGroqStatus(page, { enabled: true })
  await mockGroqChat(page, async (route) => {
    await route.fulfill({
      status: 429,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, error: { message: 'Batas permintaan asisten AI tercapai, silakan coba lagi sebentar' } }),
    })
  })
  await page.addInitScript(() => {
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: new Date().toISOString(),
      data: {
        products: [],
        sales: [
          {
            id: 'TRX-0005',
            date: '2026-12-31',
            time: '01.19',
            total: 5000,
            payment: 'Tunai',
            items: [{ productId: 'p3', quantity: 1, price: 5000, stockAfter: 31 }],
          },
        ],
        expenses: [],
        aiMessages: [
          { id: 'u-prev', role: 'user', text: 'Pesan lama', time: '01:00' },
          { id: 'a-prev', role: 'assistant', text: 'Balasan lama', time: '01:00' },
        ],
      },
    }))
  })

  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto(BASE_URL)
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  const log = page.getByRole('log')

  // Send fails: NO fake response, user message NOT moved into chat, text restored into input box, warning visible
  await input.fill('Transaksi terakhir beli apa?')
  await input.press('Enter')

  const banner = page.locator('.ai-engine-banner')
  await expect(banner).toBeVisible()
  await expect(banner).toHaveAttribute('role', 'alert')
  await expect(banner).toContainText('Batas permintaan asisten AI tercapai')
  await expect(input).toHaveValue('Transaksi terakhir beli apa?')
  await expect(log).not.toContainText('Transaksi terakhir beli apa?')
  await expect(log).not.toContainText('TRX-0005')
  await expect(log).not.toContainText('Mode lokal sementara')
  await expect(log.locator('.ai-message-bubble')).toHaveCount(2)

  // Edit fails: original chat history remains intact and edited draft stays in edit box
  await log.locator('.ai-message-bubble.user-side').first().hover()
  await page.getByRole('button', { name: 'Edit pesan', exact: true }).click()
  const editBox = page.getByRole('textbox', { name: 'Edit pesan' })
  await editBox.fill('Pesan lama yang diedit')
  await page.getByRole('button', { name: 'Kirim Ulang', exact: true }).click()

  await expect(banner).toBeVisible()
  await expect(editBox).toBeVisible()
  await expect(editBox).toHaveValue('Pesan lama yang diedit')
  await expect(log).toContainText('Balasan lama')
  expect(errors).toEqual([])
})

test('single manage_expense call with array expense_id deletes all matching expenses via batch confirmation', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  const batchIds = Array.from({ length: 24 }, (_, i) => `exp-burst-${i + 1}`)
  await mockGroqChat(page, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{
          message: {
            content: 'Kartu hapus untuk 24 beban QA sudah disiapkan.',
            tool_calls: [
              {
                id: 'tc-bulk-del',
                type: 'function',
                function: {
                  name: 'manage_expense',
                  arguments: JSON.stringify({ expense_id: batchIds, operation: 'delete' }),
                },
              },
            ],
          },
        }],
      }),
    })
  })

  await page.addInitScript(() => {
    const expenses = Array.from({ length: 24 }, (_, i) => ({
      id: `exp-burst-${i + 1}`,
      label: `QA burst exp ${i + 1}`,
      amount: 1,
      date: '2026-12-27',
    }))
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: new Date().toISOString(),
      data: { products: [], sales: [], expenses, aiMessages: [] },
    }))
  })

  await page.goto(BASE_URL)
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  await input.fill('Hapus semua beban QA burst exp')
  await input.press('Enter')

  await expect(page.locator('.tool-call-card')).toHaveCount(24)
  await expect(page.locator('.ai-batch-actions-bar')).toContainText('24 Tindakan')
  await page.getByRole('button', { name: 'Terapkan Semua (24)' }).click()
  await expect(page.locator('.tool-call-card.applied')).toHaveCount(24)

  await page.getByRole('button', { name: 'Laporan Keuangan', exact: true }).click()
  await page.locator('.sidebar-subnav').getByRole('button', { name: 'Beban Operasional', exact: true }).click()
  await expect(page.getByText('Belum ada beban operasional tercatat.')).toBeVisible()
})
