export const WORKER_TIMED_OUT_EXIT_CODE = 75

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
