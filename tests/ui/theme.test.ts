import { expect, it } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { initHighlighter, tokenize } from "../../src/ui/highlight.js"
import { loadThemePreference, saveThemePreference } from "../../src/ui/theme-preference.js"
import { DEFAULT_THEME, THEMES } from "../../src/ui/theme.js"

it("loads a saved theme and falls back when the preference is missing or invalid", () => {
  const root = mkdtempSync(join(tmpdir(), "zap-theme-test-"))
  const path = join(root, "theme.json")
  try {
    expect(loadThemePreference(path)).toBe(DEFAULT_THEME)
    saveThemePreference(path, "fjord")
    expect(loadThemePreference(path).id).toBe("fjord")
    writeFileSync(path, '{"theme":"unknown"}')
    expect(loadThemePreference(path)).toBe(DEFAULT_THEME)
    writeFileSync(path, "{")
    expect(loadThemePreference(path)).toBe(DEFAULT_THEME)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

it("uses the selected theme for code tokens without reinitializing Shiki", async () => {
  await initHighlighter()
  const upstreamColors = {
    "github-dark-default": ["#ff7b72", "#a5d6ff"],
    "gruvbox-dark-hard": ["#fe8019", "#b8bb26"],
    "catppuccin-mocha": ["#cba6f7", "#a6e3a1"],
  } as const

  for (const theme of THEMES) {
    const [keyword, string] = "useBundledSyntax" in theme
      ? upstreamColors[theme.id]
      : [theme.colors.accent, theme.colors.warning]
    const tokens = tokenize('const model = "zap"', "ts", theme.id)?.flat()
    expect(tokens?.find(token => token.content === "const")?.color?.toLowerCase()).toBe(keyword)
    expect(tokens?.find(token => token.content.includes("zap"))?.color?.toLowerCase()).toBe(string)
  }
}, 15_000)
