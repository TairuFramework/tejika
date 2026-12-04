import { Box, Text, type TextProps, useInput } from 'ink'
import { useRef } from 'react'

import { KeyHints } from './KeyHints.js'

export type ConfirmCardProps = {
  message: string
  onConfirm: () => void | Promise<void>
  onCancel: () => void | Promise<void>
  isActive?: boolean
  color?: TextProps['color']
  borderColor?: TextProps['color']
}

export function ConfirmCard({
  message,
  onConfirm,
  onCancel,
  isActive = true,
  color = 'yellow',
  borderColor = 'yellow',
}: ConfirmCardProps) {
  const fired = useRef(false)
  const run = (callback: () => void | Promise<void>) => {
    if (fired.current) return
    fired.current = true
    try {
      const result = callback()
      if (result != null && typeof (result as Promise<void>).then === 'function') {
        void (result as Promise<void>).catch(() => {})
      }
    } catch {}
  }

  useInput(
    (input, key) => {
      if (key.escape) {
        run(onCancel)
        return
      }
      const ch = input.toLowerCase()
      if (ch === 'y' || key.return) run(onConfirm)
      else if (ch === 'n') run(onCancel)
    },
    { isActive },
  )

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={borderColor}>
      <Text color={color}>{message}</Text>
      <KeyHints
        hints={[
          { keys: 'y / enter', label: 'confirm' },
          { keys: 'n / esc', label: 'cancel' },
        ]}
      />
    </Box>
  )
}
