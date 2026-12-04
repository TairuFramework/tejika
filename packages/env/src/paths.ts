import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import envPaths from 'env-paths'

import { appEnvVar, getAppEnvVar } from './env-var.js'

function assertNoSeparator(value: string, label: string): void {
  if (/[/\\]/.test(value) || value === '..') {
    throw new Error(`${label} must not contain a path separator or "..": "${value}"`)
  }
}

export function isNamedPipe(path: string): boolean {
  return /^\\\\[.?]\\pipe\\/i.test(path)
}

const SHORT_SUN_PATH = new Set(['darwin', 'freebsd', 'openbsd', 'netbsd', 'dragonfly'])
function assertSocketPathLength(app: string, path: string): void {
  const limit = SHORT_SUN_PATH.has(process.platform) ? 103 : 107
  const bytes = Buffer.byteLength(path)
  if (bytes > limit) {
    throw new Error(
      `socket path ${bytes} bytes exceeds ${process.platform} limit of ${limit}: ${path}. ` +
        `Set ${appEnvVar(app, 'SOCKET_PATH')} to a shorter path.`,
    )
  }
}

export function getDataDir(app: string): string {
  return getAppEnvVar(app, 'DATA_DIR') ?? envPaths(app, { suffix: '' }).data
}

export function getStateDir(app: string): string {
  return getAppEnvVar(app, 'STATE_DIR') ?? envPaths(app, { suffix: '' }).config
}

export function getLogDir(app: string): string {
  return getAppEnvVar(app, 'LOG_DIR') ?? envPaths(app, { suffix: '' }).log
}

export function getDatabasePath(app: string, name: string = app): string {
  assertNoSeparator(name, 'name')
  return getAppEnvVar(app, 'DATABASE_PATH') ?? join(getDataDir(app), `${name}.db`)
}

function namedPipeFor(base: string, anchor: string): string {
  const scope = createHash('sha256').update(resolve(anchor)).digest('hex').slice(0, 12)
  const path = `\\\\.\\pipe\\${base}-${scope}`
  if (path.length > 256) {
    throw new Error(
      `named pipe path ${path.length} characters exceeds the Windows limit of 256: ${path}. ` +
        'Use a shorter app or socket name.',
    )
  }
  return path
}

export function getSocketPath(app: string, name?: string): string {
  assertNoSeparator(app, 'app')
  if (name != null) {
    assertNoSeparator(name, 'name')
  }
  const override = getAppEnvVar(app, 'SOCKET_PATH')
  if (process.platform === 'win32') {
    if (override != null && name == null) {
      return override
    }
    const anchor =
      override != null
        ? join(dirname(override), `${name}.sock`)
        : join(getDataDir(app), name == null ? `${app}.sock` : `${name}.sock`)
    return namedPipeFor(name ?? app, anchor)
  }
  let path: string
  if (override != null) {
    path = name == null ? override : join(dirname(override), `${name}.sock`)
  } else {
    path = join(getDataDir(app), name == null ? `${app}.sock` : `${name}.sock`)
  }
  assertSocketPathLength(app, path)
  return path
}

export function getPIDPath(app: string): string {
  return getAppEnvVar(app, 'PID_PATH') ?? join(getStateDir(app), `${app}.pid`)
}

export function getLockPath(app: string): string {
  return `${getPIDPath(app)}.lock`
}
