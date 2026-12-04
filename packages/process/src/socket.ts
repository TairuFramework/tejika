import { rmSync } from 'node:fs'
import type { Socket } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { type ConnectSocketOptions, connectSocket } from '@enkaku/socket'
import { isNamedPipe } from '@tejika/env'

import { createDeadline, type Deadline } from './deadline.js'

export type ConnectSocket = (path: string, options?: ConnectSocketOptions) => Promise<Socket>

export type SocketProbe = 'live' | 'dead' | 'forbidden' | 'unknown'

const DEAD_CODES = new Set(['ECONNREFUSED', 'ENOENT', 'ENOTSOCK'])
const FORBIDDEN_CODES = new Set(['EACCES', 'EPERM'])

export function classifyConnectError(err: unknown): SocketProbe {
  const code = (err as NodeJS.ErrnoException).code ?? ''
  if (DEAD_CODES.has(code)) return 'dead'
  return FORBIDDEN_CODES.has(code) ? 'forbidden' : 'unknown'
}

export async function probeSocket(
  socketPath: string,
  connect: ConnectSocket = connectSocket,
  options?: ConnectSocketOptions,
): Promise<SocketProbe> {
  try {
    const socket = await connect(socketPath, options)
    socket.destroy()
    return 'live'
  } catch (err) {
    return classifyConnectError(err)
  }
}

export async function isSocketLive(
  socketPath: string,
  connect?: ConnectSocket,
  options?: ConnectSocketOptions,
): Promise<boolean> {
  return (await probeSocket(socketPath, connect, options)) !== 'dead'
}

export type WaitForSocketOptions = { deadline?: Deadline; interval?: number }

export async function waitForSocket(
  socketPath: string,
  options: WaitForSocketOptions = {},
): Promise<void> {
  const deadline = options.deadline ?? createDeadline(3000)
  const interval = options.interval ?? 50
  for (;;) {
    if (await isSocketLive(socketPath)) return
    if (deadline.timedOut()) throw new Error(`Timed out waiting for socket ${socketPath}`)
    try {
      await delay(Math.min(interval, deadline.remaining()), undefined, { signal: deadline.signal })
    } catch (err) {
      if (deadline.timedOut()) {
        throw new Error(`Timed out waiting for socket ${socketPath}`, { cause: err })
      }
      throw err
    }
  }
}

export function safeRemove(socketPath: string): void {
  if (isNamedPipe(socketPath)) return
  try {
    rmSync(socketPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
  }
}
