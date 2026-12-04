import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'

export type DaemonState = {
  pid: number
  socketPath: string
  startedAt: number
  ready: boolean
}

function isDaemonState(value: unknown): value is DaemonState {
  if (typeof value !== 'object' || value === null) return false
  const state = value as Record<string, unknown>
  return (
    typeof state.pid === 'number' &&
    Number.isInteger(state.pid) &&
    state.pid > 0 &&
    typeof state.socketPath === 'string' &&
    typeof state.startedAt === 'number' &&
    typeof state.ready === 'boolean'
  )
}

export function readDaemonState(path: string): DaemonState | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return isDaemonState(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function writeDaemonState(path: string, state: DaemonState): void {
  const tmpPath = `${path}.tmp`
  writeFileSync(tmpPath, JSON.stringify(state), { encoding: 'utf8', flag: 'w', mode: 0o600 })
  try {
    renameSync(tmpPath, path)
  } catch (err) {
    rmSync(tmpPath, { force: true })
    throw err
  }
}

export function removeDaemonState(path: string): void {
  rmSync(path, { force: true })
}

export function getLockPathFor(pidPath: string): string {
  return `${pidPath}.lock`
}
