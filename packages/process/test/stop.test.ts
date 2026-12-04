import { type ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { acquireFileLock } from '@sozai/lock'
import runCommand from 'nano-spawn'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

import { writeDaemonState } from '../src/state.js'
import { signalTolerantly, stopDaemon } from '../src/stop.js'

const APP = 'tejika-test'

const errno = (code: string): NodeJS.ErrnoException => {
  const err = new Error(code) as NodeJS.ErrnoException
  err.code = code
  return err
}

const throwing = (code: string) => (): never => {
  throw errno(code)
}

describe('stopDaemon', () => {
  let dir: string
  let pidPath: string
  let lockPath: string
  let socketPath: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tejika-stop-'))
    pidPath = join(dir, 'app.pid')
    lockPath = `${pidPath}.lock`
    socketPath = join(dir, 'app.sock')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  test('an absent state file is not-running', async () => {
    await expect(stopDaemon({ app: APP, pidPath })).resolves.toEqual({
      stopped: false,
      reason: 'not-running',
    })
  })

  test('a stale state file is removed', async () => {
    const deadPID = 2 ** 22
    writeDaemonState(pidPath, { pid: deadPID, socketPath, startedAt: Date.now(), ready: true })
    await expect(stopDaemon({ app: APP, pidPath })).resolves.toEqual({
      stopped: false,
      pid: deadPID,
      reason: 'not-running',
    })
    expect(existsSync(pidPath)).toBe(false)
  })

  test('a held mutex resolves as busy, not as an error', async () => {
    const held = await acquireFileLock(lockPath, { timeout: 0 })
    try {
      writeDaemonState(pidPath, {
        pid: process.pid,
        socketPath,
        startedAt: Date.now(),
        ready: true,
      })
      await expect(stopDaemon({ app: APP, pidPath, lockTimeoutMs: 0 })).resolves.toEqual({
        stopped: false,
        reason: 'busy',
      })
      expect(existsSync(pidPath)).toBe(true)
    } finally {
      held.release()
    }
  })

  test('a state file naming pid 0 is refused, not signalled to the whole process group', {
    timeout: 30_000,
  }, async () => {
    const runner = fileURLToPath(new URL('./fixtures/stop-nonpositive-pid.ts', import.meta.url))
    const result = await runCommand('node', [runner, pidPath, socketPath], {
      env: { NODE_OPTIONS: '--import tsx' },
      detached: true,
    })
    expect(JSON.parse(result.stdout)).toEqual({ stopped: false, reason: 'not-running' })
  })

  test('an unexpected errno from kill becomes a result, never a rejection', () => {
    const result = signalTolerantly(1234, 'SIGTERM', throwing('EINVAL'))
    expect(result).toEqual({
      stopped: false,
      pid: 1234,
      reason: 'error',
      error: expect.objectContaining({ code: 'EINVAL' }),
    })
  })

  test('an already-aborted signal prevents the SIGTERM entirely', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `require('net').createServer().listen(${JSON.stringify(socketPath)}, () => console.log('listening'))`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
    try {
      await new Promise<void>((resolve) => child.stdout?.once('data', () => resolve()))
      writeDaemonState(pidPath, {
        pid: child.pid as number,
        socketPath,
        startedAt: Date.now(),
        ready: true,
      })

      const result = await stopDaemon({ app: APP, pidPath, signal: AbortSignal.abort() })

      expect(result).toEqual({ stopped: false, reason: 'aborted' })
      await delay(200)
      expect(() => process.kill(child.pid as number, 0)).not.toThrow()
    } finally {
      child.kill('SIGKILL')
    }
  })

  test('a live daemon is signalled, exits, and has its state file removed', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `require('net').createServer().listen(${JSON.stringify(socketPath)}, () => console.log('listening'))`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
    try {
      await new Promise<void>((resolve) => child.stdout?.once('data', () => resolve()))
      writeDaemonState(pidPath, {
        pid: child.pid as number,
        socketPath,
        startedAt: Date.now(),
        ready: true,
      })

      await expect(stopDaemon({ app: APP, pidPath })).resolves.toEqual({
        stopped: true,
        pid: child.pid,
        forced: false,
      })
      expect(existsSync(pidPath)).toBe(false)
    } finally {
      child.kill('SIGKILL')
    }
  })

  test('a booting record is reaped, and its recycled pid is never signalled', async () => {
    const stranger = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    })
    try {
      await new Promise<void>((resolve) => stranger.once('spawn', () => resolve()))
      const pid = stranger.pid as number
      writeDaemonState(pidPath, { pid, socketPath, startedAt: Date.now(), ready: false })

      await expect(stopDaemon({ app: APP, pidPath })).resolves.toEqual({
        stopped: false,
        pid,
        reason: 'not-running',
      })
      expect(existsSync(pidPath)).toBe(false)
      await delay(200)
      expect(() => process.kill(pid, 0)).not.toThrow()
    } finally {
      stranger.kill('SIGKILL')
    }
  })

  test('a caller abort resolves with reason: aborted rather than throwing or reporting a timeout', async () => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        `process.on("SIGTERM", () => {}); require('net').createServer().listen(${JSON.stringify(socketPath)}, () => console.log('listening'))`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
    try {
      await new Promise<void>((resolve) => child.stdout?.once('data', () => resolve()))
      writeDaemonState(pidPath, {
        pid: child.pid as number,
        socketPath,
        startedAt: Date.now(),
        ready: true,
      })

      const controller = new AbortController()
      setTimeout(() => controller.abort(), 100)
      const started = Date.now()
      const result = await stopDaemon({
        app: APP,
        pidPath,
        killTimeoutMs: 10_000,
        signal: controller.signal,
      })

      expect(result).toEqual({ stopped: false, pid: child.pid, reason: 'aborted' })
      expect(Date.now() - started).toBeLessThan(2000)
    } finally {
      child.kill('SIGKILL')
    }
  })

  async function spawnDaemon(opts: { ignoreSIGTERM?: boolean } = {}): Promise<ChildProcess> {
    const onTerm = opts.ignoreSIGTERM === true ? 'process.on("SIGTERM", () => {}); ' : ''
    const child = spawn(
      process.execPath,
      [
        '-e',
        `${onTerm}require('net').createServer().listen(${JSON.stringify(socketPath)}, () => console.log('listening'))`,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
    await new Promise<void>((resolve) => child.stdout?.once('data', () => resolve()))
    writeDaemonState(pidPath, {
      pid: child.pid as number,
      socketPath,
      startedAt: Date.now(),
      ready: true,
    })
    return child
  }

  test('a running daemon on another socket than expectedSocketPath is not signalled', async () => {
    const child = await spawnDaemon()
    try {
      await expect(
        stopDaemon({ app: APP, pidPath, expectedSocketPath: join(dir, 'other.sock') }),
      ).resolves.toEqual({ stopped: false, pid: child.pid, reason: 'socket-mismatch' })
      expect(existsSync(pidPath)).toBe(true)
      await delay(200)
      expect(() => process.kill(child.pid as number, 0)).not.toThrow()
    } finally {
      child.kill('SIGKILL')
    }
  })

  test('expectedSocketPath is compared after resolving, so a relative path matches', async () => {
    const child = await spawnDaemon()
    try {
      await expect(
        stopDaemon({ app: APP, pidPath, expectedSocketPath: relative(process.cwd(), socketPath) }),
      ).resolves.toEqual({ stopped: true, pid: child.pid, forced: false })
      expect(existsSync(pidPath)).toBe(false)
    } finally {
      child.kill('SIGKILL')
    }
  })

  test('a stale record is reaped even when its socket differs from expectedSocketPath', async () => {
    const deadPID = 2 ** 22
    writeDaemonState(pidPath, { pid: deadPID, socketPath, startedAt: Date.now(), ready: true })
    await expect(
      stopDaemon({ app: APP, pidPath, expectedSocketPath: join(dir, 'other.sock') }),
    ).resolves.toEqual({ stopped: false, pid: deadPID, reason: 'not-running' })
    expect(existsSync(pidPath)).toBe(false)
  })

  test('a daemon ignoring SIGTERM is escalated to SIGKILL and reports forced: true', async () => {
    const child = await spawnDaemon({ ignoreSIGTERM: true })
    try {
      await expect(stopDaemon({ app: APP, pidPath, killTimeoutMs: 200 })).resolves.toEqual({
        stopped: true,
        pid: child.pid,
        forced: true,
      })
      expect(existsSync(pidPath)).toBe(false)
    } finally {
      child.kill('SIGKILL')
    }
  })

  test('waitForExit: false omits forced', async () => {
    const child = await spawnDaemon()
    try {
      await expect(stopDaemon({ app: APP, pidPath, waitForExit: false })).resolves.toEqual({
        stopped: true,
        pid: child.pid,
      })
    } finally {
      child.kill('SIGKILL')
    }
  })
})
