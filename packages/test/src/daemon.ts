import { getDaemonStatus } from '@tejika/process'

import { poll } from './poll.js'

export type WaitForDaemonOptions = {
  pidPath: string
  timeoutMs?: number
  intervalMs?: number
}

export async function waitForDaemonRunning(options: WaitForDaemonOptions): Promise<number> {
  const { pidPath, timeoutMs = 5_000, intervalMs = 100 } = options
  const pid = await poll(
    async () => {
      const status = await getDaemonStatus({ app: '', pidPath })
      return status.state === 'running' ? status.pid : undefined
    },
    { timeoutMs, intervalMs },
  )
  if (pid == null) {
    throw new Error(`daemon did not report running within ${timeoutMs}ms (pidfile: ${pidPath})`)
  }
  return pid
}

export async function waitForDaemonStopped(options: WaitForDaemonOptions): Promise<void> {
  const { pidPath, timeoutMs = 5_000, intervalMs = 100 } = options
  await poll(
    async () => {
      const status = await getDaemonStatus({ app: '', pidPath })
      return status.state === 'not-running' || status.state === 'stale'
    },
    { timeoutMs, intervalMs },
  )
}
