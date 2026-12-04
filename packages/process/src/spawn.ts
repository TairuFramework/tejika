import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { getLogDir, getPIDPath, getSocketPath, isNamedPipe } from '@tejika/env'
import spawn from 'nano-spawn'

import { createDeadline, type Deadline } from './deadline.js'
import { DaemonBootError } from './errors.js'
import { waitForSocket } from './socket.js'
import { readDaemonState } from './state.js'
import { classifyState } from './status.js'

export type SpawnedDaemon = {
  pid: number
  kill: (signal?: NodeJS.Signals) => boolean
}

export type SpawnDaemonOptions = {
  app: string
  entry: string
  args?: Array<string>
  execPath?: string
  socketPath?: string
  pidPath?: string
  logPath?: string
  env?: Record<string, string>
  timeoutMs?: number
  deadline?: Deadline
  signal?: AbortSignal
  onSpawn?: (child: SpawnedDaemon) => void
}

function pending(): Promise<never> {
  return new Promise<never>(() => {})
}

async function anotherDaemonHoldsState(
  pidPath: string,
  childPID: number | undefined,
): Promise<boolean> {
  const state = readDaemonState(pidPath)
  if (state == null || state.pid === childPID) return false
  const status = await classifyState(state)
  return status.state === 'booting' || status.state === 'running'
}

export async function spawnDaemon(opts: SpawnDaemonOptions): Promise<void> {
  const socketPath = opts.socketPath ?? getSocketPath(opts.app)
  const pidPath = opts.pidPath ?? getPIDPath(opts.app)
  const logPath = opts.logPath ?? join(getLogDir(opts.app), 'daemon.log')
  const deadline = opts.deadline ?? createDeadline(opts.timeoutMs ?? 3000, opts.signal)

  mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 })
  if (!isNamedPipe(socketPath)) {
    mkdirSync(dirname(socketPath), { recursive: true, mode: 0o700 })
  }

  const args = [opts.entry, '--socket-path', socketPath, '--pid-path', pidPath]
  if (opts.args != null) args.push(...opts.args)

  const logFD = openSync(logPath, 'a')
  const subprocess = spawn(opts.execPath ?? 'node', args, {
    detached: true,
    stdio: ['ignore', logFD, logFD],
    env: opts.env,
  })

  const bootFailed = async (message: string, cause: unknown): Promise<never> => {
    const childPID = await subprocess.nodeChildProcess.then(
      (child) => child.pid,
      () => undefined,
    )
    if (await anotherDaemonHoldsState(pidPath, childPID)) return await pending()
    throw new DaemonBootError(message, { logPath, cause })
  }

  const exited: Promise<never> = subprocess.then(
    (result) => bootFailed('daemon exited during boot', result),
    (cause: unknown) => bootFailed('daemon failed to start', cause),
  )

  try {
    const child = await subprocess.nodeChildProcess.catch(() => undefined)
    if (child != null) {
      child.unref()
      if (child.pid != null) {
        try {
          opts.onSpawn?.({ pid: child.pid, kill: (signal = 'SIGTERM') => child.kill(signal) })
        } catch (err) {
          exited.catch(() => {})
          child.kill('SIGTERM')
          throw err
        }
      }
    }
  } finally {
    closeSync(logFD)
  }

  const abandon = new AbortController()
  const waitDeadline: Deadline = {
    remaining: () => deadline.remaining(),
    timedOut: () => deadline.timedOut(),
    signal: AbortSignal.any([deadline.signal, abandon.signal]),
  }

  try {
    await Promise.race([waitForSocket(socketPath, { deadline: waitDeadline }), exited])
  } finally {
    abandon.abort()
    exited.catch(() => {})
  }
}
