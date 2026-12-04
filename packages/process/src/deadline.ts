export type Deadline = {
  remaining(): number
  timedOut(): boolean
  signal: AbortSignal
}

export function createDeadline(timeoutMs?: number, signal?: AbortSignal): Deadline {
  const timeout = timeoutMs != null ? AbortSignal.timeout(timeoutMs) : null
  const signals: Array<AbortSignal> = []
  if (signal != null) signals.push(signal)
  if (timeout != null) signals.push(timeout)

  const combined = AbortSignal.any(signals)
  const end = timeoutMs == null ? Number.POSITIVE_INFINITY : Date.now() + timeoutMs

  const remaining = (): number =>
    end === Number.POSITIVE_INFINITY ? Number.POSITIVE_INFINITY : Math.max(0, end - Date.now())

  return {
    remaining,
    timedOut: (): boolean => (timeout?.aborted ?? false) || remaining() === 0,
    signal: combined,
  }
}
