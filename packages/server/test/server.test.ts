import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'

import { createLocalServer } from '../src/server.js'
import { serveStaticSPA } from '../src/static.js'

const fixtureDir = mkdtempSync(join(tmpdir(), 'tejika-server-'))
writeFileSync(join(fixtureDir, 'index.html'), '<head></head><body>app</body>')

let close: (() => Promise<void>) | undefined

afterEach(async () => {
  await close?.()
  close = undefined
})

describe('createLocalServer (loopback)', () => {
  test('api gate covers nested API paths', async () => {
    const server = await createLocalServer({ app: 'tejika-test' })
    close = server.close
    server.app.get('/api/a', (ctx) => ctx.text('shallow'))
    server.app.get('/api/a/b', (ctx) => ctx.text('nested'))
    const headers = { host: new URL(server.url).host }
    for (const path of ['/api/a', '/api/a/b']) {
      expect((await server.app.request(path, { headers })).status).toBe(403)
    }
    const allowed = await server.app.request('/api/a/b', {
      headers: { ...headers, authorization: `Bearer ${server.token}` },
    })
    expect(allowed.status).toBe(200)
    expect(await allowed.text()).toBe('nested')
  })

  test('trailing slash on api route', async () => {
    const server = await createLocalServer({ app: 'tejika-test' })
    close = server.close
    server.app.get('/api/a', (ctx) => ctx.text('ok'))
    const headers = {
      host: new URL(server.url).host,
      authorization: `Bearer ${server.token}`,
    }
    expect((await server.app.request('/api/a', { headers })).status).toBe(200)
    expect((await server.app.request('/api/a/', { headers })).status).toBe(404)
  })

  test('issues a token and gates /api by Host + token', async () => {
    const server = await createLocalServer({ app: 'tejika-test' })
    close = server.close
    expect(server.token).toMatch(/^[0-9a-f]{64}$/)
    const port = new URL(server.url).port

    const allowed = await server.app.request('/api', {
      headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${server.token}` },
    })
    expect(allowed.status).not.toBe(401)
    expect(allowed.status).not.toBe(403)

    const foreign = await server.app.request('/api', {
      headers: { host: 'evil.example.com', authorization: `Bearer ${server.token}` },
    })
    expect(foreign.status).toBe(403)

    const wrongToken = await server.app.request('/api', {
      headers: { host: `127.0.0.1:${port}`, authorization: 'Bearer wrong' },
    })
    expect(wrongToken.status).toBe(403)
  })

  test('rejects the token-bearing SPA index for a foreign Host (H1)', async () => {
    const server = await createLocalServer({ app: 'tejika-test' })
    close = server.close
    serveStaticSPA(server.app, { dir: fixtureDir, token: server.token as string })
    const port = new URL(server.url).port

    const local = await server.app.request('/', { headers: { host: `127.0.0.1:${port}` } })
    expect(local.status).toBe(200)
    expect(await local.text()).toContain('window.__APP_TOKEN__')

    const foreign = await server.app.request('/', { headers: { host: 'evil.example.com' } })
    expect(foreign.status).toBe(403)
    expect(await foreign.text()).not.toContain('window.__APP_TOKEN__')

    const foreignDeep = await server.app.request('/dashboard/settings', {
      headers: { host: 'evil.example.com' },
    })
    expect(foreignDeep.status).toBe(403)
    expect(await foreignDeep.text()).not.toContain('window.__APP_TOKEN__')
  })

  test('serves over the real bound socket with a good Host + token', async () => {
    const server = await createLocalServer({ app: 'tejika-test' })
    close = server.close
    server.app.get('/api/ping', (ctx) => ctx.text('pong'))
    const res = await fetch(`${server.url}/api/ping`, {
      headers: { authorization: `Bearer ${server.token}` },
    })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('pong')
  })
})

describe('createLocalServer (network)', () => {
  test('answers OPTIONS preflight without requiring auth', async () => {
    const server = await createLocalServer({
      app: 'tejika-test',
      bind: 'network',
      allowedOrigin: 'https://example.com',
      auth: { mode: 'custom', verify: (req) => req.headers.get('x-key') === 'let-me-in' },
    })
    close = server.close

    const preflight = await server.app.request('/api', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://example.com',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'x-key',
      },
    })
    expect(preflight.status).toBeLessThan(300)
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://example.com')
    expect(preflight.headers.get('access-control-allow-methods')).toContain('POST')
    expect(preflight.headers.get('access-control-allow-headers')).toContain('x-key')
  })

  test('binds without a token and gates /api via the custom auth hook', async () => {
    const server = await createLocalServer({
      app: 'tejika-test',
      bind: 'network',
      allowedOrigin: 'https://example.com',
      auth: { mode: 'custom', verify: (req) => req.headers.get('x-key') === 'let-me-in' },
    })
    close = server.close
    expect(server.token).toBeUndefined()
    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)

    const allowed = await server.app.request('/api', {
      headers: { 'x-key': 'let-me-in', origin: 'https://example.com' },
    })
    expect(allowed.status).not.toBe(403)
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://example.com')

    const denied = await server.app.request('/api', { headers: { 'x-key': 'nope' } })
    expect(denied.status).toBe(403)
  })

  test('throws when network mode has no auth', async () => {
    await expect(createLocalServer({ app: 'tejika-test', bind: 'network' })).rejects.toThrow(
      /requires auth/,
    )
  })

  test('throws when network mode is given the removed token auth', async () => {
    await expect(
      // @ts-expect-error token mode is no longer a valid network AuthConfig
      createLocalServer({ app: 'tejika-test', bind: 'network', auth: { mode: 'token' } }),
    ).rejects.toThrow(/requires auth/)
  })
})

describe('createLocalServer (lifecycle)', () => {
  test('rejects on EADDRINUSE instead of crashing later', async () => {
    const first = await createLocalServer({ app: 'tejika-test' })
    const port = Number(new URL(first.url).port)
    try {
      await expect(createLocalServer({ app: 'tejika-test', port })).rejects.toMatchObject({
        code: 'EADDRINUSE',
      })
    } finally {
      await first.close()
    }
  })
})
