import type { BundledTheme } from "shiki"

// Foreground colors follow the selected palette. The terminal keeps its own
// background; previewBackground is used for palette samples and syntax defaults.
export interface ColorTokens {
  accent: string
  accentSoft: string
  text: {
    primary: string
    secondary: string
    muted: string
    faint: string
    ghost: string
  }
  border: {
    focus: string
    subtle: string
  }
  success: string
  warning: string
  error: string
  info: string
  maintenance: string
  diff: {
    added: string
    removed: string
    addedBackground: string
    removedBackground: string
  }
  syntax: {
    plain: string
    embedded: string
  }
}

interface ThemeDefinition {
  id: string
  label: string
  description: string
  appearance: "dark" | "light"
  previewBackground: string
  colors: ColorTokens
}

type ThemeRegistration = ThemeDefinition & (
  | { useBundledSyntax?: never }
  | { id: BundledTheme; useBundledSyntax: true }
)

export const THEMES = [
  {
    id: "tundra",
    label: "Tundra",
    description: "Moss green",
    appearance: "dark",
    previewBackground: "#15190e",
    colors: {
      accent: "#94b369",
      accentSoft: "#bcc8a5",
      text: { primary: "#f3f5ea", secondary: "#c8cdbc", muted: "#b3b9a5", faint: "#9aa090", ghost: "#80867a" },
      border: { focus: "#94b369", subtle: "#424638" },
      success: "#94b369", warning: "#dab74a", error: "#cc6651", info: "#b6c7b7", maintenance: "#91a4ff",
      diff: { added: "#8aa755", removed: "#d6715c", addedBackground: "#1a2415", removedBackground: "#2a1715" },
      syntax: { plain: "#e5e8db", embedded: "#b1c896" },
    },
  },
  {
    id: "fjord",
    label: "Fjord",
    description: "Glacier blue",
    appearance: "dark",
    previewBackground: "#111b27",
    colors: {
      accent: "#78c8f1",
      accentSoft: "#a4dcef",
      text: { primary: "#eff6fc", secondary: "#c7d9e9", muted: "#a8bed3", faint: "#91a9c1", ghost: "#8097b0" },
      border: { focus: "#78c8f1", subtle: "#395269" },
      success: "#85d7ac", warning: "#f2ce83", error: "#ff9a9a", info: "#9edbdc", maintenance: "#c4b5fd",
      diff: { added: "#85d7ac", removed: "#ff9a9a", addedBackground: "#132b2a", removedBackground: "#33232d" },
      syntax: { plain: "#e1edf8", embedded: "#a4dcef" },
    },
  },
  {
    id: "ember",
    label: "Ember",
    description: "Burnt orange",
    appearance: "dark",
    previewBackground: "#211813",
    colors: {
      accent: "#f5a574",
      accentSoft: "#ffc4a3",
      text: { primary: "#fff3e9", secondary: "#e4d1bf", muted: "#cbb7a6", faint: "#b8a394", ghost: "#a89183" },
      border: { focus: "#f5a574", subtle: "#59463c" },
      success: "#b8d58c", warning: "#f3cd75", error: "#fc9695", info: "#a5d5d1", maintenance: "#ceb7f6",
      diff: { added: "#b8d58c", removed: "#fc9695", addedBackground: "#263020", removedBackground: "#3b2422" },
      syntax: { plain: "#f2e2d4", embedded: "#ffc4a3" },
    },
  },
  {
    id: "orchid",
    label: "Orchid",
    description: "Lilac violet",
    appearance: "dark",
    previewBackground: "#1d1729",
    colors: {
      accent: "#c8adfa",
      accentSoft: "#ecb9e3",
      text: { primary: "#f7f0ff", secondary: "#ddcee9", muted: "#c3b3d4", faint: "#b0a0c5", ghost: "#9c8cb3" },
      border: { focus: "#c8adfa", subtle: "#554565" },
      success: "#a3d7b6", warning: "#f5cd92", error: "#ff9eb2", info: "#a4c9fa", maintenance: "#94ddd8",
      diff: { added: "#a3d7b6", removed: "#ff9eb2", addedBackground: "#20302b", removedBackground: "#382339" },
      syntax: { plain: "#ede1f8", embedded: "#ecb9e3" },
    },
  },
  {
    id: "obsidian",
    label: "Obsidian",
    description: "Blue slate on graphite",
    appearance: "dark",
    previewBackground: "#090b10",
    colors: {
      accent: "#829ac3",
      accentSoft: "#9aaac3",
      text: { primary: "#cbd2df", secondary: "#aeb9ca", muted: "#909eb2", faint: "#808da2", ghost: "#77859a" },
      border: { focus: "#5e769c", subtle: "#29384b" },
      success: "#7fa69b", warning: "#ba9d70", error: "#cb858b", info: "#92a5bc", maintenance: "#a295bb",
      diff: { added: "#7fa69b", removed: "#cb858b", addedBackground: "#111c1c", removedBackground: "#24181f" },
      syntax: { plain: "#c3cddd", embedded: "#9aaac3" },
    },
  },
  {
    id: "github-dark-default",
    label: "GitHub Dark Default",
    description: "Neutral near-black with blue",
    appearance: "dark",
    previewBackground: "#0d1117",
    useBundledSyntax: true,
    colors: {
      accent: "#58a6ff",
      accentSoft: "#a5d6ff",
      text: { primary: "#e6edf3", secondary: "#c9d1d9", muted: "#a0aab5", faint: "#8b949e", ghost: "#848d97" },
      border: { focus: "#58a6ff", subtle: "#30363d" },
      success: "#3fb950", warning: "#d29922", error: "#ff7b72", info: "#79c0ff", maintenance: "#d2a8ff",
      diff: { added: "#56d364", removed: "#ffa198", addedBackground: "#12261e", removedBackground: "#2b181c" },
      syntax: { plain: "#e6edf3", embedded: "#79c0ff" },
    },
  },
  {
    id: "gruvbox-dark-hard",
    label: "Gruvbox Dark Hard",
    description: "Amber and olive on warm black",
    appearance: "dark",
    previewBackground: "#1d2021",
    useBundledSyntax: true,
    colors: {
      accent: "#fabd2f",
      accentSoft: "#d5c4a1",
      text: { primary: "#ebdbb2", secondary: "#d5c4a1", muted: "#bdae93", faint: "#a89984", ghost: "#9d8e7b" },
      border: { focus: "#fabd2f", subtle: "#504945" },
      success: "#b8bb26", warning: "#fe8019", error: "#fb4934", info: "#83a598", maintenance: "#d3869b",
      diff: { added: "#b8bb26", removed: "#fb7767", addedBackground: "#292d1d", removedBackground: "#352321" },
      syntax: { plain: "#ebdbb2", embedded: "#8ec07c" },
    },
  },
  {
    id: "catppuccin-mocha",
    label: "Catppuccin Mocha",
    description: "Soft pastels on deep lilac",
    appearance: "dark",
    previewBackground: "#1e1e2e",
    useBundledSyntax: true,
    colors: {
      accent: "#cba6f7",
      accentSoft: "#b4befe",
      text: { primary: "#cdd6f4", secondary: "#bac2de", muted: "#a6adc8", faint: "#9da5c2", ghost: "#9399b2" },
      border: { focus: "#cba6f7", subtle: "#45475a" },
      success: "#a6e3a1", warning: "#f9e2af", error: "#f38ba8", info: "#89b4fa", maintenance: "#94e2d5",
      diff: { added: "#a6e3a1", removed: "#f38ba8", addedBackground: "#27352f", removedBackground: "#382936" },
      syntax: { plain: "#cdd6f4", embedded: "#b4befe" },
    },
  },
  {
    id: "parchment",
    label: "Parchment",
    description: "Ink on warm paper",
    appearance: "light",
    previewBackground: "#f6f0e4",
    colors: {
      accent: "#285f65",
      accentSoft: "#405f83",
      text: { primary: "#282822", secondary: "#3e3e35", muted: "#55544a", faint: "#626055", ghost: "#6f695f" },
      border: { focus: "#285f65", subtle: "#aaa093" },
      success: "#32613e", warning: "#805214", error: "#9a3835", info: "#395c82", maintenance: "#674b80",
      diff: { added: "#32613e", removed: "#9a3835", addedBackground: "#e1ebd8", removedBackground: "#f5dfd9" },
      syntax: { plain: "#35352e", embedded: "#405f83" },
    },
  },
] as const satisfies readonly ThemeRegistration[]

export type ThemeId = typeof THEMES[number]["id"]
export type Theme = Omit<ThemeDefinition, "id"> & { id: ThemeId }
export const DEFAULT_THEME = THEMES[0]

export function findTheme(value: unknown): Theme | undefined {
  if (typeof value !== "string") return undefined
  const id = value.trim().toLowerCase()
  return THEMES.find(theme => theme.id === id)
}
