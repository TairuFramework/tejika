import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { getDaemonStatus, stopDaemon } from '@tejika/process'
import { expect, test } from 'vitest'

import { waitForDaemonStopped } from '../src/daemon.js'
import { poll } from '../src/poll.js'
import { createTestProfile } from '../src/profile.js'
import { runCLI } from '../src/run.js'

const ensureClientEntry = fileURLToPath(new URL('./fixtures/ensure-client.js', import.meta.url))
const ensureCrashEntry = fileURLToPath(new URL('./fixtures/ensure-crash.js', import.meta.url))
const persistentClientEntry = fileURLToPath(
  new URL('./fixtures/persistent-client.js', import.meta.url),
)

test('two separate processes cold-start the same daemon concurrently, both get a working client', {
  timeout: 60_000,
}, async () => {
  const App = 'tejika-e2e'
  await using profile = createTestProfile(App, {
    onDispose: async ({ dir }) => {
      const pidPath = join(dir, `${App}.pid`)
      await stopDaemon({ app: App, pidPath }).catch(() => {})
      await waitForDaemonStopped({ pidPath, timeoutMs: 3_000 })
    },
  })
  const pidPath = join(profile.dir, `${App}.pid`)

  const [a, b] = await Promise.all([
    runCLI([ensureClientEntry], { env: profile.env }),
    runCLI([ensureClientEntry], { env: profile.env }),
  ])

  for (const result of [a, b]) {
    expect(result.stdout).toContain('ENSURE_CLIENT_OK')
    expect(result.code).toBe(0)
  }

  const status = await getDaemonStatus({ app: App, pidPath })
  expect(status.state).toBe('running')
})

test('a boot crash fails fast and does not pin the process alive', {
  timeout: 25_000,
}, async () => {
  const App = 'tejika-e2e-crash'
  await using profile = createTestProfile(App, {
    onDispose: async ({ dir }) => {
      const pidPath = join(dir, `${App}.pid`)
      await stopDaemon({ app: App, pidPath }).catch(() => {})
    },
  })

  const started = Date.now()
  const result = await runCLI([ensureCrashEntry], { env: profile.env })
  const elapsed = Date.now() - started

  expect(result.stdout).toContain('caught DaemonBootError')
  expect(result.stdout).toContain('logPath=')
  expect(result.stdout).not.toContain('logPath=none')
  expect(result.stdout).not.toContain('unexpectedly resolved')
  expect(elapsed).toBeLessThan(5_000)
})

async function waitForLine(
  lines: Array<string>,
  predicate: (line: string) => boolean,
  timeoutMs: number,
): Promise<string> {
  const line = await poll(() => lines.find(predicate), { timeoutMs, intervalMs: 100 })
  if (line == null) {
    throw new Error(`no matching line within ${timeoutMs}ms (seen: ${JSON.stringify(lines)})`)
  }
  return line
}

test('a client survives its daemon being SIGKILLed and revived by a fresh process', {
  timeout: 90_000,
}, async () => {
  const App = 'tejika-e2e'
  await using profile = createTestProfile(App, {
    onDispose: async ({ dir }) => {
      const pidPath = join(dir, `${App}.pid`)
      await stopDaemon({ app: App, pidPath }).catch(() => {})
    },
  })
  const pidPath = join(profile.dir, `${App}.pid`)

  const client = spawn('node', [persistentClientEntry], { env: profile.env })
  const lines: Array<string> = []
  createInterface({ input: client.stdout }).on('line', (line) => lines.push(line))

  try {
    await waitForLine(lines, (line) => line === 'READY', 20_000)

    client.stdin.write('ping\n')
    await waitForLine(lines, (line) => line.startsWith('PONG:'), 20_000)
    expect(lines.at(-1)).toBe('PONG:pong')

    const { pid } = JSON.parse(readFileSync(pidPath, 'utf8')) as { pid: number }
    process.kill(pid, 'SIGKILL')
    await waitForDaemonStopped({ pidPath, timeoutMs: 5_000 })

    const revive = await runCLI([ensureClientEntry], { env: profile.env })
    expect(revive.stdout).toContain('ENSURE_CLIENT_OK')
    expect(revive.code).toBe(0)

    lines.length = 0
    client.stdin.write('ping\n')
    await waitForLine(lines, (line) => line.startsWith('PONG:'), 25_000)
    expect(lines.at(-1)).toBe('PONG:pong')
  } finally {
    if (client.exitCode == null) client.kill('SIGKILL')
  }
})
