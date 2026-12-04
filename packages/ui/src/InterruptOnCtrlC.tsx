import { useInput } from 'ink'
import type { ReactNode } from 'react'

export type InterruptOnCtrlCProps = {
  onInterrupt?: () => void
  children?: ReactNode
}

export function InterruptOnCtrlC({
  onInterrupt = () => {
    process.kill(process.pid, 'SIGINT')
  },
  children,
}: InterruptOnCtrlCProps) {
  useInput((input, key) => {
    if (key.ctrl && input === 'c') onInterrupt()
  })
  return children
}
