/** @jsxImportSource react */
import { useMemo } from "react"
import { Text } from "ink"
import { PickerDialog } from "./dialog-picker.js"
import { THEMES, findTheme, type Theme } from "./theme.js"

export function ThemeDialog({ current, onSelect, onCancel }: {
  current: Theme
  onSelect: (theme: Theme) => void
  onCancel: () => void
}) {
  const options = useMemo(() => THEMES.map(theme => {
    const c = theme.colors
    return {
      id: theme.id,
      label: theme.label,
      meta: `${theme.id === current.id ? "(current) · " : ""}${theme.description} · ${theme.appearance}`,
      preview: (
        <Text backgroundColor={theme.previewBackground}>
          <Text color={c.accent} bold>{" Aa "}</Text>
          {[c.accentSoft, c.success, c.warning, c.error].map(color =>
            <Text key={color} color={color}>■</Text>
          )}
          <Text> </Text>
        </Text>
      ),
    }
  }), [current.id])

  return <PickerDialog title="Terminal theme" options={options}
    initialIndex={THEMES.findIndex(theme => theme.id === current.id)} onCancel={onCancel}
    onSelect={id => {
      const theme = findTheme(id)
      if (theme) onSelect(theme)
    }} />
}
