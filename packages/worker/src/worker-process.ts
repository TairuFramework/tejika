import { type ChildProcess, fork } from 'node:child_process'
import { type Deferred, defer } from '@sozai/async'

import { createWorkerFailure, WorkerErrors } from './error-registry.js'
import { isRecord, WORKER_TIMED_OUT_EXIT_CODE } from './messages.js'
import type { WorkerCall, WorkerPoolParams, WorkerRequest } from './types.js'

const OUTSIDE_SIGNALS: ReadonlySet<NodeJS.Signals> = new Set(['SIGINT', 'SIGTERM', 'SIGHUP'])

type PendingCall<Reply> = { reply: Deferred<Reply>; timer: NodeJS.Timeout }

type ProcessExit = { code: number | null; signal: NodeJS.Signals | null }

function startProcess(entry: string | URL, heapMB: number): ChildProcess {
  return fork(entry, [], {
    execPath: process.execPath,
    execArgv: [`--max-old-space-size=${heapMB}`],
    env: process.versions.electron === undefined ? {} : { ELECTRON_RUN_AS_NODE: '1' },
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
}

export class WorkerProcess<Request extends WorkerRequest, Reply> {
  #isReply: WorkerPoolParams<Reply>['isReply']
  #child: ChildProcess
  #ended = defer<void>()
  #failure: { reason: unknown } | undefined
  #isReady = false
  #started = defer<void>()
  #startTimer: NodeJS.Timeout
  #pending: PendingCall<Reply> | undefined

  constructor(params: WorkerPoolParams<Reply>) {
    this.#isReply = params.isReply
    const child = startProcess(params.entry(), params.heapMB)
    this.#child = child
    this.#started.promise.catch(() => {})
    this.#startTimer = setTimeout(() => {
      void this.stop(createWorkerFailure())
    }, params.startTimeoutMS)
    child.on('message', (message: unknown) => this.#receive(message))
    child.on('exit', (code, signal) => {
      this.#ended.resolve()
      this.#fail(this.#explainExit({ code, signal }))
    })
    child.on('error', () => {
      if (child.pid === undefined) {
        this.#ended.resolve()
      }
      void this.stop(createWorkerFailure())
    })
  }

  async call(params: WorkerCall<Request>): Promise<Reply> {
    const { request, timeoutMS } = params
    await this.#started.promise
    if (this.#failure !== undefined) {
      throw this.#failure.reason
    }
    if (this.#pending !== undefined || request == null || typeof request === 'symbol') {
      throw createWorkerFailure()
    }
    const reply = defer<Reply>()
    const timer = setTimeout(() => {
      void this.stop(WorkerErrors.create('WORKER_TIMED_OUT'))
    }, timeoutMS)
    this.#pending = { reply, timer }
    try {
      this.#child.send(request, (error) => {
        if (error !== null) {
          void this.stop(createWorkerFailure())
        }
      })
    } catch {
      void this.stop(createWorkerFailure())
    }
    return reply.promise
  }

  stop(reason: unknown): Promise<void> {
    this.#fail(reason)
    this.#child.kill('SIGKILL')
    return this.#ended.promise
  }

  #settle(): PendingCall<Reply> | undefined {
    const pending = this.#pending
    this.#pending = undefined
    clearTimeout(pending?.timer)
    return pending
  }

  #fail(reason: unknown): void {
    this.#failure ??= { reason }
    clearTimeout(this.#startTimer)
    this.#started.reject(this.#failure.reason)
    this.#settle()?.reply.reject(this.#failure.reason)
  }

  #receive(message: unknown): void {
    if (this.#failure !== undefined) {
      return
    }
    if (isRecord(message)) {
      if (message.kind === 'ready' && !this.#isReady) {
        this.#isReady = true
        clearTimeout(this.#startTimer)
        this.#started.resolve()
        return
      }
      try {
        if (
          message.kind === 'reply' &&
          this.#pending &&
          'reply' in message &&
          this.#isReply(message.reply)
        ) {
          this.#settle()?.reply.resolve(message.reply)
          return
        }
      } catch {
        void this.stop(createWorkerFailure())
        return
      }
    }
    void this.stop(createWorkerFailure())
  }

  #explainExit({ code, signal }: ProcessExit): Error {
    if (code === WORKER_TIMED_OUT_EXIT_CODE) {
      return WorkerErrors.create('WORKER_TIMED_OUT')
    }
    const isCrash = signal === null ? code !== null && code > 128 : !OUTSIDE_SIGNALS.has(signal)
    return this.#isReady && isCrash ? WorkerErrors.create('WORKER_CRASHED') : createWorkerFailure()
  }
}
