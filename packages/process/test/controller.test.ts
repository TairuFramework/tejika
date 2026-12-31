import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import type { Client } from '@enkaku/client'
import { appEnvVar } from '@tejika/env'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { connectWithTimeout, createDaemonClient } from '../src/client.js'
import { connectWithRetry, ensureDaemon } from '../src/controller.js'
import { createDeadline } from '../src/deadline.js'
import { stopDaemon } from '../src/stop.js'
import type { PingProtocol } from './fixtures/protocol.js'

vi.mock('../src/client.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/client.js')>()
  return { ...actual, createDaemonClient: vi.fn(actual.createDaemonClient) }
})

const APP = 'tejika-test'
const entry = fileURLToPath(new URL('./fixtures/daemon-entry.ts', import.meta.url))
const hangEntry = fileURLToPath(new URL('./fixtures/hang-entry.ts', import.meta.url))
const env = { NODE_OPTIONS: '--import tsx' }
const PID_PATH_VAR = appEnvVar(APP, 'PID_PATH')

let dir: string
let socketPath: string
let pidPath: string
let logPath: string

function settle<Value>(promise: Promise<Value>): Promise<PromiseSettledResult<Value>> {
  return promise.then(
    (value): PromiseSettledResult<Value> => ({ status: 'fulfilled', value }),
    (reason): PromiseSettledResult<Value> => ({ status: 'rejected', reason }),
  )
}

const options = () => ({
  app: APP,
  entry,
  socketPath,
  pidPath,
  logPath,
  env,
  timeoutMs: 20_000,
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-controller-'))
  socketPath = join(dir, 'app.sock')
  pidPath = join(dir, 'app.pid')
  logPath = join(dir, 'daemon.log')
})

afterEach(async () => {
  await stopDaemon({ app: APP, pidPath }).catch(() => {})
  delete process.env[PID_PATH_VAR]
  rmSync(dir, { recursive: true, force: true })
})

async function connectTimeout() {
  const result = await settle(
    connectWithTimeout({
      socketPath,
      timeoutMs: 10,
      connect: (_path, opts) =>
        new Promise<never>((_resolve, reject) => {
          opts?.signal?.addEventListener('abort', () => reject(opts.signal?.reason), { once: true })
        }),
    }),
  )
  if (result.status === 'fulfilled') throw new Error('Expected a connect timeout')
  return result.reason as Error
}

function systemError(code: string) {
  return Object.assign(new Error(code), { code })
}

test.each(['ECONNREFUSED', 'ENOENT', 'ENOTSOCK', 'ETIMEDOUT', 'connect timeout'])(
  'connectWithRetry retries %s',
  async (failure) => {
    const server = createServer()
    server.listen(socketPath)
    await once(server, 'listening')
    try {
      const error = failure === 'connect timeout' ? await connectTimeout() : systemError(failure)
      const spy = vi.mocked(createDaemonClient).mockClear().mockRejectedValueOnce(error)
      const client = await connectWithRetry<PingProtocol>(
        options(),
        socketPath,
        createDeadline(2000),
      )
      await client.dispose()
      expect(spy).toHaveBeenCalledTimes(2)
    } finally {
      server.close()
    }
  },
)

test.each([
  ['EACCES', systemError('EACCES')],
  ['ECONNRESET', systemError('ECONNRESET')],
  ['plain error', new Error()],
  ['wrapped ECONNREFUSED', new Error('wrapped', { cause: systemError('ECONNREFUSED') })],
  ['caller abort', new DOMException('Cancelled', 'AbortError')],
] as const)('connectWithRetry propagates %s', async (_label, error) => {
  const spy = vi.mocked(createDaemonClient).mockClear().mockRejectedValueOnce(error)
  await expect(
    connectWithRetry<PingProtocol>(options(), socketPath, createDeadline(2000)),
  ).rejects.toBe(error)
  expect(spy).toHaveBeenCalledTimes(1)
})

test('ensureDaemon starts a daemon after a stalled connect', { timeout: 30_000 }, async () => {
  vi.mocked(createDaemonClient).mockRejectedValueOnce(await connectTimeout())
  const client = await ensureDaemon<PingProtocol>(options())
  try {
    await expect(client.request('ping')).resolves.toBe('pong')
  } finally {
    await client.dispose()
  }
})

test('spawns a daemon and returns a working client', { timeout: 30_000 }, async () => {
  const client = await ensureDaemon<PingProtocol>(options())
  await expect(client.request('ping')).resolves.toBe('pong')
  await client.dispose()
})

test('two concurrent cold starts both get a working client', {
  timeout: 60_000,
}, async () => {
  const settledA = settle(ensureDaemon<PingProtocol>(options()))
  const settledB = settle(ensureDaemon<PingProtocol>(options()))
  const results = [await settledA, await settledB]

  const rejectedMessages: Array<string> = []
  const clients: Array<Client<PingProtocol>> = []
  for (const result of results) {
    if (result.status === 'rejected') {
      const reason = result.reason as Error
      rejectedMessages.push(`${reason.name}: ${reason.message}`)
    } else {
      clients.push(result.value)
    }
  }
  expect(rejectedMessages).toEqual([])

  const disposals: Array<Promise<void>> = []
  for (const client of clients) {
    await expect(client.request('ping')).resolves.toBe('pong')
    disposals.push(client.dispose())
  }
  await Promise.all(disposals)
})

test('two concurrent cold starts with a defaulted pidPath both get a working client', {
  timeout: 60_000,
}, async () => {
  process.env[PID_PATH_VAR] = pidPath
  const defaulted = {
    app: APP,
    entry,
    socketPath,
    logPath,
    env: { ...env, [PID_PATH_VAR]: pidPath },
    timeoutMs: 20_000,
  }

  const settledA = settle(ensureDaemon<PingProtocol>(defaulted))
  const settledB = settle(ensureDaemon<PingProtocol>(defaulted))
  const results = [await settledA, await settledB]

  const rejectedMessages: Array<string> = []
  const clients: Array<Client<PingProtocol>> = []
  for (const result of results) {
    if (result.status === 'rejected') {
      const reason = result.reason as Error
      rejectedMessages.push(`${reason.name}: ${reason.message}`)
    } else {
      clients.push(result.value)
    }
  }
  expect(rejectedMessages).toEqual([])

  await expect
    .poll(() => readFileSync(pidPath, 'utf8'), { timeout: 5_000 })
    .toContain('"ready":true')

  const disposals: Array<Promise<void>> = []
  for (const client of clients) {
    await expect(client.request('ping')).resolves.toBe('pong')
    disposals.push(client.dispose())
  }
  await Promise.all(disposals)
})

test('clears a stale socket file and boots anyway', { timeout: 30_000 }, async () => {
  writeFileSync(socketPath, '', 'utf8')
  const client = await ensureDaemon<PingProtocol>(options())
  await expect(client.request('ping')).resolves.toBe('pong')
  await client.dispose()
})

test('timeoutMs bounds the whole call, not just the connect retries', {
  timeout: 30_000,
}, async () => {
  const started = Date.now()
  await expect(
    ensureDaemon<PingProtocol>({ ...options(), entry: hangEntry, timeoutMs: 1500 }),
  ).rejects.toThrow()
  expect(Date.now() - started).toBeLessThan(4000)
})

test('an aborted signal rejects promptly', { timeout: 30_000 }, async () => {
  const controller = new AbortController()
  setTimeout(() => controller.abort(), 100)
  await expect(
    ensureDaemon<PingProtocol>({ ...options(), entry: hangEntry, signal: controller.signal }),
  ).rejects.toThrow()
})

test('the client reconnects after the daemon is SIGKILLed and revived', {
  timeout: 60_000,
}, async () => {
  const client = await ensureDaemon<PingProtocol>(options())
  await expect(client.request('ping')).resolves.toBe('pong')

  const { pid } = JSON.parse(readFileSync(pidPath, 'utf8')) as { pid: number }
  process.kill(pid, 'SIGKILL')
  await delay(500)

  const revived = await ensureDaemon<PingProtocol>(options())

  let reconnected = false
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    try {
      if ((await client.request('ping')) === 'pong') {
        reconnected = true
        break
      }
    } catch {}
    await delay(250)
  }
  expect(reconnected).toBe(true)

  await client.dispose()
  await revived.dispose()
})

test('a client outlives its ensureDaemon timeoutMs and still reconnects', {
  timeout: 30_000,
}, async () => {
  const boot = await ensureDaemon<PingProtocol>(options())
  await expect(boot.request('ping')).resolves.toBe('pong')
  await boot.dispose()

  const client = await ensureDaemon<PingProtocol>({ ...options(), timeoutMs: 300 })
  await expect(client.request('ping')).resolves.toBe('pong')

  await delay(500)

  const { pid } = JSON.parse(readFileSync(pidPath, 'utf8')) as { pid: number }
  process.kill(pid, 'SIGKILL')
  await delay(500)
  const revived = await ensureDaemon<PingProtocol>(options())

  let reconnected = false
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    try {
      if ((await client.request('ping')) === 'pong') {
        reconnected = true
        break
      }
    } catch {}
    await delay(250)
  }
  expect(reconnected).toBe(true)

  await client.dispose()
  await revived.dispose()
})

test('the returned client keeps an unclamped reconnect timeout', {
  timeout: 30_000,
}, async () => {
  const boot = await ensureDaemon<PingProtocol>(options())
  await boot.dispose()

  const spy = vi.mocked(createDaemonClient)
  spy.mockClear()
  const client = await ensureDaemon<PingProtocol>({
    ...options(),
    timeoutMs: 200,
    connectTimeoutMs: 5000,
  })
  await expect(client.request('ping')).resolves.toBe('pong')

  const passed = spy.mock.calls[0]?.[0]
  expect(passed?.initialConnectTimeoutMs).toBeLessThanOrEqual(200)
  expect(passed?.connectTimeoutMs).toBe(5000)

  await client.dispose()
})

const CONNECT_INTERVAL_MS = 20

test('budget exhaustion mid-retry throws a timeout Error, not AbortError', async () => {
  const deadPath = join(dir, 'nothing-here.sock')
  const deadline = createDeadline(400)

  const started = Date.now()
  let caught: unknown
  try {
    await connectWithRetry<PingProtocol>(
      { app: APP, entry, intervalMs: CONNECT_INTERVAL_MS },
      deadPath,
      deadline,
    )
  } catch (err) {
    caught = err
  }
  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).name).not.toBe('AbortError')
  expect((caught as Error).message).toMatch(/ensureDaemon timed out.*budget exhausted/i)
  expect(Date.now() - started).toBeLessThan(1500)
})

test('a caller abort mid-retry propagates the original AbortError untouched', async () => {
  const deadPath = join(dir, 'nothing-here.sock')
  const controller = new AbortController()
  const deadline = createDeadline(10_000, controller.signal)
  setTimeout(() => controller.abort(), 200)

  const started = Date.now()
  let caught: unknown
  try {
    await connectWithRetry<PingProtocol>(
      { app: APP, entry, intervalMs: CONNECT_INTERVAL_MS },
      deadPath,
      deadline,
    )
  } catch (err) {
    caught = err
  }
  expect((caught as Error).name).toBe('AbortError')
  expect(Date.now() - started).toBeLessThan(1500)
})
