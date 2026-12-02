import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, join } from "node:path"
import type { AcpAgentSpec } from "../../zapsdk/acp-client/types.js"
import type { PermissionMode } from "../config.js"

const conflictingArgs = /^--(?:dangerously-skip-permissions|gemini[-_]dir|app[-_]data[-_]dir|cli[-_]dir[-_]name|process-per-session)(?:=|$)/

export function isNativeAgy(spec: AcpAgentSpec): boolean {
  return spec.id === "agy" && /^agy(?:\.exe)?$/i.test(basename(spec.command))
    && spec.args?.[0] === "acp" && !spec.args.some(arg => conflictingArgs.test(arg))
    && !Object.keys(spec.env ?? {}).some(key => /^(?:home|userprofile)$/i.test(key))
}

export function agyConversationSpec(spec: AcpAgentSpec, permissionMode: PermissionMode): AcpAgentSpec {
  // Zap owns Auto decisions. AGY's default mode and Strict policy send requests
  // to the ACP client, even when the standalone CLI has a saved allow rule.
  return { ...spec, mode: permissionMode === "plan" || spec.mode === "plan" ? "plan" : "default", requireSettings: true }
}

export function createAgyPermissionProfile(appDataDir = join(homedir(), ".gemini", "antigravity-cli")) {
  let settings: Record<string, unknown> = {}
  try {
    const saved: unknown = JSON.parse(readFileSync(join(appDataDir, "settings.json"), "utf8"))
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Invalid Antigravity settings")
    settings = saved as Record<string, unknown>
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("Invalid Antigravity settings JSON")
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
  mkdirSync(appDataDir, { recursive: true, mode: 0o700 })
  const directory = mkdtempSync(join(appDataDir, "zap-acp-"))
  const dispose = () => rmSync(directory, { recursive: true, force: true })
  try {
    writeFileSync(join(directory, "settings.json"), JSON.stringify({ ...settings, toolPermission: "strict" }), { mode: 0o600 })
    // agy acp's --cli_dir_name selects settings within the normal app data
    // directory. The existing login, conversations and artifacts are shared.
    return { args: ["--cli_dir_name", basename(directory)], dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
