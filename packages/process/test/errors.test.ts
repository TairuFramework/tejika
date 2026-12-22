import { describe, expect, test } from 'vitest'

import { DaemonAlreadyRunningError, DaemonBootError } from '../src/errors.js'

describe('daemon error classes', () => {
  test('narrows the union of daemon errors', () => {
    const errors: Array<DaemonAlreadyRunningError | DaemonBootError> = [
      new DaemonAlreadyRunningError(7, '/tmp/app.sock'),
      new DaemonBootError('boom', { logPath: '/tmp/daemon.log' }),
    ]
    for (const err of errors) {
      expect(err).not.toHaveProperty('cause')
      if (err instanceof DaemonAlreadyRunningError) expect(err.pid).toBe(7)
      else expect(err.logPath).toBe('/tmp/daemon.log')
    }
  })
})

describe('DaemonAlreadyRunningError', () => {
  test('carries the pid, socket path, and a stable code', () => {
    const err = new DaemonAlreadyRunningError(4321, '/tmp/app.sock')
    expect(err).toBeInstanceOf(Error)
    expect(err.code).toBe('TJ06')
    expect(err.reason).toBe('DAEMON_ALREADY_RUNNING')
    expect(err.pid).toBe(4321)
    expect(err.socketPath).toBe('/tmp/app.sock')
    expect(err.message).toContain('4321')
    expect(err.name).toBe('DaemonAlreadyRunningError')
  })

  test('carries no pid when the running daemon cannot be named', () => {
    const err = new DaemonAlreadyRunningError(undefined, '/tmp/app.sock')
    expect(err.pid).toBeUndefined()
    expect(err.message).not.toContain('-1')
    expect(err.message).toContain('unknown pid')
    expect(err.socketPath).toBe('/tmp/app.sock')
  })
})

describe('DaemonBootError', () => {
  test('carries the log path and preserves the cause', () => {
    const cause = new Error('exit 1')
    const err = new DaemonBootError('daemon exited during boot', {
      logPath: '/tmp/daemon.log',
      cause,
    })
    expect(err.code).toBe('TJ01')
    expect(err.reason).toBe('DAEMON_BOOT_FAILED')
    expect(err.logPath).toBe('/tmp/daemon.log')
    expect(err.cause).toBe(cause)
    expect(err.message).toContain('/tmp/daemon.log')
    expect(err.name).toBe('DaemonBootError')
  })
})
