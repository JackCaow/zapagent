import { describe, expect, it } from "bun:test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { renderToString } from "ink"
import { createElement } from "react"
import stripAnsi from "strip-ansi"
import { Markdown } from "../../src/ui/markdown"

function render(source: string, columns = 120): string {
  return renderToString(createElement(Markdown, { source }), { columns })
}

function fileTarget(path: string, location = ""): string {
  return pathToFileURL(resolve(path)).href + location
}

function linked(text: string, target: string): string {
  return `\x1b]8;;${target}\x07${text}\x1b]8;;\x07`
}

describe("terminal Markdown links", () => {
  it("resolves inline file references against the workspace and preserves their visible text", () => {
    const output = render("已写好 `/tmp/试验 #1/quicksort.py`。\n\n- 见 `quicksort.py:16` 和 **`src/quicksort.py:33:4`**。")

    expect(output).toContain(linked("/tmp/试验 #1/quicksort.py", fileTarget("/tmp/试验 #1/quicksort.py")))
    expect(output).toContain(linked("quicksort.py:16", fileTarget("quicksort.py", "#16")))
    expect(output).toContain(linked("src/quicksort.py:33:4", fileTarget("src/quicksort.py", "#33:4")))
    expect(stripAnsi(output)).toContain("• 见 quicksort.py:16 和 src/quicksort.py:33:4。")
  })

  it("links labeled relative paths with spaces and web links", () => {
    const output = render("[`source.ts:42`](<src/My Project/source.ts:42>) · [Docs](https://example.com/docs) · https://example.com/more.")

    expect(output).toContain(linked("source.ts:42", fileTarget("src/My Project/source.ts", "#42")))
    expect(output).toContain(linked("Docs", "https://example.com/docs"))
    expect(output).toContain(linked("https://example.com/more", "https://example.com/more"))
    expect(stripAnsi(output)).toBe("source.ts:42 · Docs · https://example.com/more.")
  })

  it("keeps balanced and escaped destination parentheses and decodes explicit local paths", () => {
    const nested = "https://example.com/reference_(with_(detail))/end"
    const output = render(
      `[Reference](${nested}) · [Other](https://example.com/a\\(b\\)) · (${nested}).`
      + " · [File](src/My%20Project/source.ts:42) · `./src/literal%20name.ts:16`",
    )
    expect(output).toContain(linked("Reference", nested))
    expect(output).toContain(linked("Other", "https://example.com/a(b)"))
    expect(output).toContain(linked(nested, nested))
    expect(output).toContain(linked("File", fileTarget("src/My Project/source.ts", "#42")))
    expect(output).toContain(linked("./src/literal%20name.ts:16", fileTarget("src/literal%20name.ts", "#16")))
    expect(stripAnsi(output)).toBe(`Reference · Other · (${nested}). · File · ./src/literal%20name.ts:16`)
  })

  it("leaves network file destinations as text, including encoded UNC paths", () => {
    const output = render("[UNC](\\\\server\\share\\file.ts) · [Encoded](%5C%5Cserver%5Cshare%5Cfile.ts) · [URI](file://server/share/file.ts)")
    expect(output).not.toContain("\x1b]8;")
    expect(stripAnsi(output)).toBe("UNC · Encoded · URI")
  })

  it("retains the same target across a wrapped paragraph and table cell", () => {
    const reference = "src/some-very-long-script-name.ts:12"
    const target = fileTarget("src/some-very-long-script-name.ts", "#12")
    const paragraph = render(`See \`${reference}\` end.`, 20)
    const table = render(`| Source |\n| --- |\n| \`${reference}\` |\n`, 20)

    for (const output of [paragraph, table]) {
      expect(output.split(`\x1b]8;;${target}\x07`).length).toBeGreaterThan(2)
      expect(stripAnsi(output)).not.toContain(target)
    }
  })

  it("keeps ordinary inline code and unsupported destinations as text", () => {
    const output = render("`quicksort(items)` and `/help` · [Script](javascript:alert) · [Bad](https://example.com/\x1b[31m)")
    expect(output).not.toContain("\x1b]8;")
    expect(stripAnsi(output)).toBe("quicksort(items) and /help · Script · Bad")
  })
})
