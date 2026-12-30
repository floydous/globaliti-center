import { test, expect } from '@playwright/test'

test.describe('Konsep kategori, unit, dan harga modal dihapus', () => {
  test('form produk tidak punya field Kategori, Unit, atau Harga modal', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()
    await page.getByRole('button', { name: 'Tambah Produk', exact: true }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).not.toContainText('Kategori')
    await expect(dialog).not.toContainText('Unit')
    await expect(dialog).not.toContainText('Harga modal')
    await expect(dialog).not.toContainText('Batas stok rendah')

    // Yang tersisa memang masih ada.
    await expect(dialog).toContainText('Barcode produk')
    await expect(dialog).toContainText('Nama produk')
    await expect(dialog).toContainText('Harga jual')
    await expect(dialog).toContainText('Stok awal')
  })

  test('kartu katalog tidak menampilkan badge kategori, modal, atau margin', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()

    const card = page.locator('.catalog-box-card').filter({ hasText: 'Matcha Cup' })
    await expect(card).toBeVisible()
    await expect(card.locator('.box-category-badge')).toHaveCount(0)
    await expect(card.locator('.box-cost-val')).toHaveCount(0)
    await expect(card.locator('.box-margin-val')).toHaveCount(0)
    await expect(card).not.toContainText('Es krim')
    await expect(card).not.toContainText('Modal')
  })

  test('catatan beban tidak memakai kategori, kolomnya dihapus dari tabel', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button', { name: 'Laporan Keuangan', exact: true }).click()
    await page.locator('.sidebar-subnav').getByRole('button', { name: 'Beban Operasional' }).click()

    await expect(page.locator('.finance-simple-table thead')).not.toContainText('Kategori')
  })

  test('modal Catat Beban tidak punya pilihan kategori', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button', { name: 'Laporan Keuangan', exact: true }).click()
    await page.getByRole('button', { name: 'Catat Beban', exact: true }).click()

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).not.toContainText('Kategori')
  })

  test('produk tersimpan tanpa field kategori, unit, dan harga modal', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()
    await page.getByRole('button', { name: 'Tambah Produk', exact: true }).click()

    const dialog = page.getByRole('dialog')
    await dialog.locator('input[name="barcode"]').fill('8991111222333')
    await dialog.locator('input[name="name"]').fill('Uji Produk')
    await dialog.getByRole('button', { name: 'Simpan produk' }).click()

    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('globaliti_store_v1')).data.products
    )
    const created = stored.find((p) => p.name === 'Uji Produk')
    expect(created).toBeTruthy()
    expect(created).not.toHaveProperty('category')
    expect(created).not.toHaveProperty('unit')
    expect(created).not.toHaveProperty('cost')
    expect(created).not.toHaveProperty('reorderPoint')
  })

  test('data lama dengan field yang dihapus tetap dimuat dan dibersihkan', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('globaliti_store_v1', JSON.stringify({
        version: 1,
        savedAt: '2026-10-01T00:00:00.000Z',
        data: {
          products: [{
            id: 'p1', barcode: '8990000000010', name: 'Matcha Cup',
            category: 'Es krim', unit: 'cup', price: 8000, cost: 4500,
            stock: 24, reorderPoint: 8, active: true,
          }],
          sales: [],
          expenses: [{
            id: 'exp-1', label: 'Beli Kertas', category: 'Bahan Habis Pakai',
            amount: 96000, date: '2026-09-17',
          }],
          aiMessages: [],
        },
      }))
    })
    await page.goto('http://127.0.0.1:4173')

    // Tidak ada error penyimpanan dan produk tetap tampil.
    await expect(page.locator('.storage-warning')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Matcha Cup/ }).first()).toBeVisible()

    // Field yang sudah dihapus dibuang saat disimpan ulang.
    await page.waitForTimeout(300)
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('globaliti_store_v1')).data
    )
    expect(stored.products[0]).not.toHaveProperty('category')
    expect(stored.products[0]).not.toHaveProperty('unit')
    expect(stored.products[0]).not.toHaveProperty('cost')
    expect(stored.products[0]).not.toHaveProperty('reorderPoint')
    expect(stored.expenses[0]).not.toHaveProperty('category')
  })

  test('menolak harga negatif dan menyinkronkan perubahan harga lintas tab', async ({ context }) => {
    const pageA = await context.newPage()
    const pageB = await context.newPage()
    await pageA.goto('http://127.0.0.1:4173')
    await pageB.goto('http://127.0.0.1:4173')

    await pageA.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()
    await pageB.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()

    const cardA = pageA.locator('.catalog-box-card').filter({ hasText: 'Matcha Cup' })
    const cardB = pageB.locator('.catalog-box-card').filter({ hasText: 'Matcha Cup' })
    await expect(cardA).toContainText('8.000')
    await expect(cardB).toContainText('8.000')

    // Coba simpan harga negatif (-1) dengan bypass validasi HTML5 untuk memastikan JS validator menolak
    await cardA.getByTitle('Edit produk').click()
    const dialog = pageA.getByRole('dialog')
    await dialog.locator('input[name="price"]').fill('-1')
    await dialog.evaluate((form) => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    await expect(dialog).toBeVisible()
    await expect(cardA).toContainText('8.000')

    // Ubah harga valid di tab A dan pastikan tab B ikut berubah tanpa reload
    await dialog.locator('input[name="price"]').fill('9000')
    await dialog.getByRole('button', { name: 'Simpan produk' }).click()
    await expect(cardA).toContainText('9.000')
    await expect(cardB).toContainText('9.000')
  })

  test('menolak harga dan stok kosong tanpa mengubahnya menjadi nol', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173')
    await page.getByRole('button', { name: 'Katalog & Stok', exact: true }).click()

    const card = page.locator('.catalog-box-card').filter({ hasText: 'Matcha Cup' })
    await expect(card).toContainText('8.000')
    await expect(card).toContainText('24')

    await card.getByTitle('Edit produk').click()
    const dialog = page.getByRole('dialog')
    const priceInput = dialog.locator('input[name="price"]')
    const stockInput = dialog.locator('input[name="stock"]')

    // Kosongkan harga: nilai input harus tetap kosong (bukan "0") dan submit ditolak
    await priceInput.fill('')
    await expect(priceInput).toHaveValue('')
    await dialog.getByRole('button', { name: 'Simpan produk' }).click()
    await expect(dialog).toBeVisible()
    await expect(page.getByRole('status')).toContainText('Harga jual wajib diisi')
    await page.getByRole('status').getByRole('button', { name: 'Tutup', exact: true }).click()

    // Kembalikan harga lalu kosongkan stok
    await priceInput.fill('8000')
    await stockInput.fill('')
    await expect(stockInput).toHaveValue('')
    await dialog.getByRole('button', { name: 'Simpan produk' }).click()
    await expect(dialog).toBeVisible()
    await expect(page.getByRole('status')).toContainText('Stok awal wajib diisi')
    await page.getByRole('status').getByRole('button', { name: 'Tutup', exact: true }).click()

    await dialog.getByRole('button', { name: 'Batal' }).click()
    await expect(card).toContainText('8.000')
    await expect(card).toContainText('24')
  })

  test('mencegah oversell saat dua tab checkout unit terakhir bersamaan di mode lokal', async ({ context }) => {
    const pageA = await context.newPage()
    const pageB = await context.newPage()
    await pageA.goto('http://127.0.0.1:4173')
    await pageA.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('globaliti_store_v1'))
      raw.data.products.unshift({
        id: 'p-last-unit',
        barcode: '9998887776661',
        name: 'Last Unit Race Item',
        price: 1000,
        stock: 1,
        active: true,
      })
      raw.data.sales = []
      localStorage.setItem('globaliti_store_v1', JSON.stringify(raw))
    })
    await pageA.reload()
    await pageB.goto('http://127.0.0.1:4173')

    await pageA.locator('.product-tile', { hasText: 'Last Unit Race Item' }).click()
    await pageB.locator('.product-tile', { hasText: 'Last Unit Race Item' }).click()
    await pageA.getByRole('button', { name: /Bayar Rp/ }).click()
    await pageB.getByRole('button', { name: /Bayar Rp/ }).click()

    await Promise.all([
      pageA.getByRole('dialog', { name: 'Konfirmasi pembayaran' }).getByRole('button', { name: /Bayar Rp/ }).click(),
      pageB.getByRole('dialog', { name: 'Konfirmasi pembayaran' }).getByRole('button', { name: /Bayar Rp/ }).click(),
    ])
    await pageA.waitForTimeout(300)

    const result = await pageA.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('globaliti_store_v1')).data
      return {
        stock: d.products.find((p) => p.id === 'p-last-unit')?.stock,
        raceSales: d.sales.filter((s) => s.items.some((i) => i.productId === 'p-last-unit')),
      }
    })
    expect(result.stock).toBe(0)
    expect(result.raceSales).toHaveLength(1)
  })
})
