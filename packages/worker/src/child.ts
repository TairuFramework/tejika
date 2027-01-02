import { runInNewContext } from 'node:vm'

import { checkTimeout } from './limits.js'
import { isRecord, WORKER_TIMED_OUT_EXIT_CODE } from './messages.js'
import type { ServeWorkerParams, WorkerRequest } from './types.js'

export { WORKER_TIMED_OUT_EXIT_CODE }

const PARENT_STOPS_FIRST_MS = 500

export type { ServeWorkerParams } from './types.js'

export function serveWorker<Request extends WorkerRequest, Reply>(
  params: ServeWorkerParams<Request, Reply>,
): void {
  process.on('disconnect', () => process.exit(0))
  process.on('message', (request: unknown) => {
    if (!params.isRequest(request)) {
      process.exit(1)
    }
    const timeoutMS = params.timeoutMS(request)
    checkTimeout(timeoutMS, PARENT_STOPS_FIRST_MS)
    const timeout = timeoutMS + PARENT_STOPS_FIRST_MS
    const run = () => process.send?.({ kind: 'reply', reply: params.answer(request) })
    try {
      runInNewContext('run()', { run }, { timeout })
    } catch (error) {
      if (isRecord(error) && error.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
        process.exit(WORKER_TIMED_OUT_EXIT_CODE)
      }
      throw error
    }
  })
  process.send?.({ kind: 'ready' })
}
