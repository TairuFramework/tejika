import { fileURLToPath } from 'node:url'
import { ensureDaemon } from '@tejika/process'

const APP = 'tejika-e2e'
const entry = fileURLToPath(new URL('./daemon-entry.js', import.meta.url))

try {
  const client = await ensureDaemon({ app: APP, entry, timeoutMs: 20_000 })
  const result = await client.request('ping')
  await client.dispose()
  if (result !== 'pong') {
    console.log(`ENSURE_CLIENT_FAIL: unexpected response ${JSON.stringify(result)}`)
    process.exit(1)
  }
  console.log('ENSURE_CLIENT_OK')
  process.exit(0)
} catch (err) {
  const name = err?.name ? err.name : 'Error'
  const message = err?.message ? err.message : String(err)
  console.log(`ENSURE_CLIENT_FAIL: ${name}: ${message}`)
  process.exit(1)
}
