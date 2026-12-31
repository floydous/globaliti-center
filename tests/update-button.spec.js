import { test, expect } from '@playwright/test'

test('UpdateButton is hidden without electron updater or when up-to-date', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/')
  await expect(page.locator('.update-btn')).toHaveCount(0)

  await page.addInitScript(() => {
    window.electronAPI = {
      isElectron: true,
      updater: {
        getState: async () => ({
          status: 'up-to-date',
          progress: 0,
          downloadedBytes: 0,
          totalBytes: 0,
          label: '',
          tagName: '',
          assetName: '',
          size: 0,
          commitSha: '',
          htmlUrl: '',
          error: '',
          currentVersion: '1.0.0',
        }),
        check: async () => ({ ok: true }),
        downloadAndInstall: async () => ({ ok: true }),
        onStateChange: () => () => {},
      },
    }
  })
  await page.goto('http://127.0.0.1:4173/')
  await expect(page.locator('.update-btn')).toHaveCount(0)
})

test('UpdateButton renders available, downloading, verifying, installing, and error states cleanly', async ({ page }) => {
  await page.addInitScript(() => {
    let listener = null
    window.__updateCalls = 0
    window.__emitUpdate = (next) => {
      if (listener) listener(next)
    }
    window.electronAPI = {
      isElectron: true,
      updater: {
        getState: async () => ({
          status: 'available',
          progress: 0,
          downloadedBytes: 0,
          totalBytes: 130 * 1024 * 1024,
          label: 'abc1234',
          tagName: 'latest-build',
          assetName: 'Globaliti Creative Center Setup 1.0.0.exe',
          size: 130 * 1024 * 1024,
          commitSha: 'abc1234',
          htmlUrl: '',
          error: '',
          currentVersion: '1.0.0',
        }),
        check: async () => ({ ok: true }),
        downloadAndInstall: async () => {
          window.__updateCalls += 1
          return { ok: true }
        },
        onStateChange: (cb) => {
          listener = cb
          return () => {
            listener = null
          }
        },
      },
    }
  })

  await page.goto('http://127.0.0.1:4173/')
  const availableBtn = page.getByRole('button', { name: /Update tersedia abc1234/i })
  await expect(availableBtn).toBeVisible()
  await availableBtn.click()
  await expect.poll(() => page.evaluate(() => window.__updateCalls)).toBe(1)

  await page.evaluate(() => window.__emitUpdate({
    status: 'downloading',
    progress: 42,
    downloadedBytes: 54.6 * 1024 * 1024,
    totalBytes: 130 * 1024 * 1024,
    label: 'abc1234',
    tagName: 'latest-build',
    assetName: 'setup.exe',
    size: 130 * 1024 * 1024,
    commitSha: 'abc1234',
    htmlUrl: '',
    error: '',
    currentVersion: '1.0.0',
  }))
  await expect(page.getByRole('button', { name: /Mengunduh pembaruan 42%/i })).toBeDisabled()

  await page.evaluate(() => window.__emitUpdate({
    status: 'verifying',
    progress: 100,
    downloadedBytes: 130 * 1024 * 1024,
    totalBytes: 130 * 1024 * 1024,
    label: 'abc1234',
    tagName: 'latest-build',
    assetName: 'setup.exe',
    size: 130 * 1024 * 1024,
    commitSha: 'abc1234',
    htmlUrl: '',
    error: '',
    currentVersion: '1.0.0',
  }))
  await expect(page.getByRole('button', { name: 'Memverifikasi...' })).toBeDisabled()

  await page.evaluate(() => window.__emitUpdate({
    status: 'installing',
    progress: 100,
    downloadedBytes: 130 * 1024 * 1024,
    totalBytes: 130 * 1024 * 1024,
    label: 'abc1234',
    tagName: 'latest-build',
    assetName: 'setup.exe',
    size: 130 * 1024 * 1024,
    commitSha: 'abc1234',
    htmlUrl: '',
    error: '',
    currentVersion: '1.0.0',
  }))
  await expect(page.getByRole('button', { name: 'Memasang...' })).toBeDisabled()

  await page.evaluate(() => window.__emitUpdate({
    status: 'error',
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    label: 'abc1234',
    tagName: 'latest-build',
    assetName: 'setup.exe',
    size: 130 * 1024 * 1024,
    commitSha: 'abc1234',
    htmlUrl: '',
    error: 'Checksum tidak cocok',
    currentVersion: '1.0.0',
  }))
  const retryBtn = page.getByRole('button', { name: 'Pembaruan gagal, coba lagi' })
  await expect(retryBtn).toBeVisible()
  await retryBtn.click()
  await expect.poll(() => page.evaluate(() => window.__updateCalls)).toBe(2)

  // Responsive overflow check at mobile width
  await page.setViewportSize({ width: 390, height: 844 })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBe(0)
})
