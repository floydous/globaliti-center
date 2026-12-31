import { test, expect } from '@playwright/test'

// Kontrol yang tidak boleh tertutup oleh lapisan apa pun yang melayang di atas konten.
const coveredBy = (page, selector) =>
  page.evaluate((sel) => {
    const layers = [...document.querySelectorAll('.assistant-launcher, .assistant-panel, .notice-toast')]
    const hits = []
    // Konten yang menggulir di bawah bar atas yang menempel tersembunyi oleh bar itu sendiri,
    // bukan oleh lapisan melayang; hanya kontrol di luar bar yang diperiksa.
    const barBottom = document.querySelector('.topbar-globaliti')?.getBoundingClientRect().bottom ?? 0
    for (const el of document.querySelectorAll(sel)) {
      if (layers.some(l => l === el || l.contains(el) || el.contains(l))) continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) continue
      if (r.bottom < 0 || r.top > innerHeight) continue
      if (r.top < barBottom) continue
      for (const layer of layers) {
        const l = layer.getBoundingClientRect()
        if (l.width === 0 || l.height === 0) continue
        const area = Math.max(0, Math.min(r.right, l.right) - Math.max(r.left, l.left)) *
                     Math.max(0, Math.min(r.bottom, l.bottom) - Math.max(r.top, l.top))
        if (area / (r.width * r.height) > 0.2) {
          hits.push({ text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40), layer: layer.className })
        }
      }
    }
    return hits
  }, selector)

for (const [width, height] of [[1440, 900], [768, 1024], [390, 844]]) {
  test(`no overlay covers a control at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('http://127.0.0.1:4173')
    await page.waitForTimeout(400)

    for (const view of ['Kasir POS', 'Katalog & Stok', 'Laporan Keuangan', 'Asisten AI', 'Pengaturan']) {
      await page.getByRole('button', { name: view, exact: true }).click()
      await page.waitForTimeout(300)
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.waitForTimeout(300)
      expect(await coveredBy(page, 'button, a, input, select, [role="tab"]'), `${view} @ ${width}`).toEqual([])
    }
  })
}

test('the page title stays visible when scrolled on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('http://127.0.0.1:4173')
  await page.evaluate(() => window.scrollTo(0, 900))
  await page.waitForTimeout(400)
  const title = await page.locator('.topbar-globaliti h1').boundingBox()
  const nav = await page.locator('.sidebar').boundingBox()
  expect(title.y, 'judul harus di bawah nav, bukan tertutup').toBeGreaterThanOrEqual(nav.y + nav.height - 1)
  expect(title.y, 'judul harus tetap terlihat di layar').toBeLessThan(844)
})

test('the formal report preview closes on Escape', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173')
  await page.getByRole('button', { name: 'Laporan Keuangan', exact: true }).click()
  await page.getByRole('button', { name: 'Cetak Laporan Keuangan', exact: true }).click()
  await expect(page.locator('.preview-modal-overlay')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.preview-modal-overlay')).toHaveCount(0)
})

test('modals have no double dividers, keep right-aligned footers, and never overflow', async ({ page }) => {
  const assertCleanModal = async (label) => {
    const result = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]')
      if (!dialog) return { missing: true }
      const kids = [...dialog.children].filter((el) => {
        const s = getComputedStyle(el)
        return s.display !== 'none' && s.visibility !== 'hidden' && el.getBoundingClientRect().height > 0
      })
      const doubleDividers = []
      for (let i = 0; i < kids.length - 1; i++) {
        const a = getComputedStyle(kids[i])
        const b = getComputedStyle(kids[i + 1])
        const aBottom = parseFloat(a.borderBottomWidth) >= 1 && a.borderBottomStyle !== 'none' && a.borderBottomColor !== 'rgba(0, 0, 0, 0)'
        const bTop = parseFloat(b.borderTopWidth) >= 1 && b.borderTopStyle !== 'none' && b.borderTopColor !== 'rgba(0, 0, 0, 0)'
        if (aBottom && bTop) doubleDividers.push(`${kids[i].className} -> ${kids[i + 1].className}`)
      }
      const footer = dialog.querySelector('.modal-footer')
      const justify = footer ? getComputedStyle(footer).justifyContent : null
      return {
        missing: false,
        overflowX: dialog.scrollWidth - dialog.clientWidth,
        doubleDividers,
        justify,
      }
    })
    expect(result.missing, label).toBe(false)
    expect(result.overflowX, `${label} overflow`).toBeLessThanOrEqual(0)
    expect(result.doubleDividers, `${label} double dividers`).toEqual([])
    if (result.justify !== null) {
      expect(result.justify, `${label} footer justifyContent`).toBe('flex-end')
    }
  }

  await page.addInitScript(() => {
    const today = new Date().toISOString().slice(0, 10)
    localStorage.setItem('globaliti_store_v1', JSON.stringify({
      version: 1,
      savedAt: new Date().toISOString(),
      data: {
        products: [],
        sales: [],
        expenses: [{ id: 'exp-1', label: 'x'.repeat(160), amount: 5000, date: today }],
        aiMessages: [],
      },
    }))
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('http://127.0.0.1:4173')

  // Payment confirm modal
  await page.locator('.product-tile').first().click()
  await page.getByRole('button', { name: /Bayar Rp/ }).click()
  await assertCleanModal('payment-confirm')
  await page.getByRole('dialog').getByRole('button', { name: 'Kembali' }).click()

  // Barcode print dialog (empty state when no valid EAN-13 barcodes exist)
  await page.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()
  await page.getByRole('button', { name: 'Cetak barcode' }).click()
  await assertCleanModal('barcode-print-empty')
  await expect(page.getByRole('dialog').getByRole('button', { name: /Unduh Gambar \(PNG\)/ })).toBeDisabled()
  await expect(page.getByRole('dialog').getByRole('tab')).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Tutup', exact: true }).last().click()

  await page.locator('button[aria-label^="Hapus "]').first().click()
  await assertCleanModal('delete-product')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click()

  // Add expense + Delete expense (long unbroken label) modals
  await page.getByRole('button', { name: 'Laporan Keuangan', exact: true }).click()
  await page.getByRole('button', { name: 'Catat Beban' }).click()
  await assertCleanModal('add-expense')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click()

  await page.locator('.sidebar-subnav').getByRole('button', { name: 'Beban Operasional', exact: true }).click()
  await page.locator('button[aria-label^="Hapus beban "]').first().click()
  await assertCleanModal('delete-expense')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click()

  // Reset stock modal inside collapsed Advanced Settings
  await page.getByRole('button', { name: 'Pengaturan', exact: true }).click()
  await page.locator('.settings-advanced > summary').click()
  await page.getByRole('button', { name: 'Nolkan Semua Stok' }).click()
  await assertCleanModal('reset-stock')
  await page.getByRole('dialog').getByRole('button', { name: 'Batal', exact: true }).click()
})
