import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { createServer, type Server as NetServer, type Socket } from 'node:net'
import { dirname, resolve } from 'node:path'
import type {
  ClientMessage,
  ProtocolDefinition,
  ServerMessage,
  ServerTransportOf,
} from '@enkaku/protocol'
import type { Server } from '@enkaku/server'
import { SocketTransport } from '@enkaku/socket'
import { acquireFileLock, type FileLock } from '@sozai/lock'
import { getPIDPath, getSocketPath, isNamedPipe } from '@tejika/env'

import { DaemonAlreadyRunningError } from './errors.js'
import { isSocketLive, safeRemove } from './socket.js'
import {
  type DaemonState,
  getLockPathFor,
  readDaemonState,
  removeDaemonState,
  writeDaemonState,
} from './state.js'
import { classifyState } from './status.js'

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5_000
const DEFAULT_LOCK_TIMEOUT_MS = 10_000

export type RunDaemonOptions<Protocol extends ProtocolDefinition> = {
  app: string
  socketPath?: string
  pidPath?: string
  lockPath?: string
  lockTimeoutMs?: number
  beforeBind?: () => void | Promise<void>
  serve: (transport: ServerTransportOf<Protocol>) => Server<Protocol>
  createTransport?: (socket: Socket) => ServerTransportOf<Protocol>
  onShutdown?: () => Promise<void>
  handleSignals?: boolean
  shutdownTimeoutMs?: number
  signal?: AbortSignal
  onError?: (err: unknown) => void
}

export type DaemonHandle = {
  pid: number
  socketPath: string
  pidPath: string
  close(): Promise<void>
}

async function withTimeout(work: Promise<void>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`onShutdown timed out after ${timeoutMs}ms`)),
      timeoutMs,
    )
  })
  try {
    await Promise.race([work, timeout])
  } finally {
    if (timer != null) clearTimeout(timer)
  }
}

async function closeServer(server: NetServer, connections: Set<Socket>): Promise<void> {
  const closed = new Promise<void>((resolve, reject) => {
    server.close((err) => (err == null ? resolve() : reject(err)))
  })
  for (const socket of connections) socket.destroy()
  connections.clear()
  await closed
}

const stateOwners = new Map<string, symbol>()

type CleanUpParams = {
  lockPath: string
  pidPath: string
  ownerKey: string
  socketPath: string
  owner: symbol
}

async function cleanUp({
  lockPath,
  pidPath,
  ownerKey,
  socketPath,
  owner,
}: CleanUpParams): Promise<void> {
  let lock: FileLock | null = null
  try {
    lock = await acquireFileLock(lockPath, { timeout: 0 })
  } catch {}
  try {
    if (stateOwners.get(ownerKey) === owner && readDaemonState(pidPath)?.pid === process.pid) {
      safeRemove(socketPath)
      removeDaemonState(pidPath)
    }
  } finally {
    if (stateOwners.get(ownerKey) === owner) stateOwners.delete(ownerKey)
    lock?.release()
  }
}

export async function runDaemon<Protocol extends ProtocolDefinition>(
  opts: RunDaemonOptions<Protocol>,
): Promise<DaemonHandle> {
  const socketPath = opts.socketPath ?? getSocketPath(opts.app)
  const pidPath = opts.pidPath ?? getPIDPath(opts.app)
  const ownerKey = resolve(pidPath)
  const lockPath = opts.lockPath ?? getLockPathFor(pidPath)
  const shutdownTimeoutMs = opts.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS
  const handleSignals = opts.handleSignals !== false

  if (opts.signal?.aborted === true) throw opts.signal.reason

  const socketOnDisk = !isNamedPipe(socketPath)

  if (socketOnDisk) mkdirSync(dirname(socketPath), { recursive: true, mode: 0o700 })
  mkdirSync(dirname(pidPath), { recursive: true, mode: 0o700 })

  const lock = await acquireFileLock(lockPath, {
    timeout: opts.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS,
    signal: opts.signal,
  })

  const connections = new Set<Socket>()
  const server = createServer((socket) => {
    connections.add(socket)
    socket.once('close', () => connections.delete(socket))
    try {
      const transport =
        opts.createTransport?.(socket) ??
        (new SocketTransport<ClientMessage, ServerMessage>({
          socket,
        }) as unknown as ServerTransportOf<Protocol>)
      const handler = opts.serve(transport)
      socket.once('close', () => void handler.dispose())
    } catch (err) {
      opts.onError?.(err)
      socket.destroy()
    }
  })

  const owner = Symbol('daemon-owner')
  let claimedState = false
  try {
    const status = await classifyState(readDaemonState(pidPath))
    if (status.state === 'running' || status.state === 'running-not-owned') {
      throw new DaemonAlreadyRunningError(status.pid, socketPath)
    }

    if (!socketOnDisk || existsSync(socketPath)) {
      if (await isSocketLive(socketPath)) {
        throw new DaemonAlreadyRunningError(undefined, socketPath)
      }
      if (socketOnDisk) safeRemove(socketPath)
    }

    await opts.beforeBind?.()

    const claimed: DaemonState = {
      pid: process.pid,
      socketPath,
      startedAt: Date.now(),
      ready: false,
    }
    writeDaemonState(pidPath, claimed)
    claimedState = true
    stateOwners.set(ownerKey, owner)

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(socketPath, () => {
        if (socketOnDisk) chmodSync(socketPath, 0o600)
        resolve()
      })
    })

    writeDaemonState(pidPath, { ...claimed, ready: true })
  } catch (err) {
    server.close(() => {})
    if (claimedState) removeDaemonState(pidPath)
    if (stateOwners.get(ownerKey) === owner) stateOwners.delete(ownerKey)
    throw err
  } finally {
    lock.release()
  }

  server.removeAllListeners('error')
  server.on('error', (err) => opts.onError?.(err))

  let closing: Promise<void> | undefined

  const onSignal = (): void => {
    void close().then(
      () => process.exit(0),
      (err) => {
        console.error(err)
        process.exit(1)
      },
    )
  }

  const onAbort = (): void => {
    void close().catch((err: unknown) => opts.onError?.(err))
  }

  const close = async (): Promise<void> => {
    if (closing != null) return await closing
    closing = (async (): Promise<void> => {
      if (handleSignals) {
        process.off('SIGTERM', onSignal)
        process.off('SIGINT', onSignal)
      }
      opts.signal?.removeEventListener('abort', onAbort)
      try {
        await closeServer(server, connections)
        if (opts.onShutdown != null) await withTimeout(opts.onShutdown(), shutdownTimeoutMs)
      } finally {
        await cleanUp({ lockPath, pidPath, ownerKey, socketPath, owner })
      }
    })()
    return await closing
  }

  if (handleSignals) {
    process.once('SIGTERM', onSignal)
    process.once('SIGINT', onSignal)
  }
  opts.signal?.addEventListener('abort', onAbort, { once: true })

  return { pid: process.pid, socketPath, pidPath, close }
}
