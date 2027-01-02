import { fork } from 'node:child_process'
import { getEventListeners, once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate, setTimeout as sleep } from 'node:timers/promises'
import { defer } from '@sozai/async'
import { afterEach, beforeEach, expect, expectTypeOf, test, vi } from 'vitest'

import { type ServeWorkerParams, WORKER_TIMED_OUT_EXIT_CODE } from '../src/child.js'
import { createWorkerPool, WorkerErrors, type WorkerRun } from '../src/index.js'

type Request = { action: string; marker?: string; signal?: string; timeoutMS?: number }
type Run = WorkerRun<Request, string>
const SYSTEM_VARIABLES: ReadonlySet<string> = new Set(
  process.platform === 'win32'
    ? [
        'HOMEDRIVE',
        'HOMEPATH',
        'LOGONSERVER',
        'PATH',
        'SYSTEMDRIVE',
        'SYSTEMROOT',
        'TEMP',
        'USERDOMAIN',
        'USERNAME',
        'USERPROFILE',
        'WINDIR',
      ]
    : ['__CF_USER_TEXT_ENCODING'],
)
const entry = (name: string) => new URL(`./entries/${name}.mjs`, import.meta.url)

function pool(name = 'worker', startTimeoutMS = 3000) {
  return createWorkerPool<Request, string>({
    entry: () => entry(name),
    maxWorkers: 1,
    heapMB: 64,
    startTimeoutMS,
    isReply: (value): value is string => typeof value === 'string',
  })
}

function pid(run: Run) {
  return run.call({ request: { action: 'pid' }, timeoutMS: 1000 }).then(Number)
}

async function waitForPID(): Promise<number> {
  return vi.waitUntil(
    async () => {
      if (!existsSync(marker)) return undefined
      const id = Number(await readFile(marker, 'utf8'))
      return Number.isInteger(id) && id > 0 ? id : undefined
    },
    { timeout: 3000 },
  )
}

function alive(id: number) {
  try {
    process.kill(id, 0)
    return true
  } catch {
    return false
  }
}

function failed(error: unknown) {
  return WorkerErrors.isDirect(error, 'WORKER_FAILED')
}

let folder: string
let marker: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'tejika-worker-'))
  marker = join(folder, 'started')
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(folder, { force: true, recursive: true })
})

test('starts lazily and holds one place for all calls until the process ends', async () => {
  const workers = pool()
  let id = 0
  const first = workers.run({
    use: async (run) => {
      id = await pid(run)
      expect(await pid(run)).toBe(id)
      expect(alive(id)).toBe(true)
    },
  })
  const next = workers.run({
    use: async (run) => {
      expect(id).toBeGreaterThan(0)
      expect(alive(id)).toBe(false)
      return pid(run)
    },
  })
  await first
  expect(alive(await next)).toBe(false)
  const { signal } = new AbortController()
  await expect(pool('missing').run({ use: async () => 42, signal })).resolves.toBe(42)
  expect(getEventListeners(signal, 'abort')).toEqual([])
})

test('the third run waits for one of two places', async () => {
  const workers = createWorkerPool<Request, string>({
    entry: () => entry('worker'),
    maxWorkers: 2,
    heapMB: 64,
    startTimeoutMS: 3000,
    isReply: (value): value is string => typeof value === 'string',
  })
  const ready = defer<void>()
  const gate = defer<void>()
  const ids = new Set<number>()
  async function hold(run: Run) {
    ids.add(await pid(run))
    if (ids.size === 2) ready.resolve()
    await gate.promise
  }
  const first = workers.run({ use: hold })
  const second = workers.run({ use: hold })
  const use = vi.fn(pid)
  const third = workers.run({ use })
  try {
    await ready.promise
    expect(use).not.toHaveBeenCalled()
    expect([...ids].every(alive)).toBe(true)
  } finally {
    gate.resolve()
    await Promise.all([first, second, third])
  }
  expect(use).toHaveBeenCalledOnce()
  expect([...ids].some(alive)).toBe(false)
})

test.each(['before', 'waiting', 'handover', 'during'])(
  'abort %s leaves the place usable and removes listeners',
  async (when) => {
    const workers = pool()
    const controller = new AbortController()
    const { signal } = controller
    const reason = new Error('stop')
    const gate = defer<void>()
    const holder = workers.run({ use: () => gate.promise })
    if (when === 'before') controller.abort(reason)
    const use = vi.fn((run: Run) =>
      run.call({ request: { action: 'loop', marker }, timeoutMS: 2000 }),
    )
    const result = workers.run({ use, signal })
    const stopped = expect(result).rejects.toBe(reason)
    if (when === 'waiting') controller.abort(reason)
    gate.resolve()
    await holder
    const id = when === 'during' ? await waitForPID() : undefined
    controller.abort(reason)
    await stopped
    if (id !== undefined) {
      expect(alive(id)).toBe(false)
    } else {
      expect(use).not.toHaveBeenCalled()
    }
    expect(getEventListeners(signal, 'abort')).toEqual([])
    const next = new AbortController()
    await workers.run({ use: pid, signal: next.signal })
    expect(getEventListeners(next.signal, 'abort')).toEqual([])
  },
)

test('a deadline stops work before it can write again and leaves the parent responsive', async () => {
  const { signal } = new AbortController()
  let ticks = 0
  const timer = setInterval(() => ticks++, 5)
  try {
    await pool().run({
      signal,
      use: async (run) => {
        await pid(run)
        ticks = 0
        await expect(
          run.call({ request: { action: 'late', marker }, timeoutMS: 700 }),
        ).rejects.toMatchObject({ reason: 'WORKER_TIMED_OUT' })
        expect(ticks).toBeGreaterThan(3)
      },
    })
  } finally {
    clearInterval(timer)
  }
  const id = await waitForPID()
  expect(alive(id)).toBe(false)
  await sleep(1300)
  expect(await readFile(marker, 'utf8')).toBe(String(id))
  expect(getEventListeners(signal, 'abort')).toEqual([])
})

test('a run that fails to start exposes no entry path', async () => {
  const workers = createWorkerPool<Request, string>({
    entry: () => {
      throw new Error('private path')
    },
    isReply: (value): value is string => typeof value === 'string',
    maxWorkers: 1,
    heapMB: 64,
    startTimeoutMS: 3000,
  })
  const result = workers.run({ use: pid })
  await expect(result).rejects.toMatchObject({ message: 'WORKER_FAILED' })
  await expect(result).rejects.not.toHaveProperty('cause')
})

test('the first failure is returned by every later call', async () => {
  await pool().run({
    use: async (run) => {
      const error = await run
        .call({ request: { action: 'crash' }, timeoutMS: 1000 })
        .catch((reason: unknown) => reason)
      expect(error).toMatchObject({ reason: 'WORKER_CRASHED' })
      await expect(pid(run)).rejects.toBe(error)
    },
  })
})

test.skipIf(process.platform === 'win32').each(['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGKILL'])(
  'classifies %s after ready',
  async (signal) => {
    const result = pool().run({
      use: (run) => run.call({ request: { action: 'kill', signal }, timeoutMS: 1000 }),
    })
    await expect(result).rejects.toMatchObject({
      reason: signal === 'SIGKILL' ? 'WORKER_CRASHED' : 'WORKER_FAILED',
    })
  },
)

test('startup has its own deadline and receives no early requests', async () => {
  await expect(
    pool('slow').run({ use: (run) => run.call({ request: { action: 'echo' }, timeoutMS: 1000 }) }),
  ).resolves.toBe('0')
  await expect(pool('never-ready', 150).run({ use: pid })).rejects.toSatisfy(failed)
})

test.each(['invalid', 'duplicate', 'unknown', 'unexpected', 'disconnect'])(
  'rejects %s without exposing data',
  async (action) => {
    const result = pool('broken').run({
      use: async (run) => {
        await run.call({ request: { action, marker }, timeoutMS: 1000 })
        if (action === 'disconnect') {
          await vi.waitUntil(() => existsSync(marker), { timeout: 3000 })
          await setImmediate()
          await setImmediate()
        } else {
          await sleep(100)
        }
        return pid(run)
      },
    })
    await expect(result).rejects.toSatisfy(failed)
    await expect(result).rejects.not.toHaveProperty('cause')
  },
)

test('does not inherit environment variables or Node options', async () => {
  vi.stubEnv('TEJIKA_WORKER_TEST', 'hidden')
  vi.stubEnv('NODE_OPTIONS', '--no-deprecation')
  const text = await pool().run({
    use: (run) => run.call({ request: { action: 'environment' }, timeoutMS: 1000 }),
  })
  const report = JSON.parse(text)
  const inherited = report.env.filter((key: string) => !SYSTEM_VARIABLES.has(key.toUpperCase()))
  expect(inherited).toEqual([])
  expect(report.execArgv).toEqual(['--max-old-space-size=64'])
})

test.each(['disconnect', 'unknown', 'loop'])('child exit code after %s', async (action) => {
  const child = fork(entry('worker'), {
    execArgv: [],
    env: {},
    timeout: 3000,
    killSignal: 'SIGKILL',
  })
  const ended = once(child, 'exit')
  expect((await once(child, 'message'))[0]).toEqual({ kind: 'ready' })
  if (action === 'disconnect') child.disconnect()
  else child.send(action === 'unknown' ? {} : { action, marker, timeoutMS: 100 })
  const code = action === 'disconnect' ? 0 : action === 'unknown' ? 1 : WORKER_TIMED_OUT_EXIT_CODE
  expect(await ended).toEqual([code, null])
})

test('a loop that never yields ends when its parent dies', async () => {
  const parent = fork(entry('parent'), { execArgv: [], timeout: 4000, killSignal: 'SIGKILL' })
  parent.send(marker)
  const id = await waitForPID()
  expect(alive(id)).toBe(true)
  parent.kill('SIGKILL')
  await vi.waitUntil(() => !alive(id), { timeout: 3000 })
})

const limits = {
  entry: () => entry('worker'),
  maxWorkers: 1,
  heapMB: 64,
  startTimeoutMS: 3000,
  isReply: (value: unknown): value is string => typeof value === 'string',
}

test('a throwing reply guard fails without exposing its error', async () => {
  const workers = createWorkerPool<Request, string>({
    ...limits,
    isReply: (_value): _value is string => {
      throw new Error('private reply')
    },
  })
  const result = workers.run({ use: pid })
  await expect(result).rejects.toMatchObject({ message: 'WORKER_FAILED' })
  await expect(result).rejects.not.toHaveProperty('cause')
})

test.each(['maxWorkers', 'heapMB', 'startTimeoutMS'])('rejects invalid %s', (key) => {
  for (const value of [0, -1, 0.5, Number.POSITIVE_INFINITY, Number.NaN]) {
    expect(() => createWorkerPool({ ...limits, [key]: value })).toThrow(RangeError)
  }
})

test('rejects startup timer overflow', () => {
  expect(() => pool('worker', 2 ** 31)).toThrow(RangeError)
  expect(() => pool('worker', 2 ** 31 - 1)).not.toThrow()
})

test('rejects invalid call limits before resolving the entry', async () => {
  const resolve = vi.fn(limits.entry)
  const workers = createWorkerPool<Request, string>({ ...limits, entry: resolve })
  for (const timeoutMS of [0, -1, 0.5, Number.POSITIVE_INFINITY, Number.NaN, 2 ** 31]) {
    await expect(
      workers.run({ use: (run) => run.call({ request: { action: 'pid' }, timeoutMS }) }),
    ).rejects.toThrow(RangeError)
  }
  expect(resolve).not.toHaveBeenCalled()
})

test.each([0, 0.5, 2 ** 31 - 500])('child rejects an invalid deadline of %s', async (timeoutMS) => {
  const child = fork(entry('worker'), {
    execArgv: [],
    env: {},
    silent: true,
    timeout: 3000,
    killSignal: 'SIGKILL',
  })
  const ended = once(child, 'exit')
  await once(child, 'message')
  child.once('message', () => child.disconnect())
  child.send({ action: 'pid', timeoutMS })
  expect(await ended).toEqual([1, null])
})

test('answers are synchronous', () => {
  expectTypeOf<ServeWorkerParams<string, Promise<string>>['answer']>().returns.toBeNever()
})

test('parallel calls fail the whole run', async () => {
  await pool().run({
    use: async (run) => {
      const first = pid(run)
      const second = pid(run)
      await Promise.all([
        expect(first).rejects.toSatisfy(failed),
        expect(second).rejects.toSatisfy(failed),
      ])
      await expect(pid(run)).rejects.toSatisfy(failed)
    },
  })
})

test('a call after a run ends fails', async () => {
  const ended = await pool().run({ use: async (run) => run })
  await expect(pid(ended)).rejects.toSatisfy(failed)
})

test('a missing entry fails without its path', async () => {
  await expect(pool('missing').run({ use: pid })).rejects.toMatchObject({
    message: 'WORKER_FAILED',
  })
})

test('a thrown answer fails without its message', async () => {
  const result = pool().run({
    use: (run) => run.call({ request: { action: 'throw' }, timeoutMS: 3000 }),
  })
  await expect(result).rejects.toMatchObject({ message: 'WORKER_FAILED' })
  await expect(result).rejects.not.toHaveProperty('cause')
})

test('exhausting the child heap reports a crash', async () => {
  const workers = createWorkerPool<Request, string>({ ...limits, heapMB: 32 })
  const result = workers.run({
    use: (run) => run.call({ request: { action: 'exhaust', timeoutMS: 8000 }, timeoutMS: 8000 }),
  })
  await expect(result).rejects.toMatchObject({ reason: 'WORKER_CRASHED' })
}, 15000)
