import { setTimeout as delay } from 'node:timers/promises'
import type { Client } from '@enkaku/client'
import type { ProtocolDefinition } from '@enkaku/protocol'
import { getSocketPath } from '@tejika/env'

import { createDaemonClient } from './client.js'
import { createDeadline, type Deadline } from './deadline.js'
import { ProcessErrors } from './error-registry.js'
import { spawnDaemon } from './spawn.js'

const DEFAULT_TIMEOUT_MS = 10_000
const CONNECT_ATTEMPT_TIMEOUT_MS = 1000

export type EnsureDaemonOptions = {
  app: string
  entry: string
  args?: Array<string>
  socketPath?: string
  pidPath?: string
  logPath?: string
  env?: Record<string, string>
  timeoutMs?: number
  intervalMs?: number
  connectTimeoutMs?: number
  signal?: AbortSignal
}

const CONNECT_CODES = new Set(['ECONNREFUSED', 'ENOENT', 'ENOTSOCK', 'ETIMEDOUT'])

function isConnectError(err: unknown): boolean {
  return (
    ProcessErrors.isDirect(err, 'DAEMON_CONNECT_TIMEOUT') ||
    CONNECT_CODES.has((err as NodeJS.ErrnoException).code ?? '')
  )
}

export async function connectWithRetry<Protocol extends ProtocolDefinition>(
  opts: EnsureDaemonOptions,
  socketPath: string,
  deadline: Deadline,
): Promise<Client<Protocol>> {
  const intervalMs = opts.intervalMs ?? 50
  const connectTimeoutMs = opts.connectTimeoutMs ?? CONNECT_ATTEMPT_TIMEOUT_MS
  for (;;) {
    try {
      return await createDaemonClient<Protocol>({
        app: opts.app,
        socketPath,
        connectTimeoutMs,
        initialConnectTimeoutMs: Math.min(connectTimeoutMs, deadline.remaining()),
        signal: opts.signal,
      })
    } catch (err) {
      if (!isConnectError(err)) throw err
      if (deadline.timedOut()) {
        throw new Error(`ensureDaemon timed out connecting to ${socketPath} (budget exhausted)`, {
          cause: err,
        })
      }
      try {
        await delay(Math.min(intervalMs, deadline.remaining()), undefined, {
          signal: deadline.signal,
        })
      } catch (sleepErr) {
        if (deadline.timedOut()) {
          throw new Error(`ensureDaemon timed out connecting to ${socketPath} (budget exhausted)`, {
            cause: sleepErr,
          })
        }
        throw sleepErr
      }
    }
  }
}

export async function ensureDaemon<Protocol extends ProtocolDefinition>(
  opts: EnsureDaemonOptions,
): Promise<Client<Protocol>> {
  const socketPath = opts.socketPath ?? getSocketPath(opts.app)
  const deadline = createDeadline(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, opts.signal)
  const connectTimeoutMs = opts.connectTimeoutMs ?? CONNECT_ATTEMPT_TIMEOUT_MS

  try {
    return await createDaemonClient<Protocol>({
      app: opts.app,
      socketPath,
      connectTimeoutMs,
      initialConnectTimeoutMs: Math.min(connectTimeoutMs, deadline.remaining()),
      signal: opts.signal,
    })
  } catch (err) {
    if (!isConnectError(err)) throw err

    await spawnDaemon({
      app: opts.app,
      entry: opts.entry,
      args: opts.args,
      socketPath,
      pidPath: opts.pidPath,
      logPath: opts.logPath,
      env: opts.env,
      deadline,
    })
    return await connectWithRetry<Protocol>(opts, socketPath, deadline)
  }
}
