/** @jsxImportSource react */
import { memo } from "react"
import { Box, Text } from "ink"
import type { Toast } from "./types.js"
import { useColors } from "./theme-context.js"

export const ToastContainer = memo(function ToastContainer({ toasts }: { toasts: Toast[] }) {
  const c = useColors()
  if (toasts.length === 0) return null
  const latest = toasts[toasts.length - 1]
  const fg = latest.variant ? c[latest.variant] : c.text.muted
  return (
    <Box paddingX={1}>
      <Text color={fg}>{latest.text}</Text>
    </Box>
  )
})
