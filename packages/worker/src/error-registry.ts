import { defineErrors } from '@sozai/error'

export const WorkerErrors = defineErrors('TJ', {
  WORKER_FAILED: 'internal',
  WORKER_CRASHED: 'internal',
  WORKER_TIMED_OUT: 'unavailable',
})

export function createWorkerFailure(): Error {
  return WorkerErrors.create('WORKER_FAILED')
}
