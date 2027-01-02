import { onAbort } from '@sozai/async'

import { createWorkerFailure } from './error-registry.js'
import { checkLimit, checkTimeout } from './limits.js'
import { createPlaces } from './places.js'
import type { WorkerCall, WorkerPool, WorkerPoolParams, WorkerRequest } from './types.js'
import { WorkerProcess } from './worker-process.js'

export { WorkerErrors } from './error-registry.js'
export type {
  RunWorkerParams,
  WorkerCall,
  WorkerPool,
  WorkerPoolParams,
  WorkerRequest,
  WorkerRun,
} from './types.js'

export function createWorkerPool<Request extends WorkerRequest, Reply>(
  params: WorkerPoolParams<Reply>,
): WorkerPool<Request, Reply> {
  checkLimit(params.maxWorkers, 'maxWorkers')
  checkLimit(params.heapMB, 'heapMB')
  checkTimeout(params.startTimeoutMS)
  const places = createPlaces(params.maxWorkers)
  return {
    async run({ use, signal }) {
      await places.take(signal)
      let worker: WorkerProcess<Request, Reply> | undefined
      let failure: { reason: unknown } | undefined
      function fail(reason: unknown): unknown {
        failure ??= { reason }
        void worker?.stop(failure.reason)
        return failure.reason
      }
      const unsubscribe = onAbort(signal, () => fail(signal?.reason))
      async function call(input: WorkerCall<Request>): Promise<Reply> {
        if (failure !== undefined) {
          throw failure.reason
        }
        try {
          checkTimeout(input.timeoutMS)
        } catch (error) {
          throw fail(error)
        }
        try {
          worker ??= new WorkerProcess(params)
        } catch {
          // biome-ignore lint/style/useErrorCause: the cause can hold a path on this device
          throw fail(createWorkerFailure())
        }
        try {
          return await worker.call(input)
        } catch (error) {
          throw fail(error)
        }
      }
      try {
        signal?.throwIfAborted()
        return await use({ call })
      } finally {
        unsubscribe()
        failure ??= { reason: createWorkerFailure() }
        await worker?.stop(failure.reason)
        places.free()
      }
    },
  }
}
