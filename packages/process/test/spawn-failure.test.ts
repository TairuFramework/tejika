import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { DaemonBootError } from '../src/errors.js'
import { spawnDaemon } from '../src/spawn.js'

const spawnError = Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })

vi.mock('nano-spawn', () => ({
  default: () => {
    const subprocess = Promise.reject(spawnError) as Promise<never> & {
      nodeChildProcess: Promise<never>
    }
    subprocess.nodeChildProcess = Promise.reject(spawnError)
    return subprocess
  },
}))

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tejika-spawn-fail-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

test('a child that never spawns is a DaemonBootError, not an unhandled rejection', async () => {
  let called = false
  const error = await spawnDaemon({
    app: 'tejika-test',
    entry: join(dir, 'never-runs.ts'),
    socketPath: join(dir, 'app.sock'),
    pidPath: join(dir, 'app.pid'),
    logPath: join(dir, 'daemon.log'),
    timeoutMs: 2000,
    onSpawn: () => {
      called = true
    },
  }).catch((err: unknown) => err)

  expect(called).toBe(false)
  expect(error).toBeInstanceOf(DaemonBootError)
  expect((error as DaemonBootError).message).toContain('daemon failed to start')
  expect((error as DaemonBootError).logPath).toBe(join(dir, 'daemon.log'))
  expect((error as DaemonBootError).cause).toBe(spawnError)
})
