import { Spinner } from '@inkjs/ui'
import { Box, Text, type TextProps } from 'ink'

export type StatusLineProps = {
  label: string
  icon?: string
  color?: TextProps['color']
  busy?: boolean
}

export function StatusLine({ label, icon, color, busy }: StatusLineProps) {
  return (
    <Box>
      {busy ? <Spinner /> : null}
      {busy ? <Text> </Text> : null}
      {icon != null ? <Text color={color}>{icon} </Text> : null}
      <Text color={color}>{label}</Text>
    </Box>
  )
}
