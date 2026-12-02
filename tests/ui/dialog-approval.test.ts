import { describe, expect, it } from "bun:test"
import { ApprovalBar, approvalChoiceForInput } from "../../src/ui/dialog-approval.js"
import { createElement } from "react"
import { renderToString } from "ink"

describe("approvalChoiceForInput", () => {
  it("shows external path grants even when only one-time approval is offered", () => {
    const output = renderToString(createElement(ApprovalBar, { toolName: "bash", allowScope: false,
      args: { command: "fixture-command", read_paths: ["/external/input"], write_paths: ["/external/output"] },
      onChoose: () => {},
    }), { columns: 100 })
    expect(output).toContain("Additional read access")
    expect(output).toContain("/external/input")
    expect(output).toContain("Additional write access")
    expect(output).toContain("/external/output")
  })
  it("uses the selected row for a bare return", () => {
    expect(approvalChoiceForInput("\r", {}, 0)).toBe("once")
    expect(approvalChoiceForInput("", { return: true }, 2)).toBe("forever")
  })

  it("shows the provider's application scope and only its bounded choices", () => {
    const output = renderToString(createElement(ApprovalBar, {
      toolName: "acp_codex_execute",
      args: { description: 'Allow Computer Use to use "Calculator"?' },
      providerOwned: true, allowScope: true, onChoose: () => {},
    }), { columns: 100 })
    expect(output).toContain('Allow Computer Use to use "Calculator"?')
    expect(output).toContain("2. Yes, for this session")
    expect(output).toContain("3. No")
    expect(output).not.toContain("this project")
  })

  it("honors coalesced numeric shortcuts before raw return", () => {
    expect(approvalChoiceForInput("2\r", {}, 0)).toBe("always")
    expect(approvalChoiceForInput("4\r", {}, 0)).toBe("deny")
  })

  it("limits dangerous or explicit-ask prompts to once and deny", () => {
    expect(approvalChoiceForInput("2\r", {}, 0, false)).toBe("deny")
    expect(approvalChoiceForInput("3", {}, 0, false)).toBeNull()
    expect(approvalChoiceForInput("4", {}, 0, false)).toBeNull()
    expect(approvalChoiceForInput("", { return: true }, 1, false)).toBe("deny")
    expect(approvalChoiceForInput("", { escape: true }, 0, false)).toBe("deny")
  })

  it("treats escape as deny", () => {
    expect(approvalChoiceForInput("", { escape: true }, 0)).toBe("deny")
  })
})
