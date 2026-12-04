import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import spawn from 'nano-spawn'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { createDeadline } from '../src/deadline.js'
import { DaemonBootError } from '../src/errors.js'
import type { SpawnedDaemon } from '../src/index.js'
import { spawnDaemon } from '../src/spawn.js'
import { readDaemonState } from '../src/state.js'
import { stopDaemon } from '../src/stop.js'

const APP = 'tejika-test'
const daemonEntry = fileURLToPath(new URL('./fixtures/daemon-entry.ts', import.meta.url))
const crashEntry = fileURLToPath(new URL('./fixtures/crash-entry.ts', import.meta.url))
const exitZeroEntry = fileURLToPath(new URL('./fixtures/exit-zero-entry.ts', import.meta.url))
const crashExitRunner = fileURLToPath(new URL('./fixtures/spawn-crash-exit.ts', import.meta.url))

const neverBindEntry = fileURLToPath(new URL('./fixtures/never-bind-entry.ts', import.meta.url))
const gatedEntry = fileURLToPath(new URL('./fixtures/gated-daemon-entry.ts', import.meta.url))
const children: Array<SpawnedDaemon> = []

async function expectGone(pid: number): Promise<void> {
  await expect
    .poll(
      () => {
        try {
          process.kill(pid, 0)
          return false
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return true
          throw error
        }
      },
      { timeout: 5000 },
    )
    .toBe(true)
}

const env = { NODE_OPTIONS: '--import tsx' }

async function readReadyRecord(path: string): Promise<{ ready: boolean; pid: number }> {
  const deadline = Date.now() + 5_000
  let record = JSON.parse(readFileSync(path, 'utf8')) as { ready: boolean; pid: number }
  while (!record.ready && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    record = JSON.parse(readFileSync(path, 'utf8')) as { ready: boolean; pid: number }
  }
  return record
}

let dir: string
let socketPath: string
let pidPath: string
let logPath: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-spawn-'))
  socketPath = join(dir, 'app.sock')
  pidPath = join(dir, 'app.pid')
  logPath = join(dir, 'daemon.log')
})

afterEach(async () => {
  for (const child of children.splice(0)) child.kill('SIGKILL')
  await stopDaemon({ app: APP, pidPath }).catch(() => {})
  rmSync(dir, { recursive: true, force: true })
})

test('spawns a daemon and resolves once its socket accepts', { timeout: 30_000 }, async () => {
  await spawnDaemon({
    app: APP,
    entry: daemonEntry,
    socketPath,
    pidPath,
    logPath,
    env,
    timeoutMs: 20_000,
  })
  const record = await readReadyRecord(pidPath)
  expect(record.ready).toBe(true)
  expect(record.pid).toBeGreaterThan(0)
})

test('runs the daemon under an explicit execPath', { timeout: 30_000 }, async () => {
  await spawnDaemon({
    app: APP,
    entry: daemonEntry,
    execPath: process.execPath,
    socketPath,
    pidPath,
    logPath,
    env,
    timeoutMs: 20_000,
  })
  const record = await readReadyRecord(pidPath)
  expect(record.ready).toBe(true)
})

test('a bogus execPath fails the boot', { timeout: 30_000 }, async () => {
  const error = await spawnDaemon({
    app: APP,
    entry: daemonEntry,
    execPath: '/nonexistent/bin/definitely-not-here',
    socketPath,
    pidPath,
    logPath,
    env,
    timeoutMs: 20_000,
  }).catch((err: unknown) => err)

  expect(error).toBeInstanceOf(DaemonBootError)
})

test('surfaces a boot crash before the socket-wait timeout', { timeout: 30_000 }, async () => {
  const started = Date.now()
  const error = await spawnDaemon({
    app: APP,
    entry: crashEntry,
    socketPath,
    pidPath,
    logPath,
    env,
    timeoutMs: 20_000,
  }).catch((err: unknown) => err)

  expect(error).toBeInstanceOf(DaemonBootError)
  expect((error as DaemonBootError).logPath).toBe(logPath)
  expect((error as DaemonBootError).message).toContain(logPath)
  expect(Date.now() - started).toBeLessThan(10_000)
  expect(readFileSync(logPath, 'utf8')).toContain('boom')
})

test('a daemon that exits 0 without binding is still a boot failure', {
  timeout: 30_000,
}, async () => {
  const error = await spawnDaemon({
    app: APP,
    entry: exitZeroEntry,
    socketPath,
    pidPath,
    logPath,
    env,
    timeoutMs: 20_000,
  }).catch((err: unknown) => err)

  expect(error).toBeInstanceOf(DaemonBootError)
  expect((error as DaemonBootError).message).toContain('daemon exited during boot')
})

test('a boot crash does not pin the process for the rest of the budget', {
  timeout: 60_000,
}, async () => {
  const started = Date.now()
  const result = await spawn('node', [crashExitRunner, socketPath, pidPath, logPath], { env })
  const elapsed = Date.now() - started

  expect(result.stdout).toContain('caught DaemonBootError')
  expect(elapsed).toBeLessThan(8000)
})

test('onSpawn receives the child once before readiness with the recorded PID', {
  timeout: 30_000,
}, async () => {
  const spawned: Array<SpawnedDaemon> = []
  await spawnDaemon({
    app: APP,
    entry: gatedEntry,
    socketPath,
    pidPath,
    logPath,
    env,
    timeoutMs: 20_000,
    onSpawn: (child) => {
      children.push(child)
      spawned.push(child)
      expect(child.pid).toBeGreaterThan(0)
      expect(readDaemonState(pidPath)).toBeNull()
      expect(existsSync(socketPath)).toBe(false)
      writeFileSync(`${pidPath}.admitted`, '')
    },
  })
  expect(spawned).toHaveLength(1)
  expect((await readReadyRecord(pidPath)).pid).toBe(spawned[0]?.pid)
})

test('onSpawn lets the caller terminate a child after the deadline expires', async () => {
  let child: SpawnedDaemon | undefined
  const error = await spawnDaemon({
    app: APP,
    entry: neverBindEntry,
    socketPath,
    pidPath,
    logPath,
    env,
    deadline: createDeadline(500),
    onSpawn: (spawned) => {
      child = spawned
      children.push(spawned)
    },
  }).catch((error: unknown) => error)
  expect(error).toBeInstanceOf(Error)
  expect((error as Error).message).toContain('Timed out waiting for socket')
  if (child == null) throw new Error('onSpawn was not called')
  const childPID = child.pid
  expect(() => process.kill(childPID, 0)).not.toThrow()
  expect(child.kill()).toBe(true)
  await expectGone(child.pid)
  expect(child.kill()).toBe(false)
})

test('onSpawn throwing terminates the child and preserves the error without unhandled rejection', async () => {
  const refusal = new Error('starter stopped')
  let child: SpawnedDaemon | undefined
  const error = await spawnDaemon({
    app: APP,
    entry: neverBindEntry,
    socketPath,
    pidPath,
    logPath,
    env,
    timeoutMs: 500,
    onSpawn: (spawned) => {
      child = spawned
      children.push(spawned)
      throw refusal
    },
  }).catch((error: unknown) => error)
  expect(error).toBe(refusal)
  if (child == null) throw new Error('onSpawn was not called')
  await expectGone(child.pid)
  await delay(50)
})
