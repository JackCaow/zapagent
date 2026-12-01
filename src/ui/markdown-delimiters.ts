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
