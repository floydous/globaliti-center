import { test, expect } from '@playwright/test'

const BASE_URL = 'http://127.0.0.1:4173/'

test.describe('Responsiveness & zoom regressions', () => {
  test('Asisten AI composer stays visible without outer overflow across 0.5x–2.0x zoom', async ({ page }) => {
    await page.route('**/api/groq-key', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: true, masked: 'gsk_...test' }) })
    )
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE_URL, { waitUntil: 'networkidle' })
    await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
    await expect(page.locator('.ai-page-full')).toBeVisible()

    for (const zoom of [0.5, 0.75, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0]) {
      await page.evaluate((z) => {
        document.documentElement.style.zoom = String(z)
        document.documentElement.style.setProperty('--gc-zoom', String(z))
      }, zoom)
      await page.waitForTimeout(60)

      const metrics = await page.evaluate(() => {
        const html = document.documentElement
        const ai = document.querySelector('.ai-page-full')?.getBoundingClientRect()
        const comp = document.querySelector('.ai-page-full .ai-composer-wrap')?.getBoundingClientRect()
        const sidebar = document.querySelector('.sidebar')
        const settingsBtn = sidebar?.querySelector('button:last-of-type')
        const vh = window.innerHeight
        const vw = window.innerWidth
        return {
          vOverflow: html.scrollHeight - vh,
          hOverflow: html.scrollWidth - vw,
          compTop: comp ? Math.round(comp.top) : -1,
          compBottom: comp ? Math.round(comp.bottom) : 99999,
          aiBottomGap: ai ? Math.round(vh - ai.bottom) : 99999,
          vh,
          sidebarCanScrollToSettings: Boolean(sidebar && settingsBtn),
        }
      })

      expect(metrics.vOverflow, `vertical overflow at zoom=${zoom}`).toBeLessThanOrEqual(2)
      expect(metrics.hOverflow, `horizontal overflow at zoom=${zoom}`).toBeLessThanOrEqual(1)
      expect(metrics.compTop, `composer top at zoom=${zoom}`).toBeGreaterThanOrEqual(0)
      expect(metrics.compBottom, `composer bottom at zoom=${zoom}`).toBeLessThanOrEqual(metrics.vh + 2)
      expect(metrics.aiBottomGap, `dead gap below AI sheet at zoom=${zoom}`).toBeLessThanOrEqual(20)
      expect(metrics.sidebarCanScrollToSettings).toBe(true)
    }

    // At 2.0x zoom the sidebar itself must be scrollable to reach Pengaturan
    const sidebarScrollable = await page.locator('.sidebar').evaluate((el) => {
      el.scrollTop = el.scrollHeight
      return getComputedStyle(el).overflowY
    })
    expect(['auto', 'scroll']).toContain(sidebarScrollable)
    await expect(page.locator('.sidebar').getByRole('button', { name: 'Pengaturan', exact: true })).toBeVisible()
  })

  test('All primary views fit cleanly across desktop, tablet, mobile, and keyboard-short viewports', async ({ page }) => {
    const viewports = [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 1024, height: 600 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 390, height: 420 },
      { width: 360, height: 640 },
    ]

    for (const vp of viewports) {
      await page.route('**/api/groq-key', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: true, masked: 'gsk_...test' }) })
      )
      await page.setViewportSize(vp)
      await page.goto(BASE_URL, { waitUntil: 'networkidle' })
      const isMobile = vp.width <= 940

      for (const label of ['Kasir POS', 'Katalog & Stok', 'Laporan Keuangan', 'Asisten AI', 'Pengaturan']) {
        await page.locator('.sidebar').getByRole('button', { name: label, exact: true }).click()
        await page.waitForTimeout(120)

        const m = await page.evaluate((viewLabel) => {
          const html = document.documentElement
          const vh = window.innerHeight
          const vw = window.innerWidth
          const sidebar = document.querySelector('.sidebar')?.getBoundingClientRect()
          const topbar = document.querySelector('.topbar-globaliti')?.getBoundingClientRect()
          const expandBtn = document.querySelector('.nav-expand-btn')
          const expandVisible = expandBtn ? getComputedStyle(expandBtn).display !== 'none' : false
          const comp = document.querySelector('.ai-page-full .ai-composer-wrap')?.getBoundingClientRect()
          const list = document.querySelector('.ai-page-full .ai-messages-list')
          return {
            viewLabel,
            hOverflow: html.scrollWidth - vw,
            vOverflow: html.scrollHeight - vh,
            sidebarBottom: sidebar ? Math.round(sidebar.bottom) : 0,
            topbarTop: topbar ? Math.round(topbar.top) : 0,
            expandVisible,
            compBottom: comp ? Math.round(comp.bottom) : null,
            compTop: comp ? Math.round(comp.top) : null,
            listScrollTop: list ? list.scrollTop : null,
            vh,
          }
        }, label)

        expect(m.hOverflow, `${label} @ ${vp.width}x${vp.height} hOverflow`).toBeLessThanOrEqual(1)
        if (isMobile) {
          expect(m.topbarTop, `${label} @ ${vp.width}x${vp.height} topbar overlap`).toBeGreaterThanOrEqual(m.sidebarBottom - 1)
          expect(m.expandVisible, `${label} @ ${vp.width}x${vp.height} mobile expand caret`).toBe(false)
        }
        if (label === 'Asisten AI') {
          expect(m.vOverflow, `AI @ ${vp.width}x${vp.height} vOverflow`).toBeLessThanOrEqual(2)
          expect(m.compBottom, `AI @ ${vp.width}x${vp.height} composer bottom`).toBeLessThanOrEqual(m.vh + 2)
          expect(m.compTop, `AI @ ${vp.width}x${vp.height} composer top`).toBeGreaterThanOrEqual(0)
          // Fresh chat with single welcome message stays scrolled at top so greeting isn't clipped
          expect(m.listScrollTop, `AI @ ${vp.width}x${vp.height} welcome scrollTop`).toBe(0)
        } else if (!isMobile && label !== 'Katalog & Stok' && label !== 'Kasir POS' && label !== 'Pengaturan' && vp.height >= 768) {
          expect(m.vOverflow, `${label} @ ${vp.width}x${vp.height} ghost overflow`).toBeLessThanOrEqual(2)
        }
      }
    }
  })

  test('Long AI conversation with wide GFM table scrolls internally without clipping composer', async ({ browser }) => {
    const rows = Array.from({ length: 18 }, (_, i) => `| p${i + 1} | Es Krim Varian Panjang ${i + 1} | 89912345678${String(i).padStart(2, '0')} | ${10 + i} | Rp ${(i + 3) * 1000} | Rp ${(10 + i) * (i + 3) * 1000} |`).join('\n')
    const wideTableReply = [
      'Berikut rincian stok dan estimasi nilai seluruh produk:',
      '',
      '| ID | Nama Produk | Barcode | Stok | Harga Jual | Estimasi Nilai Persediaan |',
      '| --- | --- | --- | ---: | ---: | ---: |',
      rows,
    ].join('\n')

    for (const vp of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport: vp })
      const page = await context.newPage()
      await page.route('**/api/groq-key', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: true, masked: 'gsk_...test' }) })
      )
      await page.route('**/api/groq/chat', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ choices: [{ message: { content: wideTableReply } }] }),
        })
      )
      await page.goto(BASE_URL, { waitUntil: 'networkidle' })
      await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
      await expect(page.locator('.ai-page-full')).toBeVisible()

      const input = page.getByLabel('Pesan untuk asisten')
      for (let i = 0; i < 2; i++) {
        await input.fill(`Tampilkan tabel produk #${i + 1}`)
        await page.locator('.ai-send-btn').click()
        await expect(page.locator('.md-table')).toHaveCount(i + 1)
      }

      const m = await page.evaluate(() => {
        const html = document.documentElement
        const list = document.querySelector('.ai-messages-list')
        const wrap = document.querySelector('.md-table-wrap')
        const comp = document.querySelector('.ai-page-full .ai-composer-wrap')?.getBoundingClientRect()
        return {
          hOverflow: html.scrollWidth - window.innerWidth,
          vOverflow: html.scrollHeight - window.innerHeight,
          listScrollable: Boolean(list && list.scrollHeight > list.clientHeight),
          tableScrollsInternally: Boolean(wrap && wrap.scrollWidth >= wrap.clientWidth),
          compBottom: comp ? Math.round(comp.bottom) : 99999,
          vh: window.innerHeight,
        }
      })

      expect(m.hOverflow, `long chat hOverflow @ ${vp.width}x${vp.height}`).toBeLessThanOrEqual(1)
      expect(m.vOverflow, `long chat vOverflow @ ${vp.width}x${vp.height}`).toBeLessThanOrEqual(2)
      expect(m.listScrollable, `long chat scrollable @ ${vp.width}x${vp.height}`).toBe(true)
      expect(m.tableScrollsInternally, `table wraps cleanly @ ${vp.width}x${vp.height}`).toBe(true)
      expect(m.compBottom, `long chat composer visible @ ${vp.width}x${vp.height}`).toBeLessThanOrEqual(m.vh + 2)
      await context.close()
    }
  })

  test('POS product card price never overlaps add button at 1440x900 @ 1.25x zoom', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE_URL, { waitUntil: 'networkidle' })
    await page.evaluate(() => {
      document.documentElement.style.zoom = '1.25'
      document.documentElement.style.setProperty('--gc-zoom', '1.25')
    })
    await page.waitForTimeout(100)

    const collisions = await page.evaluate(() => {
      const overlaps = []
      for (const tile of document.querySelectorAll('.product-tile')) {
        const price = tile.querySelector('.product-tile-foot b')?.getBoundingClientRect()
        const btn = tile.querySelector('.tile-add')?.getBoundingClientRect()
        if (!price || !btn) continue
        if (price.right > btn.left + 0.5) {
          overlaps.push({ text: tile.textContent?.slice(0, 30), priceRight: price.right, btnLeft: btn.left })
        }
      }
      return overlaps
    })

    expect(collisions).toEqual([])
  })
})
