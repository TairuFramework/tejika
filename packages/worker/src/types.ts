export type WorkerRequest = string | number | boolean | bigint | object

export type WorkerPoolParams<Reply> = {
  entry: () => string | URL
  isReply: (value: unknown) => value is Reply
  maxWorkers: number
  heapMB: number
  startTimeoutMS: number
}

export type WorkerCall<Request extends WorkerRequest> = { request: Request; timeoutMS: number }
export type WorkerRun<Request extends WorkerRequest, Reply> = {
  call(params: WorkerCall<Request>): Promise<Reply>
}
export type RunWorkerParams<Request extends WorkerRequest, Reply, Result> = {
  use: (run: WorkerRun<Request, Reply>) => Promise<Result>
  signal?: AbortSignal
}
export type WorkerPool<Request extends WorkerRequest, Reply> = {
  run<Result>(params: RunWorkerParams<Request, Reply, Result>): Promise<Result>
}

export type ServeWorkerParams<Request extends WorkerRequest, Reply> = {
  isRequest: (value: unknown) => value is Request
  answer: (request: Request) => Exclude<Reply, PromiseLike<unknown>>
  timeoutMS: (request: Request) => number
}
