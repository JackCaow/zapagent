import { readFileSync } from "node:fs"
import { writeFileAtomic } from "../utils/secure-write.js"
import { DEFAULT_THEME, findTheme, type Theme, type ThemeId } from "./theme.js"

export function loadThemePreference(path: string): Theme {
  try {
    return findTheme(JSON.parse(readFileSync(path, "utf8"))?.theme) ?? DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function saveThemePreference(path: string, theme: ThemeId): void {
  writeFileAtomic(path, JSON.stringify({ theme }, null, 2) + "\n")
}
