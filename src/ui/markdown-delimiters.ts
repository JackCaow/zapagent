const fenceOpening = /^```(\S*)$/

export function markdownFenceOpening(trimmed: string): string | undefined {
  return fenceOpening.exec(trimmed)?.[1]
}

export function isMarkdownFenceClose(trimmed: string): boolean {
  return trimmed === "```"
}

export type MathBlockClose = "$$" | "\\]"

export function markdownMathClose(trimmed: string): MathBlockClose | undefined {
  if (trimmed.startsWith("$$")) return "$$"
  if (trimmed.startsWith("\\[")) return "\\]"
}

export function isMarkdownRule(trimmed: string): boolean {
  return /^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)
}

export function isMarkdownStandaloneLine(line: string, trimmed: string): boolean {
  return /^(#{1,6}\s|>\s?|\s*[-*+]\s+|\s*\d+\.\s+)/.test(line) || isMarkdownRule(trimmed)
}

export type TableAlign = "left" | "right" | "center" | "default"

export function splitTableRow(line: string): string[] {
  let value = line.trim()
  if (value.startsWith("|")) value = value.slice(1)
  if (value.endsWith("|")) value = value.slice(0, -1)
  return value.split("|").map(cell => cell.trim())
}

export function looksLikeTableRow(line: string): boolean {
  if (!line.includes("|")) return false
  const trimmed = line.trim()
  const firstCell = trimmed.startsWith("|") ? 1 : 0
  const separator = trimmed.indexOf("|", firstCell)
  const end = trimmed.endsWith("|") ? trimmed.length - 1 : trimmed.length
  return separator >= 0 && separator < end
}

export function parseAlignRow(line: string): TableAlign[] | null {
  if (!looksLikeTableRow(line)) return null
  const aligns: TableAlign[] = []
  for (const cell of splitTableRow(line)) {
    if (!/^:?-{3,}:?$/.test(cell)) return null
    const left = cell.startsWith(":")
    const right = cell.endsWith(":")
    aligns.push(left && right ? "center" : right ? "right" : left ? "left" : "default")
  }
  return aligns
}
