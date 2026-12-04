import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { TimeoutInterruption, withFileLock } from '@sozai/lock'
import { getPIDPath } from '@tejika/env'

import { createDeadline, type Deadline } from './deadline.js'
import { getLockPathFor, readDaemonState, removeDaemonState } from './state.js'
import { classifyState } from './status.js'

export type StopResult = {
  stopped: boolean
  pid?: number
  reason?:
    | 'not-running'
    | 'not-owned'
    | 'socket-mismatch'
    | 'timeout'
    | 'aborted'
    | 'busy'
    | 'error'
  forced?: boolean
  error?: unknown
}

export type StopDaemonOptions = {
  app: string
  pidPath?: string
  lockPath?: string
  lockTimeoutMs?: number
  waitForExit?: boolean
  expectedSocketPath?: string
  killTimeoutMs?: number
  signal?: AbortSignal
}

const EXIT_POLL_INTERVAL_MS = 50
const SIGKILL_GRACE_MS = 2_000
const DEFAULT_KILL_TIMEOUT_MS = 5_000
const DEFAULT_LOCK_TIMEOUT_MS = 10_000

function isGone(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return false
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'EPERM'
  }
}

async function pollUntilGone(pid: number, deadline: Deadline): Promise<boolean> {
  for (;;) {
    if (isGone(pid)) return true
    if (deadline.timedOut()) return false
    try {
      await delay(Math.min(EXIT_POLL_INTERVAL_MS, deadline.remaining()), undefined, {
        signal: deadline.signal,
      })
    } catch (err) {
      if (deadline.timedOut()) return isGone(pid)
      throw err
    }
  }
}

export function signalTolerantly(
  pid: number,
  signal: 'SIGTERM' | 'SIGKILL',
  kill: (pid: number, signal: string) => void = (target, sig) => {
    process.kill(target, sig)
  },
): StopResult | null {
  if (!Number.isInteger(pid) || pid <= 0) return { stopped: false, pid, reason: 'not-running' }
  try {
    kill(pid, signal)
    return null
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ESRCH') return { stopped: true, pid }
    if (code === 'EPERM') return { stopped: false, pid, reason: 'not-owned' }
    return { stopped: false, pid, reason: 'error', error: err }
  }
}

async function stopLocked(pidPath: string, opts: StopDaemonOptions): Promise<StopResult> {
  let pid: number | undefined
  try {
    const status = await classifyState(readDaemonState(pidPath))

    if (status.state === 'not-running') return { stopped: false, reason: 'not-running' }
    pid = status.pid
    if (status.state === 'stale' || status.state === 'booting') {
      removeDaemonState(pidPath)
      return { stopped: false, pid, reason: 'not-running' }
    }
    if (status.state === 'running-not-owned') {
      return { stopped: false, pid, reason: 'not-owned' }
    }
    if (
      opts.expectedSocketPath != null &&
      resolve(opts.expectedSocketPath) !== resolve(status.socketPath)
    ) {
      return { stopped: false, pid, reason: 'socket-mismatch' }
    }

    const killTimeoutMs = opts.killTimeoutMs ?? DEFAULT_KILL_TIMEOUT_MS
    const early = signalTolerantly(pid, 'SIGTERM')
    if (early != null) {
      if (early.stopped) removeDaemonState(pidPath)
      return early
    }

    if (opts.waitForExit === false) return { stopped: true, pid }

    if (await pollUntilGone(pid, createDeadline(killTimeoutMs, opts.signal))) {
      removeDaemonState(pidPath)
      return { stopped: true, pid, forced: false }
    }

    const escalated = signalTolerantly(pid, 'SIGKILL')
    if (escalated != null && !escalated.stopped) return escalated
    if (await pollUntilGone(pid, createDeadline(SIGKILL_GRACE_MS, opts.signal))) {
      removeDaemonState(pidPath)
      return { stopped: true, pid, forced: escalated == null }
    }
    return { stopped: false, pid, reason: 'timeout' }
  } catch (err) {
    if ((err as { name?: string }).name === 'AbortError') {
      return { stopped: false, pid, reason: 'aborted' }
    }
    return { stopped: false, pid, reason: 'error', error: err }
  }
}

export async function stopDaemon(opts: StopDaemonOptions): Promise<StopResult> {
  const pidPath = opts.pidPath ?? getPIDPath(opts.app)
  const lockPath = opts.lockPath ?? getLockPathFor(pidPath)

  if (opts.signal?.aborted === true) return { stopped: false, reason: 'aborted' }

  try {
    return await withFileLock(lockPath, () => stopLocked(pidPath, opts), {
      timeout: opts.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS,
      signal: opts.signal,
    })
  } catch (err) {
    if (err instanceof TimeoutInterruption) {
      return { stopped: false, reason: 'busy' }
    }
    if ((err as { name?: string }).name === 'AbortError') {
      return { stopped: false, reason: 'aborted' }
    }
    return { stopped: false, reason: 'error', error: err }
  }
}
