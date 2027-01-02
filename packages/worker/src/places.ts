import { defer, onAbort } from '@sozai/async'

export type Places = { take(signal?: AbortSignal): Promise<void>; free(): void }

export function createPlaces(count: number): Places {
  const waiting = new Set<() => void>()
  let available = count

  return {
    async take(signal) {
      signal?.throwIfAborted()
      if (available > 0) {
        available--
        return
      }
      const { promise, resolve, reject } = defer<void>()
      waiting.add(resolve)
      const unsubscribe = onAbort(signal, () => {
        if (waiting.delete(resolve)) {
          reject(signal?.reason)
        }
      })
      await promise.finally(unsubscribe)
    },
    free() {
      const [next] = waiting
      if (next === undefined) {
        available++
      } else {
        waiting.delete(next)
        next()
      }
    },
  }
}
