import { test, expect } from '@playwright/test'
import { mockGroqStatus } from './helpers/groqKey.js'

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173'

test('MarkdownContent renders <br> variants as line breaks outside code and escapes HTML', async ({ page }) => {
  await mockGroqStatus(page, { enabled: true })
  await page.route('**/api/groq/chat', async (route) => {
    const md = [
      '| Keterangan | Nilai |',
      '| --- | --- |',
      '| Produk Terlaris | • Strawberry Cup × 3 <br>• Cokelat Stick × 2 <br/>• Matcha Cup × 1 <BR />• Aice Durian Cup × 1 |',
      '| Kode | `<br>` dan <script>alert(1)</script> |',
    ].join('\n')
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: md } }] })}\n\ndata: [DONE]\n\n`,
    })
  })

  await page.goto(BASE_URL)
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  await page.locator('.ai-page-full textarea').fill('Ringkasan semua hari')
  await page.locator('.ai-page-full .ai-send-btn').click()
  await expect(page.locator('.ai-page-full .md-table')).toBeVisible()

  const produkCell = page.locator('.ai-page-full .md-table td').filter({ hasText: 'Strawberry Cup' })
  await expect(produkCell.locator('br')).toHaveCount(3)
  await expect(produkCell).not.toContainText('<br')

  const kodeCell = page.locator('.ai-page-full .md-table td').filter({ hasText: '<script>' })
  await expect(kodeCell.locator('code')).toHaveText('<br>')
  await expect(kodeCell.locator('br')).toHaveCount(0)
  await expect(kodeCell.locator('script')).toHaveCount(0)
})
