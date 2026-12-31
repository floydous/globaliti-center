import { test, expect } from '@playwright/test'
import {
  isAllowedUpdateUrl,
  extractCommitSha,
  parseSha256Digest,
  sanitizeInstallerName,
  selectLatestRelease,
  evaluateUpdateAvailability,
} from '../electron/updater.mjs'

const SHA_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const SHA_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const DIGEST_1 = 'sha256:1111111111111111111111111111111111111111111111111111111111111111'
const DIGEST_2 = 'sha256:2222222222222222222222222222222222222222222222222222222222222222'

test('isAllowedUpdateUrl allows only official GitHub HTTPS hosts without credentials', () => {
  expect(isAllowedUpdateUrl('https://api.github.com/repos/floydous/globaliti-center/releases')).toBe(true)
  expect(isAllowedUpdateUrl('https://github.com/floydous/globaliti-center/releases/download/latest-build/app.exe')).toBe(true)
  expect(isAllowedUpdateUrl('https://objects.githubusercontent.com/abc')).toBe(true)
  expect(isAllowedUpdateUrl('https://release-assets.githubusercontent.com/abc')).toBe(true)

  expect(isAllowedUpdateUrl('http://github.com/floydous/globaliti-center/releases')).toBe(false)
  expect(isAllowedUpdateUrl('https://evil.example/app.exe')).toBe(false)
  expect(isAllowedUpdateUrl('https://user:pass@github.com/app.exe')).toBe(false)
  expect(isAllowedUpdateUrl('not-a-url')).toBe(false)
})

test('extractCommitSha parses commit marker or 40-char target_commitish', () => {
  expect(extractCommitSha(`Release notes\n\n<!-- commit:${SHA_A.toUpperCase()} -->`, 'master')).toBe(SHA_A)
  expect(extractCommitSha('No marker', SHA_B)).toBe(SHA_B)
  expect(extractCommitSha('No marker', 'master')).toBe('')
})

test('parseSha256Digest validates sha256 prefix and 64 hex chars', () => {
  expect(parseSha256Digest(DIGEST_1)).toBe(DIGEST_1.slice(7))
  expect(parseSha256Digest('md5:abc')).toBeNull()
  expect(parseSha256Digest('sha256:short')).toBeNull()
  expect(parseSha256Digest(null)).toBeNull()
})

test('sanitizeInstallerName strips path traversal and requires .exe extension', () => {
  expect(sanitizeInstallerName('../../evil.exe')).toBe('evil.exe')
  expect(sanitizeInstallerName('Globaliti Creative Center Setup 1.0.0.exe')).toBe('Globaliti Creative Center Setup 1.0.0.exe')
  expect(sanitizeInstallerName('not-an-installer.zip')).toBe('globaliti-center-setup.exe')
})

test('selectLatestRelease ignores drafts, non-exe, and untrusted hosts and picks newest', () => {
  const picked = selectLatestRelease([
    {
      tag_name: 'v1.0.0',
      draft: false,
      prerelease: false,
      published_at: '2026-12-20T00:00:00Z',
      body: `<!-- commit:${SHA_A} -->`,
      assets: [
        {
          name: 'Setup-1.0.0.exe',
          updated_at: '2026-12-20T00:00:00Z',
          size: 130000000,
          digest: DIGEST_1,
          browser_download_url: 'https://github.com/floydous/globaliti-center/releases/download/v1.0.0/Setup-1.0.0.exe',
        },
      ],
    },
    {
      tag_name: 'v9.9.9',
      draft: true,
      published_at: '2026-12-31T00:00:00Z',
      assets: [
        {
          name: 'Draft.exe',
          browser_download_url: 'https://github.com/floydous/globaliti-center/releases/download/v9.9.9/Draft.exe',
        },
      ],
    },
    {
      tag_name: 'evil',
      draft: false,
      published_at: '2026-12-31T00:00:00Z',
      assets: [
        {
          name: 'Evil.exe',
          browser_download_url: 'https://evil.example/Evil.exe',
        },
      ],
    },
    {
      tag_name: 'latest-build',
      draft: false,
      prerelease: true,
      published_at: '2026-12-25T00:00:00Z',
      body: `<!-- commit:${SHA_B} -->`,
      assets: [
        {
          name: 'Globaliti Creative Center Setup 1.0.0.exe',
          updated_at: '2026-12-30T00:00:00Z',
          size: 131000000,
          digest: DIGEST_2,
          browser_download_url: 'https://github.com/floydous/globaliti-center/releases/download/latest-build/setup.exe',
        },
      ],
    },
  ])

  expect(picked).not.toBeNull()
  expect(picked?.tagName).toBe('latest-build')
  expect(picked?.commitSha).toBe(SHA_B)
  expect(picked?.label).toBe('bbbbbbb')
  expect(picked?.digest).toBe(DIGEST_2.slice(7))
})

test('evaluateUpdateAvailability handles dev, commitSha, and fallback digest comparisons', () => {
  const rel = {
    tagName: 'latest-build',
    commitSha: SHA_B,
    digest: DIGEST_2.slice(7),
    updatedAt: '2026-12-30T00:00:00Z',
    timestamp: Date.parse('2026-12-30T00:00:00Z'),
  }

  expect(evaluateUpdateAvailability({ isPackaged: false, localBuildInfo: null, installedRecord: null, release: rel }).available).toBe(false)
  expect(evaluateUpdateAvailability({ isPackaged: true, localBuildInfo: { commitSha: SHA_B }, installedRecord: null, release: rel }).available).toBe(false)
  expect(evaluateUpdateAvailability({ isPackaged: true, localBuildInfo: { commitSha: SHA_A }, installedRecord: null, release: rel }).available).toBe(true)
  expect(evaluateUpdateAvailability({ isPackaged: true, localBuildInfo: null, installedRecord: { digest: DIGEST_2.slice(7) }, release: rel }).available).toBe(false)
  expect(evaluateUpdateAvailability({ isPackaged: true, localBuildInfo: null, installedRecord: { digest: DIGEST_1.slice(7) }, release: rel }).available).toBe(true)
  expect(evaluateUpdateAvailability({ isPackaged: true, localBuildInfo: null, installedRecord: null, release: rel }).available).toBe(true)
})
