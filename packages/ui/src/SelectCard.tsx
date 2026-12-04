import { Select } from '@inkjs/ui'
import { Box, Text, type TextProps, useInput } from 'ink'

export type SelectItem<T = string> = { label: string; value: T }

export type SelectCardProps<T = string> = {
  title?: string
  items: Array<SelectItem<T>>
  onSelect: (value: T) => void
  onCancel?: () => void
  emptyMessage?: string
  isActive?: boolean
  titleColor?: TextProps['color']
  borderColor?: TextProps['color']
}

export function SelectCard<T = string>({
  title,
  items,
  onSelect,
  onCancel,
  emptyMessage,
  isActive = true,
  titleColor = 'cyan',
  borderColor = 'cyan',
}: SelectCardProps<T>) {
  useInput(
    (_input, key) => {
      if (key.escape) onCancel?.()
    },
    { isActive: isActive && onCancel != null },
  )

  const options = items.map((item, index) => ({ label: item.label, value: String(index) }))

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={borderColor}>
      {title != null ? <Text color={titleColor}>{title}</Text> : null}
      {items.length === 0 ? (
        <Text dimColor>{emptyMessage ?? 'no items'}</Text>
      ) : (
        <Select
          isDisabled={!isActive}
          options={options}
          onChange={(value) => {
            const item = items[Number(value)]
            if (item != null) onSelect(item.value)
          }}
        />
      )}
      {onCancel != null ? <Text dimColor>[esc] cancel</Text> : null}
    </Box>
  )
}
