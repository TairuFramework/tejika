export class DaemonAlreadyRunningError extends Error {
  #code = 'DAEMON_ALREADY_RUNNING' as const
  #pid?: number
  #socketPath: string

  constructor(pid: number | undefined, socketPath: string) {
    super(
      pid == null
        ? `daemon already running (unknown pid, socket ${socketPath})`
        : `daemon already running (pid ${pid}, socket ${socketPath})`,
    )
    this.name = 'DaemonAlreadyRunningError'
    this.#pid = pid
    this.#socketPath = socketPath
  }

  get code(): 'DAEMON_ALREADY_RUNNING' {
    return this.#code
  }

  get pid(): number | undefined {
    return this.#pid
  }

  get socketPath(): string {
    return this.#socketPath
  }
}

export class DaemonBootError extends Error {
  #code = 'DAEMON_BOOT_FAILED' as const
  #logPath: string

  constructor(message: string, details: { logPath: string; cause?: unknown }) {
    super(`${message} — see ${details.logPath}`, { cause: details.cause })
    this.name = 'DaemonBootError'
    this.#logPath = details.logPath
  }

  get code(): 'DAEMON_BOOT_FAILED' {
    return this.#code
  }

  get logPath(): string {
    return this.#logPath
  }
}
