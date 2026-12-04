import { fileURLToPath } from 'node:url'

import { spawnDaemon } from '../../src/spawn.js'

const [socketPath, pidPath, logPath] = process.argv.slice(2) as [string, string, string]
const entry = fileURLToPath(new URL('./crash-entry.ts', import.meta.url))

const started = Date.now()
try {
  await spawnDaemon({
    app: 'tejika-test',
    entry,
    socketPath,
    pidPath,
    logPath,
    env: { NODE_OPTIONS: '--import tsx' },
    timeoutMs: 15_000,
  })
  console.log('unexpectedly resolved')
} catch (err) {
  console.log(`caught ${(err as Error).name} after ${Date.now() - started}ms`)
}
