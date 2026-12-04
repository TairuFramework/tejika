import { getPIDPath } from '@tejika/env'

import { probeSocket, type SocketProbe } from './socket.js'
import { type DaemonState, readDaemonState } from './state.js'

export type DaemonStatus =
  | { state: 'not-running' }
  | { state: 'stale'; pid: number }
  | { state: 'booting'; pid: number; socketPath: string }
  | { state: 'running'; pid: number; socketPath: string }
  | { state: 'running-not-owned'; pid: number; socketPath: string }

export type StatusDeps = {
  kill: (pid: number, signal: 0) => void
  probe: (socketPath: string) => Promise<SocketProbe>
}

const DEFAULT_DEPS: StatusDeps = {
  kill: (pid, signal) => {
    process.kill(pid, signal)
  },
  probe: probeSocket,
}

type Liveness = 'alive' | 'dead' | 'not-owned'

function checkLiveness(pid: number, kill: StatusDeps['kill']): Liveness {
  try {
    kill(pid, 0)
    return 'alive'
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM' ? 'not-owned' : 'dead'
  }
}

export async function classifyState(
  state: DaemonState | null,
  deps: StatusDeps = DEFAULT_DEPS,
): Promise<DaemonStatus> {
  if (state == null) return { state: 'not-running' }

  const liveness = checkLiveness(state.pid, deps.kill)
  if (liveness === 'dead') return { state: 'stale', pid: state.pid }
  if (liveness === 'not-owned') {
    return { state: 'running-not-owned', pid: state.pid, socketPath: state.socketPath }
  }

  if (!state.ready) {
    return { state: 'booting', pid: state.pid, socketPath: state.socketPath }
  }

  if ((await deps.probe(state.socketPath)) === 'dead') {
    return { state: 'stale', pid: state.pid }
  }
  return { state: 'running', pid: state.pid, socketPath: state.socketPath }
}

export async function getDaemonStatus(opts: {
  app: string
  pidPath?: string
}): Promise<DaemonStatus> {
  return await classifyState(readDaemonState(opts.pidPath ?? getPIDPath(opts.app)))
}
