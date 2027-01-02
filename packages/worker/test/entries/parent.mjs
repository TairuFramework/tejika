import { createWorkerPool } from '@tejika/worker'

const pool = createWorkerPool({
  entry: () => new URL('./worker.mjs', import.meta.url),
  isReply: (reply) => typeof reply === 'string',
  maxWorkers: 1,
  heapMB: 64,
  startTimeoutMS: 3000,
})
process.once('message', (marker) => {
  pool
    .run({
      use: (run) =>
        run.call({ request: { action: 'loop', marker, timeoutMS: 400 }, timeoutMS: 3000 }),
    })
    .catch(() => {})
})
