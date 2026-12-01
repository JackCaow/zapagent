import { expect, it } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { stripVTControlCharacters } from "node:util"

const ptyTest = process.env.RUN_TUI_PTY_TESTS === "1" ? it : it.skip
ptyTest("previews, cancels, applies and reloads terminal themes in the real CLI", async () => {
  const root = mkdtempSync(join(tmpdir(), "zap-theme-pty-"))
  const preference = join(root, "theme.json")
  writeFileSync(join(root, "config.json"), JSON.stringify({
    providers: [{ id: "fixture", name: "Fixture", authMode: "none", apiKey: "",
      baseURL: "http://127.0.0.1:1/v1", contextWindow: 128000, contextWindowMode: "manual", models: ["fixture"] }],
    active: { providerId: "fixture", model: "fixture" },
  }))
  let output = ""
  const start = () => {
    output = ""
    return Bun.spawn([process.execPath, resolve("src/index.tsx")], {
      cwd: root,
      env: { ...process.env, ZAPCODE_DATA_DIR: root, CI: undefined, ZAP_DISABLE_UPDATE_CHECK: "1",
        TERM: "xterm-256color", COLORTERM: "truecolor", FORCE_COLOR: "3", NO_COLOR: undefined },
      terminal: {
        cols: 80, rows: 26,
        data(_terminal, bytes) { output += Buffer.from(bytes).toString("utf8") },
      },
    })
  }
  let proc = start()
  const waitFor = async (text: string, since = 0) => {
    for (let i = 0; i < 125; i++) {
      if (stripVTControlCharacters(output.slice(since)).includes(text)) return
      await sleep(40)
    }
    throw new Error(`Terminal did not show "${text}":\n${stripVTControlCharacters(output.slice(-3000))}`)
  }
  const send = async (command: string) => {
    const since = output.length
    proc.terminal!.write(command)
    await waitFor(`❯ ${command}`, since)
    proc.terminal!.write("\r")
    return since
  }
  const assertTheme = (theme: string) => expect(JSON.parse(readFileSync(preference, "utf8"))).toEqual({ theme })

  try {
    await waitFor("❯")
    let since = await send("/theme")
    await waitFor("Terminal theme", since)
    await waitFor("(current) · Moss green", since)
    await waitFor("Blue slate on graphite · dark", since)
    await waitFor("GitHub Dark Default", since)
    await waitFor("Gruvbox Dark Hard", since)
    await waitFor("Catppuccin Mocha", since)
    await waitFor("Ink on warm paper · light", since)
    proc.terminal!.write("\x1b[B")
    await sleep(100)
    proc.terminal!.write("\x1b")
    await sleep(150)
    expect(() => readFileSync(preference)).toThrow()

    since = await send("/theme")
    await waitFor("Terminal theme", since)
    proc.terminal!.write("\x1b[B")
    await sleep(100)
    proc.terminal!.write("\r")
    await waitFor("Theme set to Fjord", since)
    assertTheme("fjord")
    expect(output.slice(output.lastIndexOf("Theme set to Fjord"))).toContain("\x1b[38;2;120;200;241m")

    since = await send("/theme obsidian")
    await waitFor("Theme set to Obsidian", since)
    assertTheme("obsidian")
    expect(output.slice(output.lastIndexOf("Theme set to Obsidian"))).toContain("\x1b[38;2;94;118;156m")

    since = await send("/theme PARCHMENT")
    await waitFor("Theme set to Parchment", since)
    assertTheme("parchment")
    since = await send("/theme invalid")
    await waitFor("Unknown theme.", since)
    assertTheme("parchment")

    for (const [id, label, accent] of [
      ["github-dark-default", "GitHub Dark Default", "88;166;255"],
      ["gruvbox-dark-hard", "Gruvbox Dark Hard", "250;189;47"],
      ["catppuccin-mocha", "Catppuccin Mocha", "203;166;247"],
    ]) {
      since = await send(`/theme ${id}`)
      await waitFor(`Theme set to ${label}`, since)
      assertTheme(id)
      expect(output.slice(output.lastIndexOf(`Theme set to ${label}`))).toContain(`\x1b[38;2;${accent}m`)
    }

    await send("/exit")
    await proc.exited
    proc = start()
    await waitFor("❯")
    expect(output).toContain("\x1b[38;2;203;166;247m")
    since = await send("/theme")
    await waitFor("(current) · Soft pastels on deep lilac", since)
  } finally {
    proc.kill()
    await proc.exited
    proc.terminal?.close()
    rmSync(root, { recursive: true, force: true })
  }
}, 25_000)
