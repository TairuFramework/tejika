import { Box, type TextProps } from 'ink'
import type { ReactNode } from 'react'

export type FooterProps = {
  children: ReactNode
  borderColor?: TextProps['color']
}

export function Footer({ children, borderColor = 'gray' }: FooterProps) {
  return (
    <Box flexDirection="column" borderStyle="single" borderColor={borderColor} paddingX={1}>
      {children}
    </Box>
  )
}
