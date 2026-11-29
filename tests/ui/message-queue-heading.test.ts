import { expect, test } from "bun:test"
import { queuePanelHeading } from "../../src/ui/message-queue.js"
import type { QueueEntry } from "../../src/queue/messageQueue.js"

function entry(state: QueueEntry["state"] = "queued", mode: QueueEntry["mode"] = "queue"): QueueEntry {
  return { id: "test", sessionId: "test", text: "hello", displayForm: "hello", state, mode, targetRunId: mode === "steer" ? "run" : undefined }
}

test("idle first sends are not described as follow-ups", () => {
  expect(queuePanelHeading([entry()], false)).toBe("Sending · 1")
  expect(queuePanelHeading([entry("dispatching")], true)).toBe("Sending · 1")
})

test("messages waiting behind an active run remain follow-ups", () => {
  expect(queuePanelHeading([entry()], true)).toMatch(/^Follow-ups · 1/)
  expect(queuePanelHeading([entry("dispatching", "steer")], true)).toMatch(/^Follow-ups · 1/)
  expect(queuePanelHeading([entry("dispatching"), entry()], true)).toMatch(/^Follow-ups · 2/)
})

test("idle failures remain visibly paused rather than sending", () => {
  expect(queuePanelHeading([entry("failed")], false)).toContain("Queue paused")
  expect(queuePanelHeading([entry()], false, "Stopped by you")).toContain("Queue paused")
})
