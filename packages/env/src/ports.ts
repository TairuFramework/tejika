import getAvailablePort from 'get-port'

import { appEnvVar, getAppEnvVar } from './env-var.js'

const MIN_PORT = 1
const MAX_PORT = 65535

function invalidPort(value: string | number, label?: string): Error {
  return new Error(
    label == null
      ? `Invalid port number: "${value}"`
      : `${label} is not a valid port number: "${value}"`,
  )
}

export function parsePort(value: string, label?: string): number {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw invalidPort(value, label)
  }
  return assertPort(Number(trimmed), label, value)
}

function assertPort(port: number, label?: string, raw: string | number = port): number {
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw invalidPort(raw, label)
  }
  return port
}

export type GetPortOptions = {
  default?: number
  host?: string
}

export async function getPort(app: string, opts: GetPortOptions = {}): Promise<number> {
  if (opts.default != null) {
    assertPort(opts.default)
  }
  const override = getAppEnvVar(app, 'PORT')
  if (override != null) {
    return parsePort(override, appEnvVar(app, 'PORT'))
  }
  return getAvailablePort({ port: opts.default, host: opts.host })
}

export function resolvePort(app: string, defaultPort: number): number {
  assertPort(defaultPort)
  const override = getAppEnvVar(app, 'PORT')
  if (override != null) {
    return parsePort(override, appEnvVar(app, 'PORT'))
  }
  return defaultPort
}
