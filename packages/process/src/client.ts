import type { Socket } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@enkaku/client'
import type {
  ClientMessage,
  ClientTransportOf,
  ProtocolDefinition,
  ServerMessage,
} from '@enkaku/protocol'
import { connectSocket, SocketTransport } from '@enkaku/socket'
import { getSocketPath } from '@tejika/env'

import { ProcessErrors } from './error-registry.js'
import type { ConnectSocket } from './socket.js'

const RECONNECT_BASE_MS = 250
const RECONNECT_MAX_MS = 5000
const RECONNECT_STABLE_MS = 2000
const DEFAULT_CONNECT_TIMEOUT_MS = 5000

export type CreateDaemonClientOptions = {
  app: string
  socketPath?: string
  signal?: AbortSignal
  connectTimeoutMs?: number
  initialConnectTimeoutMs?: number
}

export type Backoff = {
  ceilingMs: number
  delayMs: number
}

export function nextBackoff(ceilingMs: number, random: () => number = Math.random): Backoff {
  const next = ceilingMs === 0 ? RECONNECT_BASE_MS : Math.min(ceilingMs * 2, RECONNECT_MAX_MS)
  return { ceilingMs: next, delayMs: random() * next }
}

export type ConnectWithTimeoutParams = {
  socketPath: string
  timeoutMs: number
  connect?: ConnectSocket
  signal?: AbortSignal
}

export async function connectWithTimeout({
  socketPath,
  timeoutMs,
  connect = connectSocket,
  signal,
}: ConnectWithTimeoutParams): Promise<Socket> {
  const expiry = new AbortController()
  const timer = setTimeout(() => {
    const message = `Timed out connecting to ${socketPath}`
    expiry.abort(ProcessErrors.create('DAEMON_CONNECT_TIMEOUT', { message }))
  }, timeoutMs)
  try {
    return await connect(socketPath, {
      timeoutMs: 0,
      signal: signal == null ? expiry.signal : AbortSignal.any([expiry.signal, signal]),
    })
  } finally {
    clearTimeout(timer)
  }
}

export type DaemonTransport<Protocol extends ProtocolDefinition> = {
  transport: ClientTransportOf<Protocol>
  handleTransportDisposed: () => ClientTransportOf<Protocol> | undefined
  handleTransportError: () => ClientTransportOf<Protocol> | undefined
  dispose: () => void
}

export async function createDaemonTransport<Protocol extends ProtocolDefinition>(
  opts: CreateDaemonClientOptions,
  connect: ConnectSocket = connectSocket,
): Promise<DaemonTransport<Protocol>> {
  const socketPath = opts.socketPath ?? getSocketPath(opts.app)
  const connectTimeoutMs = opts.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS
  const initialConnectTimeoutMs = opts.initialConnectTimeoutMs ?? connectTimeoutMs
  const firstSocket = await connectWithTimeout({
    socketPath,
    timeoutMs: initialConnectTimeoutMs,
    connect,
  })

  let ceilingMs = 0
  let delayMs = 0
  const shutdown = new AbortController()
  opts.signal?.addEventListener('abort', () => shutdown.abort(), { once: true })

  const firstTransport = new SocketTransport<ServerMessage, ClientMessage>({ socket: firstSocket })
  firstSocket.once('close', () => void firstTransport.dispose())

  let currentTransport: SocketTransport<ServerMessage, ClientMessage> = firstTransport

  const reconnectingTransport = (): SocketTransport<ServerMessage, ClientMessage> => {
    let self: SocketTransport<ServerMessage, ClientMessage>
    const source = async (): Promise<Socket> => {
      if (delayMs > 0) await delay(delayMs, undefined, { signal: shutdown.signal })
      const socket = await connectWithTimeout({
        socketPath,
        timeoutMs: connectTimeoutMs,
        connect,
        signal: shutdown.signal,
      })
      if (shutdown.signal.aborted) {
        socket.destroy()
        throw new Error('daemon client disposed')
      }
      const stable = setTimeout(() => {
        ceilingMs = 0
        delayMs = 0
      }, RECONNECT_STABLE_MS)
      stable.unref()
      socket.once('close', () => {
        clearTimeout(stable)
        void self.dispose()
      })
      return socket
    }
    self = new SocketTransport<ServerMessage, ClientMessage>({ socket: source })
    return self
  }

  const nextTransport = (): ClientTransportOf<Protocol> | undefined => {
    if (shutdown.signal.aborted) return undefined
    ;({ ceilingMs, delayMs } = nextBackoff(ceilingMs))
    const transport = reconnectingTransport()
    currentTransport = transport
    return transport as unknown as ClientTransportOf<Protocol>
  }

  return {
    transport: firstTransport as unknown as ClientTransportOf<Protocol>,
    handleTransportDisposed: nextTransport,
    handleTransportError: nextTransport,
    dispose: () => {
      shutdown.abort()
      void currentTransport.dispose()
    },
  }
}

export async function createDaemonClient<Protocol extends ProtocolDefinition>(
  opts: CreateDaemonClientOptions,
  connect?: ConnectSocket,
): Promise<Client<Protocol>> {
  const { transport, handleTransportDisposed, handleTransportError, dispose } =
    await createDaemonTransport<Protocol>(opts, connect)

  const client = new Client<Protocol>({ transport, handleTransportDisposed, handleTransportError })
  client.events.on('disposing', () => dispose())
  return client
}
