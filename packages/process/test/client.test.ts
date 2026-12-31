import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { connectSocket } from '@enkaku/socket'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { connectWithTimeout, createDaemonTransport, nextBackoff } from '../src/client.js'
import type { ConnectSocket } from '../src/socket.js'
import type { PingProtocol } from './fixtures/protocol.js'

const RECONNECT_MAX_MS = 5000

const seeded = (seed: number) => {
  let state = seed
  return (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const walk = (steps: number, random: () => number) => {
  let ceilingMs = 0
  const ceilings: Array<number> = []
  const delays: Array<number> = []
  for (let i = 0; i < steps; i++) {
    const next = nextBackoff(ceilingMs, random)
    ceilingMs = next.ceilingMs
    ceilings.push(next.ceilingMs)
    delays.push(next.delayMs)
  }
  return { ceilings, delays }
}

describe('nextBackoff', () => {
  test('the first delay is a jittered value inside the base window', () => {
    expect(nextBackoff(0, () => 1)).toEqual({ ceilingMs: 250, delayMs: 250 })
    expect(nextBackoff(0, () => 0.5)).toEqual({ ceilingMs: 250, delayMs: 125 })
    expect(nextBackoff(0, () => 0)).toEqual({ ceilingMs: 250, delayMs: 0 })
  })

  test('doubles the ceiling each time and caps it', () => {
    const { ceilings } = walk(8, () => 1)
    expect(ceilings).toEqual([250, 500, 1000, 2000, 4000, 5000, 5000, 5000])
  })

  test('the ceiling is unaffected by the jitter draws', () => {
    const top = walk(10, () => 1).ceilings
    expect(walk(10, () => 0).ceilings).toEqual(top)
    expect(walk(10, () => 0.5).ceilings).toEqual(top)
    expect(walk(10, seeded(42)).ceilings).toEqual(top)
    expect(walk(10, Math.random).ceilings).toEqual(top)
  })

  test('does not decay under jitter: late delays still average near the cap', () => {
    const { ceilings, delays } = walk(40, seeded(42))
    expect(ceilings[39]).toBe(RECONNECT_MAX_MS)

    const late = delays.slice(30)
    const mean = late.reduce((total, value) => total + value, 0) / late.length
    expect(mean).toBeGreaterThan(1000)
    expect(Math.max(...late)).toBeLessThanOrEqual(RECONNECT_MAX_MS)
  })

  test('never returns a negative or NaN delay', () => {
    for (const draw of [0, 0.5, 1]) {
      const { delayMs } = nextBackoff(1000, () => draw)
      expect(delayMs).toBeGreaterThanOrEqual(0)
      expect(Number.isNaN(delayMs)).toBe(false)
    }
  })
})

describe('connectWithTimeout', () => {
  const stalledConnect: ConnectSocket = (_path, options) =>
    new Promise<Socket>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), {
        once: true,
      })
    })

  test('a timed-out connect rejects with a daemon connect timeout', async () => {
    await expect(
      connectWithTimeout({ socketPath: '/nope.sock', timeoutMs: 20, connect: stalledConnect }),
    ).rejects.toMatchObject({
      code: 'TJ08',
      reason: 'DAEMON_CONNECT_TIMEOUT',
      message: expect.stringMatching(/^Timed out connecting/),
    })
  })

  test("a caller abort abandons the connect and keeps the caller's own reason", async () => {
    const control = new AbortController()
    const reason = new Error('daemon client disposed')
    const pending = connectWithTimeout({
      socketPath: '/nope.sock',
      timeoutMs: 60_000,
      connect: stalledConnect,
      signal: control.signal,
    }).catch((caught: unknown) => caught)
    control.abort(reason)
    expect(await pending).toBe(reason)
  })
})

describe('createDaemonTransport', () => {
  let dir: string
  let socketPath: string
  let server: Server | undefined

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tejika-client-'))
    socketPath = join(dir, 'app.sock')
  })

  afterEach(async () => {
    if (server != null) await new Promise<void>((resolve) => server?.close(() => resolve()))
    server = undefined
    rmSync(dir, { recursive: true, force: true })
  })

  test('throws when nothing is listening', async () => {
    await expect(
      createDaemonTransport<PingProtocol>({ app: 'tejika-test', socketPath }),
    ).rejects.toThrow()
  })

  test('exposes the three Client hooks plus dispose', async () => {
    server = createServer()
    await new Promise<void>((resolve) => server?.listen(socketPath, resolve))

    const daemonTransport = await createDaemonTransport<PingProtocol>({
      app: 'tejika-test',
      socketPath,
    })
    expect(daemonTransport.transport).toBeDefined()
    expect(typeof daemonTransport.handleTransportDisposed).toBe('function')
    expect(typeof daemonTransport.handleTransportError).toBe('function')

    daemonTransport.dispose()
    expect(daemonTransport.handleTransportDisposed()).toBeUndefined()
    expect(daemonTransport.handleTransportError()).toBeUndefined()
  })

  test('rejects promptly rather than hanging when the socket is absent', async () => {
    const started = Date.now()
    await expect(
      createDaemonTransport<PingProtocol>({
        app: 'tejika-test',
        socketPath,
        connectTimeoutMs: 200,
      }),
    ).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(2000)
  })

  test('the reconnect connect is bounded by connectTimeoutMs, not the first-connect clamp', async () => {
    server = createServer()
    await new Promise<void>((resolve) => server?.listen(socketPath, resolve))
    const connections: Array<Socket> = []
    server.on('connection', (socket) => connections.push(socket))

    let attempts = 0
    const connect = async (path: string): Promise<Socket> => {
      attempts += 1
      if (attempts > 1) await delay(300)
      return await connectSocket(path)
    }

    const daemonTransport = await createDaemonTransport<PingProtocol>(
      {
        app: 'tejika-test',
        socketPath,
        connectTimeoutMs: 2000,
        initialConnectTimeoutMs: 50,
      },
      connect,
    )

    const next = daemonTransport.handleTransportDisposed()
    expect(next).toBeDefined()

    const read = (next as NonNullable<typeof next>)
      .read()
      .then(() => 'read' as const)
      .catch((err: unknown) => err as Error)
    const outcome = await Promise.race([read, delay(1500).then(() => 'connected' as const)])

    expect(outcome).toBe('connected')
    expect(attempts).toBe(2)
    expect(connections.length).toBe(2)

    daemonTransport.dispose()
    for (const socket of connections) socket.destroy()
  })

  test('dispose() tears down the connection, so the peer observes it close', async () => {
    server = createServer()
    const accepted = new Promise<Socket>((resolve) => server?.once('connection', resolve))
    await new Promise<void>((resolve) => server?.listen(socketPath, resolve))

    const daemonTransport = await createDaemonTransport<PingProtocol>({
      app: 'tejika-test',
      socketPath,
    })
    const serverSocket = await accepted
    const serverSideClosed = new Promise<void>((resolve) => serverSocket.once('close', resolve))

    daemonTransport.dispose()

    await Promise.race([
      serverSideClosed,
      delay(2000).then(() => {
        throw new Error('timed out waiting for the server to observe the socket close')
      }),
    ])
  })
})
