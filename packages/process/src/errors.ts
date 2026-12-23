import { CodedError } from '@sozai/error'

import { ProcessErrors } from './error-registry.js'

export class DaemonAlreadyRunningError extends CodedError {
  #pid?: number
  #socketPath: string

  constructor(pid: number | undefined, socketPath: string) {
    const message =
      pid == null
        ? `daemon already running (unknown pid, socket ${socketPath})`
        : `daemon already running (pid ${pid}, socket ${socketPath})`
    super(ProcessErrors.params('DAEMON_ALREADY_RUNNING', { message }))
    this.name = 'DaemonAlreadyRunningError'
    this.#pid = pid
    this.#socketPath = socketPath
  }

  get pid(): number | undefined {
    return this.#pid
  }

  get socketPath(): string {
    return this.#socketPath
  }
}

export class DaemonBootError extends CodedError {
  #logPath: string

  constructor(message: string, details: { logPath: string; cause?: unknown }) {
    const { logPath, ...options } = details
    super(
      ProcessErrors.params('DAEMON_BOOT_FAILED', {
        ...options,
        message: `${message} — see ${logPath}`,
      }),
    )
    this.name = 'DaemonBootError'
    this.#logPath = logPath
  }

  get logPath(): string {
    return this.#logPath
  }
}
