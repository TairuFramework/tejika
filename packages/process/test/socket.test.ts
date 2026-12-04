import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type ConnectSocketOptions, connectSocket } from '@enkaku/socket'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { createDeadline } from '../src/deadline.js'
import {
  type ConnectSocket,
  isSocketLive,
  probeSocket,
  safeRemove,
  waitForSocket,
} from '../src/socket.js'

let dir: string
let socketPath: string
let server: Server | undefined

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-socket-'))
  socketPath = join(dir, 'app.sock')
})

afterEach(async () => {
  if (server != null) await new Promise<void>((resolve) => server?.close(() => resolve()))
  server = undefined
  rmSync(dir, { recursive: true, force: true })
})

const listen = async (): Promise<void> => {
  server = createServer()
  await new Promise<void>((resolve) => server?.listen(socketPath, resolve))
}

const failing = (code: string) => async (): Promise<never> => {
  const err = new Error(code) as NodeJS.ErrnoException
  err.code = code
  throw err
}

describe('probeSocket', () => {
  test('reports dead when nothing is listening', async () => {
    await expect(probeSocket(socketPath)).resolves.toBe('dead')
  })

  test('reports live when a server is listening', async () => {
    await listen()
    await expect(probeSocket(socketPath)).resolves.toBe('live')
  })

  test('reports dead only for the errnos that mean the peer is gone', async () => {
    for (const code of ['ECONNREFUSED', 'ENOENT', 'ENOTSOCK']) {
      await expect(probeSocket(socketPath, failing(code))).resolves.toBe('dead')
    }
  })

  test('reports forbidden, never dead, when the connect is walled off', async () => {
    for (const code of ['EACCES', 'EPERM']) {
      await expect(probeSocket(socketPath, failing(code))).resolves.toBe('forbidden')
    }
  })

  test('never reports dead for a local failure that says nothing about the peer', async () => {
    for (const code of ['EMFILE', 'ENFILE', 'ENOMEM', 'EAGAIN', 'EINTR', '']) {
      await expect(probeSocket(socketPath, failing(code))).resolves.toBe('unknown')
    }
  })

  test('forwards its bound to the connect', async () => {
    let seen: ConnectSocketOptions | undefined
    const capturing: ConnectSocket = async (path, options) => {
      seen = options
      return await connectSocket(path, options)
    }
    await listen()
    const signal = AbortSignal.timeout(1000)

    await expect(probeSocket(socketPath, capturing, { timeoutMs: 250, signal })).resolves.toBe(
      'live',
    )
    expect(seen).toEqual({ timeoutMs: 250, signal })
  })

  test('an abandoned probe is unknown, never dead', async () => {
    await listen()
    await expect(probeSocket(socketPath, undefined, { signal: AbortSignal.abort() })).resolves.toBe(
      'unknown',
    )
  })
})

describe('isSocketLive', () => {
  test('is false for a missing socket', async () => {
    await expect(isSocketLive(socketPath)).resolves.toBe(false)
  })

  test('is true for a listening socket', async () => {
    await listen()
    await expect(isSocketLive(socketPath)).resolves.toBe(true)
  })

  test('is true for forbidden and unknown, so neither can authorise an unlink', async () => {
    for (const code of ['EACCES', 'EPERM', 'EMFILE', 'ENOMEM']) {
      await expect(isSocketLive(socketPath, failing(code))).resolves.toBe(true)
    }
  })
})

describe('waitForSocket', () => {
  test('resolves once the socket accepts', async () => {
    setTimeout(() => void listen(), 20)
    await expect(
      waitForSocket(socketPath, { deadline: createDeadline(2000), interval: 10 }),
    ).resolves.toBeUndefined()
  })

  test('rejects with the timeout error, not an AbortError, when the budget expires', async () => {
    await expect(
      waitForSocket(socketPath, { deadline: createDeadline(60), interval: 10 }),
    ).rejects.toThrow(/Timed out waiting for socket/)
  })

  test('propagates the caller AbortError, rather than reporting a timeout', async () => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 20)
    const promise = waitForSocket(socketPath, {
      deadline: createDeadline(5000, controller.signal),
      interval: 10,
    })
    await expect(promise).rejects.toThrow()
    await expect(promise).rejects.not.toThrow(/Timed out waiting for socket/)
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  })

  test('a caller abort during the probe propagates AbortError, never a timeout', async () => {
    const promise = waitForSocket(socketPath, {
      deadline: createDeadline(5000, AbortSignal.abort()),
      interval: 10,
    })
    await expect(promise).rejects.not.toThrow(/Timed out waiting for socket/)
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('safeRemove', () => {
  test('removes an existing socket file', () => {
    const path = join(dir, 'gone.sock')
    writeFileSync(path, '')
    safeRemove(path)
    expect(existsSync(path)).toBe(false)
  })

  test('tolerates a missing file', () => {
    expect(() => safeRemove(join(dir, 'never-existed.sock'))).not.toThrow()
  })

  test('is a no-op for a named-pipe path', () => {
    expect(() => safeRemove('\\\\.\\pipe\\myapp')).not.toThrow()
  })
})
