import { setTimeout as delay } from 'node:timers/promises'
import { type IPty, spawn } from 'node-pty'
import stripAnsi from 'strip-ansi'

import { poll } from './poll.js'

export type PTYDriverOptions = {
  command?: string
  args: Array<string>
  cwd?: string
  env?: Record<string, string>
  cols?: number
  rows?: number
  name?: string
}

export type PTYExit = { exitCode: number; signal?: number }

const ESC = '\u001b'
const ETX = '\u0003'

function interactiveEnv(): Record<string, string> {
  const env = { ...process.env } as Record<string, string>
  delete env.CI
  return env
}

export class PTYDriver implements Disposable {
  #pty: IPty
  #buf = ''
  #exit: PTYExit | null = null

  constructor(options: PTYDriverOptions) {
    this.#pty = spawn(options.command ?? process.execPath, options.args, {
      name: options.name ?? 'xterm-color',
      cols: options.cols ?? 100,
      rows: options.rows ?? 30,
      cwd: options.cwd,
      env: options.env ?? interactiveEnv(),
    })
    this.#pty.onData((data) => {
      this.#buf += data
    })
    this.#pty.onExit((exit) => {
      this.#exit = exit
    })
  }

  screen(): string {
    return stripAnsi(this.#buf).replace(/\r/g, '')
  }

  mark(): number {
    return this.#buf.length
  }

  screenSince(since: number): string {
    return stripAnsi(this.#buf.slice(since)).replace(/\r/g, '')
  }

  screenAfterLast(marker: string): string {
    const full = this.screen()
    const at = full.lastIndexOf(marker)
    return at === -1 ? '' : full.slice(at)
  }

  async waitFor(text: string, timeoutMs = 15_000): Promise<boolean> {
    return (await poll(() => this.screen().includes(text), { timeoutMs })) ?? false
  }

  async waitForSince(text: string, since: number, timeoutMs = 15_000): Promise<boolean> {
    return (await poll(() => this.screenSince(since).includes(text), { timeoutMs })) ?? false
  }

  async waitForAfterLast(marker: string, text: string, timeoutMs = 15_000): Promise<boolean> {
    return (await poll(() => this.screenAfterLast(marker).includes(text), { timeoutMs })) ?? false
  }

  async waitForExit(timeoutMs = 8_000): Promise<PTYExit | null> {
    return (await poll(() => this.#exit, { timeoutMs })) ?? null
  }

  write(data: string): void {
    this.#pty.write(data)
  }

  async type(text: string, cps = 50): Promise<void> {
    for (const char of text) {
      this.#pty.write(char)
      await delay(1000 / cps)
    }
  }

  enter(): void {
    this.#pty.write('\r')
  }

  esc(): void {
    this.#pty.write(ESC)
  }

  tab(): void {
    this.#pty.write('\t')
  }

  up(): void {
    this.#pty.write(`${ESC}[A`)
  }

  down(): void {
    this.#pty.write(`${ESC}[B`)
  }

  right(): void {
    this.#pty.write(`${ESC}[C`)
  }

  left(): void {
    this.#pty.write(`${ESC}[D`)
  }

  ctrlC(): void {
    this.#pty.write(ETX)
  }

  kill(): void {
    try {
      this.#pty.write(ETX)
      this.#pty.kill()
    } catch {}
  }

  [Symbol.dispose](): void {
    this.kill()
  }
}
