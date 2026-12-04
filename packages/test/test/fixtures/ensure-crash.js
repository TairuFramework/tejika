import { fileURLToPath } from 'node:url'
import { ensureDaemon } from '@tejika/process'

const APP = 'tejika-e2e-crash'
const entry = fileURLToPath(new URL('./crash-entry.js', import.meta.url))

try {
  await ensureDaemon({ app: APP, entry, timeoutMs: 15_000 })
  console.log('ENSURE_CRASH_RESULT: unexpectedly resolved')
} catch (err) {
  const name = err?.name ? err.name : 'Error'
  const logPath = err?.logPath ? err.logPath : 'none'
  console.log(`ENSURE_CRASH_RESULT: caught ${name} logPath=${logPath}`)
}
