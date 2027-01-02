import { setTimeout } from 'node:timers/promises'
import { serveWorker } from '@tejika/worker/child'

let early = 0
function count() {
  early++
}
process.on('message', count)
await setTimeout(1300)
process.off('message', count)
serveWorker({ isRequest: () => true, timeoutMS: () => 1000, answer: () => String(early) })
