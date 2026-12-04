import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { ensureDaemon } from '@tejika/process'

const APP = 'tejika-e2e'
const entry = fileURLToPath(new URL('./daemon-entry.js', import.meta.url))

const client = await ensureDaemon({ app: APP, entry, timeoutMs: 20_000 })
console.log('READY')

const rl = createInterface({ input: process.stdin })
for await (const line of rl) {
  if (line.trim() !== 'ping') continue
  const deadline = Date.now() + 20_000
  let result
  while (Date.now() < deadline) {
    try {
      result = await client.request('ping')
      if (result === 'pong') break
    } catch {}
    await delay(200)
  }
  console.log(result === 'pong' ? 'PONG:pong' : 'PONG:timeout')
}
