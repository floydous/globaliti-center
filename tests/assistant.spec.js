import { test, expect } from '@playwright/test'
import { useLocalAssistant } from './helpers/groqKey.js'

for (const [width, height] of [[320,568],[390,844],[768,1024],[1024,768],[1440,900]]) {
  test(`assistant full cycle ${width}x${height}`, async ({ page }) => {
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewportSize({ width, height })
    // Isolated browser context; force local fallback without using a real credential.
    await useLocalAssistant(page)
    await page.goto('http://127.0.0.1:4173')
    await expect(page.locator('.sidebar')).toContainText('Asisten AI')
    const launcher = page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true })
    await launcher.click()
    const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
    await expect(input).toBeFocused()
    await expect(page.getByRole('button', { name: 'Kirim', exact: true })).toBeDisabled()
    await input.fill('Tambah stok Matcha Cup 2')
    await input.press('Enter')
    await page.getByRole('button', { name: 'Terapkan Perubahan', exact: true }).click()
    await expect(page.getByRole('log')).toContainText('Telah Diterapkan')
    await input.press('Escape')
    await expect(page.getByRole('dialog', { name: 'Asisten Globaliti' })).toBeHidden()
    await expect(launcher).toBeFocused()
    await expect(page.getByRole('button', { name: '26 Matcha Cup Rp 8.000', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()
    await launcher.click()
    await expect(page.getByRole('log')).toContainText('Telah Diterapkan')
    await input.fill('Tambah stok Matcha Cup 3')
    await input.press('Enter')
    await page.getByRole('button', { name: 'Batalkan', exact: true }).click()
    await expect(page.getByRole('log')).toContainText('Dibatalkan')
    const box = await page.getByRole('dialog', { name: 'Asisten Globaliti' }).boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(height)
    const list = page.getByRole('log')
    expect(await list.evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight)).toBeLessThan(3)
    await page.screenshot({ path: `dogfood-output/screenshots/chat-${width}.png` })
    await page.getByRole('button', { name: 'Tutup asisten', exact: true }).click()
    await page.getByRole('button', { name: 'Kasir POS', exact: true }).click()
    await expect(page.getByRole('button', { name: '26 Matcha Cup Rp 8.000', exact: true })).toBeVisible()
    expect(errors).toEqual([])
  })
}

test('full-page Asisten AI tab renders ledger confirmation card cleanly on desktop and mobile', async ({ page }) => {
  await useLocalAssistant(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('http://127.0.0.1:4173')

  // Open Asisten AI from the sidebar
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  await expect(page.locator('.topbar-globaliti h1')).toHaveText('Asisten AI')
  await expect(page.locator('.ai-page-full')).toBeVisible()
  // Floating launcher hides while on the full-page AI tab
  await expect(page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true })).toHaveCount(0)

  // Quick-start prompt suggestions are visible on a fresh chat
  const promptBtn = page.getByRole('button', { name: 'Produk apa yang stoknya menipis?' })
  await expect(promptBtn).toBeVisible()

  // Trigger a record_sale confirmation card
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  await input.fill('Catat penjualan 2 Aice Crispy Balls QRIS')
  await input.press('Enter')

  const card = page.locator('.tool-call-card').first()
  await expect(card).toBeVisible()
  await expect(card.locator('.proposal-ledger')).toBeVisible()
  await expect(card.locator('.proposal-tag')).toHaveCount(0)

  // Check right-aligned footer and zero horizontal overflow on desktop
  const desktopMetrics = await page.evaluate(() => {
    const doc = document.documentElement
    const cardEl = document.querySelector('.tool-call-card')
    const footer = cardEl?.querySelector('.proposal-footer-actions')
    return {
      docOverflow: doc.scrollWidth - doc.clientWidth,
      cardOverflow: cardEl ? cardEl.scrollWidth - cardEl.clientWidth : 0,
      footerJustify: footer ? getComputedStyle(footer).justifyContent : null,
    }
  })
  expect(desktopMetrics.docOverflow).toBeLessThanOrEqual(0)
  expect(desktopMetrics.cardOverflow).toBeLessThanOrEqual(0)
  expect(desktopMetrics.footerJustify).toBe('flex-end')

  // Apply and confirm settled state replaces buttons cleanly without popping a blocking notice modal
  await card.getByRole('button', { name: 'Terapkan Perubahan' }).click()
  await expect(card).toContainText('Telah Diterapkan')
  await expect(card.locator('.proposal-footer-settled.applied')).toBeVisible()
  await expect(page.locator('.notice-modal-dialog')).toHaveCount(0)

  // Also verify mobile width has zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(150)
  const mobileOverflow = await page.evaluate(() => {
    const doc = document.documentElement
    const cardEl = document.querySelector('.tool-call-card')
    return {
      docOverflow: doc.scrollWidth - doc.clientWidth,
      cardOverflow: cardEl ? cardEl.scrollWidth - cardEl.clientWidth : 0,
    }
  })
  expect(mobileOverflow.docOverflow).toBeLessThanOrEqual(0)
  expect(mobileOverflow.cardOverflow).toBeLessThanOrEqual(0)
})

test('MarkdownContent renders GFM tables cleanly without raw pipes on desktop and mobile', async ({ page }) => {
  await page.route('**/api/groq-key', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: true, masked: 'gsk_...test' }) })
  )
  await page.route('**/api/groq/chat', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        choices: [{
          message: {
            content: [
              'Berikut daftar produk aktif di katalog Anda:',
              '',
              '| ID | Nama Produk | Stok | Harga Jual |',
              '| ---- | ---------- | ---: | ---: |',
              '| p1 | Matcha Cup | 22 | Rp 8.000 |',
              '| p2 | Vanilla Cone | 17 | Rp 7.000 |',
              '| p3 | **Cokelat Stick** | 27 | Rp 5.000 |',
              '',
              '> Total **3 produk** ditampilkan.',
            ].join('\n'),
          },
        }],
      }),
    })
  )

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('http://127.0.0.1:4173')
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  await input.fill('Tampilkan daftar produk')
  await input.press('Enter')

  const table = page.locator('.md-table')
  await expect(table).toBeVisible()
  await expect(table.locator('thead th')).toHaveCount(4)
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(table.locator('tbody td').nth(3)).toHaveAttribute('data-align', 'right')
  await expect(table.locator('tbody strong')).toHaveText('Cokelat Stick')
  await expect(page.locator('.md-blockquote')).toContainText('Total 3 produk ditampilkan.')
  const bubbleText = await page.locator('.ai-bubble-text').last().textContent()
  expect(bubbleText).not.toContain('| ---- |')
  expect(bubbleText).not.toContain('| p1 |')

  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(desktopOverflow).toBeLessThanOrEqual(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(150)
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(mobileOverflow).toBeLessThanOrEqual(0)
})

test('user messages hide avatar/username, show time only, and reveal copy/edit on hover', async ({ page }) => {
  await useLocalAssistant(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('http://127.0.0.1:4173')
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()

  const input = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
  await input.fill('Berapa stok Matcha Cup?')
  await input.press('Enter')

  const userBubble = page.locator('.ai-message-bubble.user-side').first()
  await expect(userBubble).toBeVisible()
  await expect(userBubble.locator('.ai-avatar')).toHaveCount(0)
  await expect(userBubble).not.toContainText('Pengelola')
  await expect(userBubble.locator('.ai-user-time')).toBeVisible()

  const actions = userBubble.locator('.ai-user-actions')
  await expect(actions).toHaveCSS('opacity', '0')

  await userBubble.hover()
  await expect(actions).toHaveCSS('opacity', '1')

  // Copy button feedback
  await userBubble.getByRole('button', { name: 'Salin pesan' }).click()
  await expect(userBubble.getByRole('button', { name: 'Pesan disalin' })).toBeVisible()

  // Edit inline and resend
  await userBubble.getByRole('button', { name: 'Edit pesan' }).click()
  const editBox = userBubble.getByRole('textbox', { name: 'Edit pesan' })
  await expect(editBox).toBeFocused()
  await editBox.fill('Berapa stok Vanilla Cone?')
  await userBubble.getByRole('button', { name: 'Kirim Ulang' }).click()

  await expect(page.locator('.ai-message-bubble.user-side').first()).toContainText('Berapa stok Vanilla Cone?')
  await expect(page.locator('.ai-message-bubble.assistant-side').last()).toContainText('Vanilla Cone')

  // Clear chat resets quietly without popping a blocking notice modal
  await page.getByRole('button', { name: 'Bersihkan Chat' }).click()
  await expect(page.locator('.ai-message-bubble.user-side')).toHaveCount(0)
  await expect(page.locator('.notice-modal-dialog')).toHaveCount(0)
})

test('full-page Asisten AI stays inactive when Groq API key is not configured', async ({ page }) => {
  const chatRequests = []
  await page.route('**/api/groq-key', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: false, masked: '' }) })
  )
  await page.route('**/api/groq/chat', (route) => {
    chatRequests.push(route.request().url())
    return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Missing key' } }) })
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('http://127.0.0.1:4173')

  // Floating launcher stays disabled
  await expect(page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true })).toBeDisabled()

  // Full-page Asisten AI shows centered disabled state with no greeting or composer
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  const notice = page.locator('#ai-groq-disabled-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toContainText('Asisten AI Belum Aktif')
  await expect(page.locator('.ai-messages-list')).toHaveCount(0)
  await expect(page.getByText('Halo! Saya Asisten Globaliti')).toHaveCount(0)
  await expect(page.locator('.ai-quick-prompt')).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Pesan untuk asisten' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Kirim', exact: true })).toHaveCount(0)
  expect(chatRequests).toEqual([])

  // Action button routes straight to Pengaturan with Advanced Settings expanded
  await page.getByRole('button', { name: 'Buka Pengaturan', exact: true }).click()
  await expect(page.locator('.topbar-globaliti h1')).toHaveText('Pengaturan')
  await expect(page.locator('.settings-advanced')).toHaveAttribute('open', '')
})
