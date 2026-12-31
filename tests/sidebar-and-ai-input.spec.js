import { test, expect } from '@playwright/test'
import { useLocalAssistant } from './helpers/groqKey.js'

test.describe('Sidebar UI/UX (taste-skill) & AI Agent Input Isolation', () => {
  test('typing numbers in AI Agent input box never leaks into POS barcode input box', async ({ page }) => {
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))

    await useLocalAssistant(page)
    await page.goto('http://127.0.0.1:4173')

    const barcodeInput = page.getByRole('textbox', { name: 'Input barcode produk' })
    await expect(barcodeInput).toHaveValue('')

    // Open the floating assistant
    await page.getByRole('button', { name: 'Buka asisten Globaliti', exact: true }).click()
    const aiInput = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
    await expect(aiInput).toBeVisible()

    // Focus inside the AI input box and type digits and text containing numbers
    await aiInput.click()
    await expect(aiInput).toBeFocused()

    await page.keyboard.type('Restock matcha 5 box dan 10 cone')

    // AI input must retain the full string including numbers
    await expect(aiInput).toHaveValue('Restock matcha 5 box dan 10 cone')

    // Barcode input MUST REMAIN EMPTY!
    await expect(barcodeInput).toHaveValue('')

    expect(errors).toEqual([])
  })

  test('sidebar renders compact brand row, pinned settings, and accessible active state', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173')

    // Compact single-line brand row with school identity accessible via title
    const brandCard = page.locator('.brand-card')
    await expect(brandCard).toBeVisible()
    await expect(brandCard).toContainText('Globaliti POS')
    await expect(brandCard).toHaveAttribute('title', /SMKS TI Bali Global/)

    // Brand icon renders
    const brandImg = page.locator('.brand-tile img')
    await expect(brandImg).toBeVisible()

    // Active nav item sets aria-current="page"
    const activeNav = page.locator('.nav-item.active')
    await expect(activeNav).toContainText('Kasir POS')
    await expect(activeNav).toHaveAttribute('aria-current', 'page')

    // Settings lives in the bottom-pinned sidebar footer
    await expect(page.locator('.sidebar-footer').getByRole('button', { name: 'Pengaturan', exact: true })).toBeVisible()

    // Operator sudah dihapus, jadi sidebar tidak punya kartu operator.
    await expect(page.locator('.operator-mini-card')).toHaveCount(0)
  })

  test('Shift+Enter inserts a newline in AI chat composer and Enter submits preserving newlines', async ({ page }) => {
    await useLocalAssistant(page)
    await page.goto('http://127.0.0.1:4173')

    await page.getByRole('button', { name: 'Asisten AI', exact: true }).click()
    const aiInput = page.getByRole('textbox', { name: 'Pesan untuk asisten' })
    await expect(aiInput).toBeVisible()

    await aiInput.click()
    await page.keyboard.type('Baris pertama')
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type('Baris kedua')

    // Shift+Enter must NOT submit; textarea retains the newline
    await expect(aiInput).toHaveValue('Baris pertama\nBaris kedua')
    await expect(page.locator('.ai-message-bubble.user-side')).toHaveCount(0)

    // Plain Enter submits and preserves line breaks inside the user bubble
    await page.keyboard.press('Enter')
    await expect(aiInput).toHaveValue('')
    const userBubbleText = page.locator('.ai-message-bubble.user-side .ai-bubble-text').last()
    await expect(userBubbleText).toHaveText('Baris pertama\nBaris kedua')
    await expect(userBubbleText).toHaveCSS('white-space', 'pre-wrap')
  })
})
