import { type ChildProcess, spawn } from 'node:child_process'

export type RunCLIOptions = {
  command?: string
  env?: Record<string, string | undefined>
  cwd?: string
  input?: string
  signal?: AbortSignal
  timeoutMs?: number
}

export type SpawnCLIOptions = RunCLIOptions

export type CLIResult = { stdout: string; stderr: string; code: number | null }

export type SpawnedCLI = {
  child: ChildProcess
  stdout: () => string
  stderr: () => string
  done: Promise<CLIResult>
}

export class CLITimeoutError extends Error {
  #stdout: string
  #stderr: string

  constructor(command: string, args: Array<string>, timeoutMs: number, output: CLIResult) {
    super(
      `${[command, ...args].join(' ')} timed out after ${timeoutMs}ms\n` +
        `--- stdout ---\n${output.stdout}\n--- stderr ---\n${output.stderr}`,
    )
    this.name = 'CLITimeoutError'
    this.#stdout = output.stdout
    this.#stderr = output.stderr
  }

  get stdout(): string {
    return this.#stdout
  }

  get stderr(): string {
    return this.#stderr
  }
}

export function spawnCLI(args: Array<string>, options: SpawnCLIOptions = {}): SpawnedCLI {
  const command = options.command ?? 'node'
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    signal: options.signal,
  })
  let stdout = ''
  let stderr = ''
  child.stdout?.on('data', (data: Buffer) => {
    stdout += data.toString()
  })
  child.stderr?.on('data', (data: Buffer) => {
    stderr += data.toString()
  })
  const done = new Promise<CLIResult>((resolve, reject) => {
    let timer: NodeJS.Timeout | undefined
    if (options.timeoutMs != null) {
      const timeoutMs = options.timeoutMs
      timer = setTimeout(() => {
        child.kill('SIGKILL')
        reject(new CLITimeoutError(command, args, timeoutMs, { stdout, stderr, code: null }))
      }, timeoutMs)
    }
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ stdout, stderr: stderr + err.message, code: null })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ stdout, stderr, code })
    })
  })
  done.catch(() => {})
  if (options.input != null) {
    child.stdin?.on('error', () => {})
    child.stdin?.end(options.input)
  }
  return { child, stdout: () => stdout, stderr: () => stderr, done }
}

export function runCLI(args: Array<string>, options: RunCLIOptions = {}): Promise<CLIResult> {
  return spawnCLI(args, options).done
}
