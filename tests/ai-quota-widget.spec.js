import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { mockGroqStatus } from './helpers/groqKey.js'

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4195'
const SHOT_DIR = process.env.QUOTA_SHOT_DIR || ''

test('AI quota widget captures headers on chat/429/refresh without auto-pinging on open', async ({ page }) => {
  const consoleErrors = []
  const pageErrors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' || (msg.type() === 'warning' && /popovertarget|unknown prop/i.test(msg.text()))) {
      consoleErrors.push(msg.text())
    }
  })
  page.on('pageerror', (err) => pageErrors.push(err.message))

  let chatCalls = 0
  let testCalls = 0
  let lastTestBody = null

  await mockGroqStatus(page, { enabled: true })

  await page.route('**/api/groq/chat', async (route) => {
    chatCalls += 1
    if (chatCalls === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream; charset=utf-8',
        headers: {
          'x-ratelimit-limit-requests': '100',
          'x-ratelimit-remaining-requests': '82',
          'x-ratelimit-reset-requests': '2h24m0s',
          'x-ratelimit-limit-tokens': '8000',
          'x-ratelimit-remaining-tokens': '3840',
          'x-ratelimit-reset-tokens': '25s',
          'x-globaliti-model': 'qwen/qwen3.8-27b',
        },
        body: 'data: {"choices":[{"delta":{"content":"Halo! Stok aman."}}]}\n\ndata: [DONE]\n\n',
      })
      return
    }
    await route.fulfill({
      status: 429,
      contentType: 'application/json; charset=utf-8',
      headers: {
        'x-ratelimit-limit-requests': '100',
        'x-ratelimit-remaining-requests': '0',
        'x-ratelimit-reset-requests': '1h10m0s',
        'x-ratelimit-limit-tokens': '8000',
        'x-ratelimit-remaining-tokens': '1200',
        'x-ratelimit-reset-tokens': '18s',
        'retry-after': '18',
        'x-globaliti-model': 'qwen/qwen3.8-27b',
      },
      body: JSON.stringify({ ok: false, error: { message: 'Batas permintaan tercapai' } }),
    })
  })

  await page.route('**/api/groq/test', async (route) => {
    testCalls += 1
    lastTestBody = JSON.parse(route.request().postData() || '{}')
    await route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        ok: true,
        model: 'qwen/qwen3.8-27b',
        rateLimits: {
          'qwen/qwen3.8-27b': {
            model: 'qwen/qwen3.8-27b',
            receivedAt: Date.now(),
            headers: {
              'x-ratelimit-limit-requests': '100',
              'x-ratelimit-remaining-requests': '45',
              'x-ratelimit-reset-requests': '50m0s',
              'x-ratelimit-limit-tokens': '8000',
              'x-ratelimit-remaining-tokens': '7986',
              'x-ratelimit-reset-tokens': '1s',
            },
          },
        },
      }),
    })
  })

  await page.setViewportSize({ width: 1366, height: 900 })
  await page.goto(BASE_URL)
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()

  const trigger = page.locator('.ai-page-full .ai-quota-trigger')
  await expect(trigger).toBeVisible()

  // Opening popover must NOT ping /api/groq/test or /api/groq/chat
  await trigger.click()
  const popover = page.locator('.ai-page-full .ai-quota-popover')
  await expect(popover).toBeVisible()
  await expect(popover).toContainText('Belum ada data kuota')
  expect(chatCalls).toBe(0)
  expect(testCalls).toBe(0)

  // Close popover by clicking Escape
  await page.keyboard.press('Escape')
  await expect(popover).toBeHidden()

  // Send 1 real message -> captures 200 SSE headers (82% RPD, 48% TPM)
  const composer = page.locator('.ai-page-full textarea')
  await composer.fill('Cek stok hari ini')
  await page.locator('.ai-page-full .ai-send-btn').click()
  await expect(page.locator('.ai-page-full')).toContainText('Halo! Stok aman.')

  await trigger.click()
  await expect(popover).toBeVisible()
  await expect(popover).toContainText('82%')
  await expect(popover).toContainText('82/100')
  await expect(popover).toContainText('48%')
  await expect(popover).toContainText('3.840/8.000')
  await expect(popover).toContainText('qwen/qwen3.8-27b')
  await expect(popover).toContainText('Jendela Konteks')
  expect(testCalls).toBe(0)

  if (SHOT_DIR) {
    fs.mkdirSync(SHOT_DIR, { recursive: true })
    await page.waitForTimeout(220)
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-quota-popover.png') })
  }

  // Assert zero horizontal overflow & popover inside viewport
  const desktopBounds = await popover.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      vw: window.innerWidth,
      vh: window.innerHeight,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  expect(desktopBounds.left).toBeGreaterThanOrEqual(0)
  expect(desktopBounds.right).toBeLessThanOrEqual(desktopBounds.vw)
  expect(desktopBounds.top).toBeGreaterThanOrEqual(0)
  expect(desktopBounds.bottom).toBeLessThanOrEqual(desktopBounds.vh)
  expect(desktopBounds.overflowX).toBeLessThanOrEqual(0)
  const desktopNoOverlap = await page.evaluate(() => {
    const pop = document.querySelector('.ai-page-full .ai-quota-popover')?.getBoundingClientRect()
    const bar = document.querySelector('.ai-page-full .ai-input-bar')?.getBoundingClientRect()
    if (!pop || !bar) return false
    return pop.bottom <= bar.top - 4
  })
  expect(desktopNoOverlap).toBe(true)

  // Manual refresh triggers singleModel request and updates ring to 45% (warn)
  await popover.getByRole('button', { name: 'Segarkan' }).click()
  await expect(popover).toContainText('45%')
  await expect(popover).toContainText('45/100')
  expect(testCalls).toBe(1)
  expect(lastTestBody).toEqual({ model: 'qwen/qwen3.8-27b', singleModel: true })

  // Verify semantic warn ring class applied
  await expect(page.locator('.ai-page-full .ai-quota-trigger progress')).toHaveClass(/is-warn/)

  // Close popover & trigger 429 on 2nd send (falls through fallback chain; updates to 0% is-low)
  await page.keyboard.press('Escape')
  await composer.fill('Pertanyaan saat limit')
  await page.locator('.ai-page-full .ai-send-btn').click()
  await expect(page.locator('.ai-page-full .ai-engine-banner')).toBeVisible()
  await trigger.click()
  await expect(popover).toContainText('0%')
  await expect(popover).toContainText('0/100')
  await expect(page.locator('.ai-page-full .ai-quota-trigger progress')).toHaveClass(/is-low/)

  // Desktop floating drawer visual & overflow check
  await page.keyboard.press('Escape')
  await page.locator('.sidebar').getByRole('button', { name: 'Kasir POS', exact: true }).click()
  await page.locator('.assistant-launcher').click()
  const floatTrigger = page.locator('.ai-floating .ai-quota-trigger')
  await expect(floatTrigger).toBeVisible()
  await floatTrigger.click()
  const floatPopover = page.locator('.ai-floating .ai-quota-popover')
  await expect(floatPopover).toBeVisible()
  await expect(floatPopover).toContainText('0/100')
  await page.waitForTimeout(240)
  if (SHOT_DIR) {
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-floating-quota.png') })
  }
  const floatBounds = await floatPopover.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      vw: window.innerWidth,
      vh: window.innerHeight,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  expect(floatBounds.left).toBeGreaterThanOrEqual(0)
  expect(floatBounds.right).toBeLessThanOrEqual(floatBounds.vw)
  expect(floatBounds.top).toBeGreaterThanOrEqual(0)
  expect(floatBounds.bottom).toBeLessThanOrEqual(floatBounds.vh)
  expect(floatBounds.overflowX).toBeLessThanOrEqual(0)

  // First Escape inside floating drawer closes only the popover, keeping drawer open
  await page.keyboard.press('Escape')
  await expect(floatPopover).toBeHidden()
  await expect(page.locator('#assistant-panel')).toBeVisible()

  // Second Escape closes the floating drawer
  await page.keyboard.press('Escape')
  await expect(page.locator('#assistant-panel')).toBeHidden()

  // Mobile (390x844) full-page AI tab visual & overflow check
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.sidebar').getByRole('button', { name: 'Asisten AI', exact: true }).click()
  await expect(trigger).toBeVisible()
  await trigger.click()
  await expect(popover).toBeVisible()
  await page.waitForTimeout(240)
  if (SHOT_DIR) {
    await page.screenshot({ path: path.join(SHOT_DIR, 'mobile-page-quota.png') })
  }
  const mobileBounds = await popover.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return {
      left: r.left,
      right: r.right,
      top: r.top,
      bottom: r.bottom,
      vw: window.innerWidth,
      vh: window.innerHeight,
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  expect(mobileBounds.left).toBeGreaterThanOrEqual(0)
  expect(mobileBounds.right).toBeLessThanOrEqual(mobileBounds.vw)
  expect(mobileBounds.top).toBeGreaterThanOrEqual(0)
  expect(mobileBounds.bottom).toBeLessThanOrEqual(mobileBounds.vh)
  expect(mobileBounds.overflowX).toBeLessThanOrEqual(0)

  // Check popover does not overlap input bar border
  const noOverlap = await page.evaluate(() => {
    const pop = document.querySelector('.ai-page-full .ai-quota-popover')?.getBoundingClientRect()
    const bar = document.querySelector('.ai-page-full .ai-input-bar')?.getBoundingClientRect()
    if (!pop || !bar) return false
    return pop.bottom <= bar.top - 4
  })
  expect(noOverlap).toBe(true)

  expect(pageErrors).toEqual([])
  expect(consoleErrors.filter((m) => !/429 \(Too Many Requests\)/.test(m))).toEqual([])
})
