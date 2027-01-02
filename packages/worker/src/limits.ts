const MAX_TIMEOUT_MS = 2 ** 31 - 1

export function checkLimit(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer`)
  }
}

export function checkTimeout(timeoutMS: number, graceMS = 0): void {
  checkLimit(timeoutMS, 'Timeout')
  if (timeoutMS > MAX_TIMEOUT_MS - graceMS) {
    throw new RangeError('Timeout exceeds the timer limit')
  }
}
