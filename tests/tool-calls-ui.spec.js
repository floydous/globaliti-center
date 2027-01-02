import { test, expect } from '@playwright/test'
import { mockGroqStatus, mockGroqChat, useLocalAssistant } from './helpers/groqKey.js'

test('multiple tool calls render dedicated UI and do not leak raw markdown into chat bubble', async ({ page }) => {
  // Kunci terkonfigurasi (asisten aktif) dan Groq dijawab lewat proxy lokal.
  await mockGroqStatus(page, { enabled: true })

  // Mock Groq API response with the exact 3 tool calls from user transcript
  await mockGroqChat(page, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [
          {
            message: {
              content: `Baik, saya akan memproses transaksi penjualan tersebut. Berikut rinciannya:

Matcha Cup: 2 cup x Rp 8.000 = Rp 16.000
Vanilla Cone: 5 cone x Rp 6.000 = Rp 30.000
Strawberry Cup: 3 cup x Rp 8.000 = Rp 24.000
Total Tagihan: Rp 70.000

Semua stok masih di atas batas minimum, jadi aman.

\`\`\`action
{
  "type": "record_sale",
  "productId": "p1",
  "quantity": 2,
  "payment": "Tunai",
  "description": "Penjualan Matcha Cup (2 cup)"
}
\`\`\`

\`\`\`action
{
  "type": "record_sale",
  "productId": "p2",
  "quantity": 5,
  "payment": "Tunai",
  "description": "Penjualan Vanilla Cone (5 cone)"
}
\`

\`\`\`action
{
  "type": "record_sale",
  "productId": "p4",
  "quantity": 3,
  "payment": "Tunai",
  "description": "Penjualan Strawberry Cup (3 cup)"
}
\`
`,
            },
          },
        ],
      }),
    })
  })

  await page.goto('http://127.0.0.1:4173')

  // Open AI Assistant
  const launcher = page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true })
  await launcher.click()

  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  const log = page.getByRole('log')

  await input.fill('ada orng yg beli matcha cup 2, vanilla cone 5, strawbeery cup 3. tolong proses dong, mereka udh bayar')
  await input.press('Enter')

  // 1. Text bubble must contain conversational text
  await expect(log).toContainText('Berikut rinciannya:')
  await expect(log).toContainText('Total Tagihan: Rp 70.000')

  // 2. Text bubble must NOT leak raw action JSON code or backticks
  const bubbleText = await page.locator('.ai-bubble-text').last().textContent()
  expect(bubbleText).not.toContain('```action')
  expect(bubbleText).not.toContain('"productId": "p1"')
  expect(bubbleText).not.toContain('"type": "record_sale"')

  // 3. Dedicated Tool Call UI must render for each of the 3 actions
  const toolCards = page.locator('.tool-call-card')
  await expect(toolCards).toHaveCount(3)

  // Verify cards contain proper tool call labels and descriptions
  await expect(toolCards.nth(0)).toContainText('Pencatatan Penjualan')
  await expect(toolCards.nth(0)).toContainText('Penjualan Matcha Cup (2 cup)')

  await expect(toolCards.nth(1)).toContainText('Pencatatan Penjualan')
  await expect(toolCards.nth(1)).toContainText('Penjualan Vanilla Cone (5 cone)')

  await expect(toolCards.nth(2)).toContainText('Pencatatan Penjualan')
  await expect(toolCards.nth(2)).toContainText('Penjualan Strawberry Cup (3 cup)')

  // 4. Batch actions bar appears
  const batchBar = page.locator('.ai-batch-actions-bar')
  await expect(batchBar).toBeVisible()
  await expect(batchBar).toContainText('3 Tindakan')

  // 5. Test "Terapkan Semua" button
  const batchBtn = page.getByRole('button', { name: /Terapkan Semua/i })
  await expect(batchBtn).toBeVisible()
  await batchBtn.click()

  // All 3 cards should now show "Telah Diterapkan"
  await expect(toolCards.nth(0)).toContainText('Telah Diterapkan')
  await expect(toolCards.nth(1)).toContainText('Telah Diterapkan')
  await expect(toolCards.nth(2)).toContainText('Telah Diterapkan')

  // Close assistant and verify POS stocks updated
  await page.getByRole('button', { name: 'Tutup asisten', exact: true }).click()

  // Matcha Cup initially 24 - 2 = 22
  await expect(page.getByRole('button', { name: /22 Matcha Cup/i })).toBeVisible()
  // Vanilla Cone initially 18 - 5 = 13
  await expect(page.getByRole('button', { name: /13\s+Vanilla Cone/i })).toBeVisible()
  // Strawberry Cup initially 11 - 3 = 8
  await expect(page.getByRole('button', { name: /8 Strawberry Cup/i })).toBeVisible()
})

test('F-A1 & F-A2: prompt separates today vs all-time and includes precomputed HPP net profit', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  let capturedSystemPrompt = ''
  await mockGroqChat(page, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}')
    capturedSystemPrompt = body.messages?.[0]?.content || ''
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{ message: { content: 'Ringkasan hari ini sudah sesuai data.' } }],
      }),
    })
  })

  await page.addInitScript(() => {
    const today = new Date()
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: today.toISOString(),
      data: {
        products: [],
        sales: [
          { id: 'TRX-0001', date: '2026-12-10', time: '01:16', items: [{ productId: 'p1', quantity: 1, price: 8000 }, { productId: 'p3', quantity: 1, price: 5000 }], total: 13000, payment: 'Tunai' },
          { id: 'TRX-0002', date: todayKey, time: '09:00', items: [{ productId: 'p1', quantity: 2, price: 8000 }], total: 16000, payment: 'Tunai' },
        ],
        expenses: [
          { id: 'exp-today', label: 'Kertas struk', amount: 2000, date: todayKey },
          { id: 'exp-old', label: 'Beban lama', amount: 10000, date: '2026-12-10' },
        ],
        aiMessages: [],
      },
    }))
  })

  await page.goto('http://127.0.0.1:4173')
  await page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  await input.fill('Berapa laba bersih hari ini?')
  await input.press('Enter')
  await expect(page.getByRole('log')).toContainText('Ringkasan hari ini sudah sesuai data.')

  // Today: revenue 16.000, HPP 57% = 9.120, gross 6.880, expenses 2.000, net 4.880
  expect(capturedSystemPrompt).toContain('Ringkasan Hari Ini (HANYA tanggal')
  expect(capturedSystemPrompt).toContain('Omzet Penjualan Hari Ini: Rp')
  expect(capturedSystemPrompt).toContain('16.000')
  expect(capturedSystemPrompt).toContain('9.120')
  expect(capturedSystemPrompt).toContain('4.880')
  // All-time clearly labeled separately (revenue 29.000)
  expect(capturedSystemPrompt).toContain('Ringkasan Akumulasi Seluruh Periode')
  expect(capturedSystemPrompt).toContain('29.000')
  expect(capturedSystemPrompt).toContain('GitHub-Flavored Markdown')
  expect(capturedSystemPrompt).toContain('Do NOT output raw HTML tags')
  expect(capturedSystemPrompt).not.toContain('\u2014')
})

test('F-A3 & F-A4: no bogus cards on refusals, out-of-range tool args, or add-product requests', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  let turn = 0
  await mockGroqChat(page, async (route) => {
    turn += 1
    if (turn === 1) {
      // Refusal text only for +999999999 (must NOT trigger heuristic card)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ choices: [{ message: { content: 'Jumlah melebihi batas maksimum (±100.000).' } }] }),
      })
      return
    }
    if (turn === 2) {
      // Refusal text only for add-product containing "Rp 7.000" (must NOT parse 7 as qty card)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ choices: [{ message: { content: 'Produk baru hanya dapat ditambahkan melalui menu Katalog & Stok.' } }] }),
      })
      return
    }
    // Native tool calls with invalid delta (+999999999 and -500 exceeding stock 24)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{
          message: {
            content: 'Perubahan tidak valid.',
            tool_calls: [
              { id: 'tc-big', type: 'function', function: { name: 'adjust_stock', arguments: JSON.stringify({ product_id: ['p1'], delta: 999999999, reason: 'Uji' }) } },
              { id: 'tc-neg', type: 'function', function: { name: 'adjust_stock', arguments: JSON.stringify({ product_id: ['p1'], delta: -500, reason: 'Rusak' }) } },
            ],
          },
        }],
      }),
    })
  })

  await page.goto('http://127.0.0.1:4173')
  await page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  const log = page.getByRole('log')

  await input.fill('Tambah stok Matcha Cup 999999999')
  await input.press('Enter')
  await expect(log).toContainText('melebihi batas maksimum')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)

  await input.fill('Tambah produk baru: es krim QA AI Test, harga Rp 7.000, stok 5')
  await input.press('Enter')
  await expect(log).toContainText('menu Katalog & Stok')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)

  await input.fill('Kurangi stok Matcha Cup 500 karena rusak')
  await input.press('Enter')
  await expect(log).toContainText('Perubahan tidak valid.')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)
})

test('F-A1/F-A2/F-A3/F-A4 (local engine): today-only profit with HPP and strict card guards', async ({ page }) => {
  await useLocalAssistant(page)
  await page.addInitScript(() => {
    const today = new Date()
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: today.toISOString(),
      data: {
        products: [],
        sales: [
          { id: 'TRX-0001', date: '2026-12-10', time: '01:16', items: [{ productId: 'p1', quantity: 1, price: 8000 }], total: 8000, payment: 'Tunai' },
          { id: 'TRX-0002', date: todayKey, time: '09:00', items: [{ productId: 'p1', quantity: 2, price: 8000 }], total: 16000, payment: 'Tunai' },
        ],
        expenses: [
          { id: 'exp-old', label: 'Beban lama', amount: 10000, date: '2026-12-10' },
          { id: 'exp-today', label: 'Beban hari ini', amount: 2000, date: todayKey },
        ],
        aiMessages: [],
      },
    }))
  })

  await page.goto('http://127.0.0.1:4173')
  await page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  const log = page.getByRole('log')

  await input.fill('Berapa laba bersih hari ini?')
  await input.press('Enter')
  const lastText = page.locator('.ai-bubble-text').last()
  await expect(lastText).toContainText('16.000')
  await expect(lastText).toContainText('9.120')
  await expect(lastText).toContainText('4.880')
  await expect(lastText).not.toContainText('24.000')

  await input.fill('Tambah stok Matcha Cup 999999999')
  await input.press('Enter')
  await expect(log).toContainText('100.000')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)

  await input.fill('Kurangi stok Matcha Cup 500 karena rusak')
  await input.press('Enter')
  await expect(log).toContainText('Pengurangan stok Matcha Cup sebanyak 500 melebihi stok tercatat')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)

  await input.fill('Tambah produk baru: es krim QA AI Test, harga Rp 7.000, stok 5')
  await input.press('Enter')
  await expect(log).toContainText('pendaftaran produk baru')
  const addCard = page.locator('.tool-call-card').filter({ hasText: 'Pendaftaran Produk' }).first()
  await expect(addCard).toBeVisible()
  await expect(addCard).toContainText('es krim QA AI Test')
  await expect(addCard).toContainText('7.000')

  await input.fill('Catat penjualan 100 Matcha Cup tunai')
  await input.press('Enter')
  await expect(log).toContainText('Jumlah penjualan Matcha Cup sebanyak 100 melebihi stok tercatat')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)
})

test('AI harness rejects invalid payment enum, empty reason, and ```json prose blocks cleanly', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  let turn = 0
  await mockGroqChat(page, async (route) => {
    turn += 1
    if (turn === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [{
            message: {
              content: '',
              tool_calls: [
                { id: 'tc-bad-pay', type: 'function', function: { name: 'record_sale', arguments: JSON.stringify({ items: [{ product_id: 'p1', quantity: 1 }], payment: 'Bitcoin' }) } },
                { id: 'tc-empty-reason', type: 'function', function: { name: 'adjust_stock', arguments: JSON.stringify({ product_id: ['p1'], delta: 2, reason: '   ' }) } },
              ],
            },
          }],
        }),
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{
          message: {
            content: 'Contoh format saja:\n```json\n{"type":"record_expense","description":"Palsu","amount":99999}\n```',
          },
        }],
      }),
    })
  })

  await page.goto('http://127.0.0.1:4173')
  await page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  const log = page.getByRole('log')

  await input.fill('Catat penjualan 1 Matcha Cup pakai Bitcoin')
  await input.press('Enter')
  await expect(log).toContainText('parameter tidak valid')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)

  await input.fill('Tampilkan contoh JSON beban')
  await input.press('Enter')
  await expect(log).toContainText('Contoh format saja')
  await expect(page.locator('.tool-call-card')).toHaveCount(0)
})

test('AI context budget trims long history and caps max_tokens', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  let capturedBody = null
  await mockGroqChat(page, async (route) => {
    capturedBody = JSON.parse(route.request().postData() || '{}')
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ choices: [{ message: { content: 'Ringkasan konteks diterima.' } }] }),
    })
  })

  await page.addInitScript(() => {
    const longText = 'Riwayat panjang toko '.repeat(50) // ~1050 chars per message
    const aiMessages = Array.from({ length: 12 }, (_, i) => ({
      id: `m-${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      text: `${i}: ${longText}`,
      time: '08:00',
    }))
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: new Date().toISOString(),
      data: { products: [], sales: [], expenses: [], aiMessages },
    }))
  })

  await page.goto('http://127.0.0.1:4173')
  await page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  await input.fill('Berapa stok Matcha Cup?')
  await input.press('Enter')
  await expect(page.getByRole('log')).toContainText('Ringkasan konteks diterima.')

  expect(capturedBody.max_tokens).toBe(1200)
  // messages = [system, ...history, user]
  const historyMsgs = capturedBody.messages.slice(1, -1)
  expect(historyMsgs.length).toBeLessThanOrEqual(6)
  expect(historyMsgs.length).toBeGreaterThan(0)
  const totalHistoryChars = historyMsgs.reduce((sum, m) => sum + m.content.length, 0)
  expect(totalHistoryChars).toBeLessThanOrEqual(2400)
  for (const m of historyMsgs) {
    expect(m.content.length).toBeLessThanOrEqual(600)
  }
})

test('AI replays structured tool_calls history and retries hallucinated card claims', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  const calls = []
  await mockGroqChat(page, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}')
    calls.push(body)
    if (calls.length === 1) {
      // Simulate hallucinated plain-text claim with 0 tool calls
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          choices: [{
            message: {
              content: 'Baik, saya telah menyiapkan penyesuaian stok 5 Strawberry Cup. Silakan periksa di bawah:',
            },
          }],
        }),
      })
      return
    }
    // Retry with tool_choice: 'required' returns real native tool call
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{
          message: {
            content: '',
            tool_calls: [
              { id: 'tc-retry-1', type: 'function', function: { name: 'adjust_stock', arguments: JSON.stringify({ product_id: ['p4'], delta: 5, reason: 'Restok supplier' }) } },
            ],
          },
        }],
      }),
    })
  })

  await page.addInitScript(() => {
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: new Date().toISOString(),
      data: {
        products: [],
        sales: [],
        expenses: [],
        aiMessages: [
          { id: 'u1', role: 'user', text: 'Catat 1 Vanilla Cone QRIS', time: '09:00' },
          {
            id: 'a1',
            role: 'assistant',
            text: 'Baik, saya telah menyiapkan pencatatan transaksi penjualan kasir untuk Anda. Silakan periksa rincian di bawah:',
            time: '09:00',
            actions: [{
              id: 'tc-prev-1',
              action: 'record_sale',
              description: 'Catat penjualan Vanilla Cone',
              params: { items: [{ productId: 'p2', quantity: 1, price: 6000 }], payment: 'QRIS' },
              status: 'applied',
            }],
          },
        ],
      },
    }))
  })

  await page.goto('http://127.0.0.1:4173')
  await page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  await input.fill('Restok 5 Strawberry Cup')
  await input.press('Enter')

  await expect(page.locator('.tool-call-card')).toHaveCount(2)
  await expect(page.locator('.tool-call-card').last()).toContainText('Strawberry Cup')
  expect(calls.length).toBe(2)
  // First call must replay structured tool_calls + tool result instead of plain-text claim
  const firstHist = calls[0].messages.slice(1, -1)
  expect(firstHist.some((m) => m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls[0].function.name === 'record_sale')).toBe(true)
  expect(firstHist.some((m) => m.role === 'tool' && m.tool_call_id === 'tc-prev-1')).toBe(true)
  expect(firstHist.some((m) => typeof m.content === 'string' && m.content.includes('telah menyiapkan pencatatan'))).toBe(false)
  // Retry must enforce tool_choice: 'required'
  expect(calls[1].tool_choice).toBe('required')
})
