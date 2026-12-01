import { homedir } from "node:os"
import { isAbsolute, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const controlCharacters = /[\x00-\x1f\x7f-\x9f]/
const locationSuffix = /:([1-9]\d*)(?::([1-9]\d*))?$/
const explicitPath = /^(?:~\/|\.\.?\/|[A-Za-z]:[/\\])/
const uriScheme = /^[a-z][a-z\d+.-]*:/i
const networkPath = /^[/\\]{2}/

function splitLocation(value: string) {
  const location = locationSuffix.exec(value)
  return {
    path: location ? value.slice(0, location.index) : value,
    fragment: location ? location.slice(1).filter(Boolean).join(":") : "",
  }
}

/** Inline code can be an expression, so only promote recognizable source references. */
export function isInlineFileReference(value: string): boolean {
  if (value !== value.trim() || controlCharacters.test(value)) return false
  const { path, fragment } = splitLocation(value)
  if (!path || networkPath.test(path) || /[<>"`|?*]/.test(path)) return false
  if (explicitPath.test(path) || /^\/[^/]+\//.test(path)) return true
  return (Boolean(fragment) || path.includes("/"))
    && /^\/?[\p{L}\p{N}_.@-]+(?:\/[\p{L}\p{N}_.@ -]+)*\.[\p{L}\p{N}_-]+$/u.test(path)
}

export function terminalLinkTarget(href: string, decodePath = false): string | undefined {
  if (!href || controlCharacters.test(href)) return
  if (/^(?:https?:\/\/|file:\/\/)/i.test(href)) {
    const url = URL.parse(href)
    if (url && (url.protocol !== "file:" || !url.hostname)) return url.href
    return
  }

  const { path: rawPath, fragment } = splitLocation(href)
  if (rawPath.startsWith("#")) return
  let path = rawPath
  if (decodePath && path.includes("%")) {
    try {
      path = decodeURIComponent(path)
    } catch {
      return
    }
  }
  if (!path || networkPath.test(path) || controlCharacters.test(path) || /[<>"`|?*]/.test(path)) return
  if (uriScheme.test(path) && !isAbsolute(path)) return

  const absolutePath = path.startsWith("~/") ? resolve(homedir(), path.slice(2)) : resolve(path)
  const url = pathToFileURL(absolutePath)
  if (url.hostname) return
  // iTerm2 interprets numeric file-URL fragments through Semantic History.
  url.hash = fragment
  return url.href
}

export function terminalLinkText(label: string, target: string | undefined): string {
  if (!target || controlCharacters.test(label)) return label
  return `\x1b]8;;${target}\x07${label}\x1b]8;;\x07`
}
