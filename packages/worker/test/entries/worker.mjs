import { writeFileSync } from 'node:fs'
import { serveWorker } from '@tejika/worker/child'

serveWorker({
  isRequest: (request) => typeof request?.action === 'string',
  timeoutMS: (request) => request.timeoutMS ?? 1000,
  answer({ action, marker, signal }) {
    switch (action) {
      case 'exhaust': {
        const retained = []
        for (;;) retained.push(new Array(100000).fill(retained.length))
      }
      case 'throw':
        throw new Error('private answer')
      case 'loop':
        writeFileSync(marker, String(process.pid))
        for (;;) {}
      case 'late':
        writeFileSync(marker, String(process.pid))
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1200)
        writeFileSync(marker, 'late')
        break
      case 'environment':
        return JSON.stringify({ env: Object.keys(process.env), execArgv: process.execArgv })
      case 'kill':
        process.kill(process.pid, signal)
        break
      case 'crash':
        return process.exit(134)
    }
    return String(process.pid)
  },
})
