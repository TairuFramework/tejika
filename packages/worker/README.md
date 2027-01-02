# @tejika/worker

Run synchronous work in a short-lived Node child process. Use it when a calculation
could block the event loop or exhaust the parent's heap. This is **not a security boundary**.
The child can still read files and use the network.

## Parent

```ts
import { createWorkerPool } from '@tejika/worker'

const pool = createWorkerPool<string, number>({
  entry: () => new URL('./count.js', import.meta.url),
  isReply: (value): value is number => typeof value === 'number',
  maxWorkers: 4,
  heapMB: 64,
  startTimeoutMS: 3000,
})

const count = await pool.run({
  use: (run) => run.call({ request: 'hello', timeoutMS: 250 }),
})
```

A run waits for one place and starts a fresh process on its first call.
Await each call before making the next one. Calls in a run share the child.
Parallel calls end the run with `WORKER_FAILED`. Avoid awaiting another
`run` on the same pool inside `use`. If all places are held by runs waiting
for another place, they can wait forever.

When `use` returns or throws, the pool stops the process and waits for it to
exit before giving the place back. An optional `signal` on `run` cancels a
wait or call with the signal's reason. A bundled app passes its own child
entry path through `entry`.

Use positive integers for `maxWorkers` and `heapMB`. Startup and call
timeouts must be whole milliseconds from 1 to 2,147,483,647. The pool
throws a `RangeError` for invalid settings. An invalid call timeout rejects
with a `RangeError` before starting a child.

`heapMB` sets V8's old-space limit. Total process memory can be higher.
The child receives no parent environment or Node options, except for
`ELECTRON_RUN_AS_NODE=1` under Electron. On Windows, the system variables that
every process needs, such as `PATH`, `TEMP` and `USERPROFILE`, are still passed on.
Standard streams are ignored.
Requests travel directly over Node IPC with advanced serialization.

## Child

Compile this entry as `count.js`.

```ts
import { serveWorker } from '@tejika/worker/child'

serveWorker<string, number>({
  isRequest: (value): value is string => typeof value === 'string',
  answer: (text) => Array.from(text).length,
  timeoutMS: () => 250,
})
```

Keep `answer` synchronous. Return expected errors as part of the reply.
If `answer` throws, the parent receives `WORKER_FAILED` without the
exception message. The child timeout must be a positive integer of at
most 2,147,483,147 ms to leave room for the 500 ms grace period.

The child sends `{ kind: 'ready' }` and wraps
each answer in `{ kind: 'reply', reply }`. The parent allows `startTimeoutMS`
for readiness before starting the first call's timer. It kills the child
at the call deadline. Give the child the same deadline so it can stop
itself 500 ms later with `WORKER_TIMED_OUT_EXIT_CODE` (75) if its parent
dies during a loop. It exits with 0 on disconnect and 1 for an unknown request.

The parent exports `WorkerErrors`. A deadline gives `WORKER_TIMED_OUT`.
After readiness, an exit code above 128 or a signal other than SIGINT,
SIGTERM or SIGHUP gives `WORKER_CRASHED`. Startup, protocol and other
process failures give `WORKER_FAILED`. Later calls in the same run reject
with the first failure.
