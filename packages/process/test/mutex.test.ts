import { spawn as spawnChild } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { serve } from '@enkaku/server'
import { acquireFileLock, TimeoutInterruption } from '@sozai/lock'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { type DaemonHandle, type RunDaemonOptions, runDaemon } from '../src/daemon.js'
import { isSocketLive } from '../src/socket.js'
import { spawnDaemon } from '../src/spawn.js'
import { readDaemonState, writeDaemonState } from '../src/state.js'
import { stopDaemon } from '../src/stop.js'
import type { PingProtocol } from './fixtures/protocol.js'

const APP = 'tejika-test'
const daemonEntry = fileURLToPath(new URL('./fixtures/daemon-entry.ts', import.meta.url))
const childEnv = { NODE_OPTIONS: '--import tsx' }

let dir: string
let socketPath: string
let pidPath: string
let lockPath: string
let logPath: string
const handles: Array<DaemonHandle> = []

const boot = async (over: Partial<RunDaemonOptions<PingProtocol>> = {}): Promise<DaemonHandle> => {
  const handle = await runDaemon<PingProtocol>({
    app: APP,
    socketPath,
    pidPath,
    handleSignals: false,
    serve: (transport) =>
      serve<PingProtocol>({ requireAuth: false, handlers: { ping: () => 'pong' }, transport }),
    ...over,
  })
  handles.push(handle)
  return handle
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-mutex-'))
  socketPath = join(dir, 'app.sock')
  pidPath = join(dir, 'app.pid')
  lockPath = `${pidPath}.lock`
  logPath = join(dir, 'daemon.log')
})

afterEach(async () => {
  await Promise.all(handles.splice(0).map((handle) => handle.close().catch(() => {})))
  await stopDaemon({ app: APP, pidPath }).catch(() => {})
  rmSync(dir, { recursive: true, force: true })
})

test('a boot that cannot take the mutex throws TimeoutInterruption and claims nothing', async () => {
  const held = await acquireFileLock(lockPath, { timeout: 0 })
  try {
    await expect(boot({ lockTimeoutMs: 100 })).rejects.toBeInstanceOf(TimeoutInterruption)
    expect(readDaemonState(pidPath)).toBeNull()
    await expect(isSocketLive(socketPath)).resolves.toBe(false)
  } finally {
    held.release()
  }
})

test('a boot blocked on the mutex proceeds as soon as it is released', async () => {
  const held = await acquireFileLock(lockPath, { timeout: 0 })
  const booting = boot({ lockTimeoutMs: 5_000 })
  let settled = false
  void booting.then(() => {
    settled = true
  })

  try {
    await delay(200)
    expect(settled).toBe(false)
  } finally {
    held.release()
  }

  const handle = await booting
  expect(handle.pid).toBe(process.pid)
  await expect(isSocketLive(socketPath)).resolves.toBe(true)
})

test('an abandoned booting record is taken immediately, with no grace period', async () => {
  const impostor = spawnChild(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
  })
  try {
    await new Promise<void>((resolve) => impostor.once('spawn', () => resolve()))
    writeDaemonState(pidPath, {
      pid: impostor.pid as number,
      socketPath,
      startedAt: Date.now(),
      ready: false,
    })

    const started = Date.now()
    const handle = await boot()
    expect(Date.now() - started).toBeLessThan(1_000)
    expect(handle.pid).toBe(process.pid)
    expect(readDaemonState(pidPath)?.pid).toBe(process.pid)
    expect(readDaemonState(pidPath)?.ready).toBe(true)
  } finally {
    impostor.kill('SIGKILL')
  }
})

test('a stop and a boot never interleave', { timeout: 30_000 }, async () => {
  await spawnDaemon({
    app: APP,
    entry: daemonEntry,
    socketPath,
    pidPath,
    logPath,
    env: childEnv,
    timeoutMs: 20_000,
  })
  const childPID = readDaemonState(pidPath)?.pid as number
  expect(childPID).toBeGreaterThan(0)
  expect(childPID).not.toBe(process.pid)

  const started = Date.now()
  const stopping = stopDaemon({ app: APP, pidPath, killTimeoutMs: 5_000 })
  await delay(50)
  const booting = boot({ lockTimeoutMs: 10_000 })

  try {
    const stopped = await stopping
    expect(stopped).toEqual({ stopped: true, pid: childPID, forced: false })
    expect(Date.now() - started).toBeLessThan(3_000)

    const handle = await booting
    expect(handle.pid).toBe(process.pid)
    await expect(isSocketLive(socketPath)).resolves.toBe(true)
    expect(readDaemonState(pidPath)?.pid).toBe(process.pid)
    expect(readDaemonState(pidPath)?.ready).toBe(true)
  } finally {
    await booting.catch(() => undefined)
  }
})
