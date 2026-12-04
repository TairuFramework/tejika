import { Box, Text, type TextProps } from 'ink'
import type { ReactNode } from 'react'

export type IconLineProps = {
  icon: string
  color?: TextProps['color']
  dim?: boolean
  children: ReactNode
}

export function IconLine({ icon, color, dim, children }: IconLineProps) {
  return (
    <Box>
      <Box flexShrink={0} width={2}>
        <Text color={color} dimColor={dim}>
          {icon}
        </Text>
      </Box>
      <Box flexGrow={1}>
        <Text dimColor={dim}>{children}</Text>
      </Box>
    </Box>
  )
}
