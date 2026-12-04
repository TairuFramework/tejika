import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { hostname, tmpdir, uptime } from 'node:os'
import { join } from 'node:path'
import { acquireFileLock, TimeoutInterruption } from '@sozai/lock'
import { afterEach, beforeEach, expect, test } from 'vitest'

let dir: string
let lockPath: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-sozai-'))
  lockPath = join(dir, 'app.pid.lock')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

test('a try-lock rejects a same-process holder without waiting', async () => {
  const held = await acquireFileLock(lockPath, { timeout: 0 })
  try {
    const started = Date.now()
    await expect(acquireFileLock(lockPath, { timeout: 0 })).rejects.toBeInstanceOf(
      TimeoutInterruption,
    )
    expect(Date.now() - started).toBeLessThan(500)
  } finally {
    held.release()
  }
})

test('a try-lock rejects a live cross-process holder without waiting', async () => {
  writeFileSync(
    lockPath,
    JSON.stringify({
      pid: process.pid,
      hostname: hostname(),
      nonce: 'live-holder',
      bootID: null,
      bootAt: Date.now() - uptime() * 1000,
      startedAt: Date.now(),
      uptimeAt: uptime() * 1000,
    }),
    'utf8',
  )
  const started = Date.now()
  await expect(acquireFileLock(lockPath, { timeout: 0 })).rejects.toBeInstanceOf(
    TimeoutInterruption,
  )
  expect(Date.now() - started).toBeLessThan(500)
})

test('a released lock is immediately re-acquirable', async () => {
  const first = await acquireFileLock(lockPath, { timeout: 0 })
  first.release()
  const second = await acquireFileLock(lockPath, { timeout: 0 })
  expect(second.path).toBe(lockPath)
  second.release()
})

test('a lock whose holder is dead is reaped, not waited out', async () => {
  writeFileSync(
    lockPath,
    JSON.stringify({
      pid: 2 ** 22,
      hostname: hostname(),
      nonce: 'dead',
      bootID: null,
      bootAt: Date.now() - uptime() * 1000,
      startedAt: Date.now(),
      uptimeAt: uptime() * 1000,
    }),
    'utf8',
  )
  const started = Date.now()
  const lock = await acquireFileLock(lockPath, { timeout: 2_000 })
  expect(Date.now() - started).toBeLessThan(1_000)
  lock.release()
})
