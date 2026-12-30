import { test, expect } from '@playwright/test'
import http from 'node:http'
import { spawn } from 'node:child_process'

// Permintaan mentah supaya header Host dan Origin bisa diatur, seperti penyerang di jaringan.
const raw = (port, { method = 'GET', path = '/', headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    req.end(body)
  })

test.describe('Server produksi lokal', () => {
  test('setiap jawaban membawa header keamanan', async () => {
    const res = await raw(4173, { path: '/' })
    expect(res.status).toBe(200)
    expect(res.headers['content-security-policy']).toContain("default-src 'self'")
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBe('DENY')
  })

  test('berkas di luar dist tidak bisa dibaca lewat path traversal', async () => {
    for (const path of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/assets/../../package.json']) {
      const res = await raw(4173, { path })
      expect(res.text, path).not.toContain('"name": "globaliti-center"')
    }
  })

  test('endpoint kunci menolak host asing dan permintaan lintas situs', async () => {
    const foreignHost = await raw(4173, { path: '/api/groq-key', headers: { Host: 'evil.example' } })
    expect(foreignHost.status).toBe(403)

    const crossSite = await raw(4173, {
      method: 'POST',
      path: '/api/groq-key',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'gsk_attacker_controlled_key' }),
    })
    expect(crossSite.status).toBe(403)
    const status = await raw(4173, { path: '/api/groq-key' })
    expect(JSON.parse(status.text).masked).not.toBe('gsk_..._key')
  })

  test('endpoint kunci dan test menolak payload JSON null, array, atau primitif dengan 400', async () => {
    for (const badBody of ['null', '[]', '"hello"', '123', '{broken']) {
      const keyRes = await raw(4173, {
        method: 'POST',
        path: '/api/groq-key',
        headers: { 'Content-Type': 'application/json' },
        body: badBody,
      })
      expect(keyRes.status, `/api/groq-key ${badBody}`).toBe(400)

      const testRes = await raw(4173, {
        method: 'POST',
        path: '/api/groq/test',
        headers: { 'Content-Type': 'application/json' },
        body: badBody,
      })
      expect(testRes.status, `/api/groq/test ${badBody}`).toBe(400)
    }
  })

  test('proxy chat menolak permintaan yang tidak wajar tanpa menjatuhkan server', async () => {
    const send = (body) => raw(4173, { method: 'POST', path: '/api/groq/chat', headers: { 'Content-Type': 'application/json' }, body })
    // Tanpa kunci tersimpan jawabannya 401; dengan kunci, bentuk yang tidak valid 400. Keduanya ditolak rapi.
    for (const body of ['{bukan json', JSON.stringify({ model: '../../etc', messages: [{ role: 'user', content: 'x' }] }), JSON.stringify({ model: 'allam-2-7b', messages: [] })]) {
      const res = await send(body)
      expect([400, 401]).toContain(res.status)
    }
    expect((await raw(4173, { path: '/' })).status).toBe(200)
  })

  test('dengan GLOBALITI_API_TOKEN, endpoint wajib membawa token yang benar', async () => {
    const port = 4199
    const server = spawn(process.execPath, ['scripts/serve.mjs'], {
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', GLOBALITI_API_TOKEN: 'token-uji-123', GLOBALITI_GROQ_KEY_FILE: 'test-results/none.txt' },
      stdio: 'ignore',
    })
    try {
      await expect.poll(async () => (await raw(port, { path: '/' }).catch(() => ({ status: 0 }))).status, { timeout: 10_000 }).toBe(200)
      expect((await raw(port, { path: '/api/groq-key' })).status).toBe(401)
      expect((await raw(port, { path: '/api/groq-key', headers: { 'x-globaliti-token': 'salah' } })).status).toBe(401)
      const ok = await raw(port, { path: '/api/groq-key', headers: { 'x-globaliti-token': 'token-uji-123' } })
      expect(ok.status).toBe(200)
      expect(JSON.parse(ok.text).configured).toBe(false)

      expect((await raw(port, { path: '/api/db/store' })).status).toBe(401)
      expect((await raw(port, { path: '/api/db/store', headers: { 'x-globaliti-token': 'salah' } })).status).toBe(401)
      const dbOk = await raw(port, { path: '/api/db/store', headers: { 'x-globaliti-token': 'token-uji-123' } })
      expect(dbOk.status).toBe(200)

      // F-09: POST kosong ditolak 400 tanpa menghapus kunci; DELETE menghapus secara eksplisit
      const setKey = await raw(port, {
        method: 'POST',
        path: '/api/groq-key',
        headers: { 'x-globaliti-token': 'token-uji-123', 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'gsk_isolated_test_key' }),
      })
      expect(setKey.status).toBe(200)

      const emptyPost = await raw(port, {
        method: 'POST',
        path: '/api/groq-key',
        headers: { 'x-globaliti-token': 'token-uji-123', 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: '' }),
      })
      expect(emptyPost.status).toBe(400)
      const stillSet = await raw(port, { path: '/api/groq-key', headers: { 'x-globaliti-token': 'token-uji-123' } })
      expect(JSON.parse(stillSet.text).configured).toBe(true)

      const plainPost = await raw(port, {
        method: 'POST',
        path: '/api/groq-key',
        headers: { 'x-globaliti-token': 'token-uji-123', 'Content-Type': 'text/plain' },
        body: JSON.stringify({ key: 'gsk_plain_text_key' }),
      })
      expect(plainPost.status).toBe(415)

      // F-A5: oversized chat message rejected cleanly before calling Groq
      const hugeChat = await raw(port, {
        method: 'POST',
        path: '/api/groq/chat',
        headers: { 'x-globaliti-token': 'token-uji-123', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b',
          messages: [{ role: 'user', content: 'a'.repeat(40_000) }],
        }),
      })
      expect(hugeChat.status).toBe(413)
      expect(hugeChat.text).not.toContain('org_')

      const delKey = await raw(port, {
        method: 'DELETE',
        path: '/api/groq-key',
        headers: { 'x-globaliti-token': 'token-uji-123' },
      })
      expect(delKey.status).toBe(200)
      expect(JSON.parse(delKey.text).configured).toBe(false)
    } finally {
      server.kill()
    }
  })

  test('F-A5: error upstream Groq disanitasi tanpa membocorkan organization id atau detail TPM', async () => {
    const { Readable } = await import('node:stream')
    process.env.GLOBALITI_GROQ_KEY_FILE = 'test-results/groq-redact-test.txt'
    const { writeKey, clearKey, handleGroqApi } = await import('../scripts/groq-key-store.mjs')
    const origFetch = globalThis.fetch
    writeKey('gsk_redact_test_key_12345')
    globalThis.fetch = async () => new Response(
      JSON.stringify({
        error: {
          message: 'Request too large on TPM: Limit 8000, Requested 25076, organization `org_secret_999` service tier `on_demand`',
        },
      }),
      { status: 413, headers: { 'Content-Type': 'application/json' } },
    )
    try {
      const req = Readable.from([Buffer.from(JSON.stringify({
        model: 'openai/gpt-oss-120b',
        messages: [{ role: 'user', content: 'halo' }],
      }))])
      req.method = 'POST'
      req.headers = { host: '127.0.0.1:4173', 'content-type': 'application/json' }
      req.socket = { localAddress: '127.0.0.1' }
      let status = 0
      let body = ''
      const res = {
        headersSent: false,
        on() {},
        writeHead(s) { status = s; this.headersSent = true },
        end(chunk) { if (chunk) body += chunk },
      }
      await handleGroqApi(req, res, '/api/groq/chat')
      expect(status).toBe(413)
      expect(body).not.toContain('org_secret_999')
      expect(body).not.toContain('TPM')
      expect(body).not.toContain('on_demand')
      expect(JSON.parse(body).error.message).toBe('Permintaan terlalu besar untuk diproses asisten AI')
    } finally {
      globalThis.fetch = origFetch
      clearKey()
    }
  })
})
