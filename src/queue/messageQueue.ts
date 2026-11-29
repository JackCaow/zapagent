import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { writeFileAtomic } from "../utils/secure-write.js"
import type { QueuedCommand } from "./inputQueue.js"
import { looksLikeDroppedFilePath } from "../commands/submit.js"
import { hydrateEntryImages, journalReplacer } from "./queued-images.js"

function isCommand(text: string): boolean {
  const value = text.trimStart()
  return value.startsWith("/") && !looksLikeDroppedFilePath(value)
}

export type FollowUpMode = "queue" | "steer"
export type QueueState = "queued" | "dispatching" | "editing" | "failed" | "uncertain" | "accepted"
export interface QueueEntry extends QueuedCommand {
  id: string
  sessionId: string
  mode: FollowUpMode
  state: QueueState
  targetRunId?: string
  error?: string
  beforeEdit?: "queued" | "failed"
  editVersion?: string
  claimId?: string
  foreground?: true
}

type QueueJournal = { entries: readonly QueueEntry[]; pauseReason?: string; legacy?: boolean }

function freezeEntry(entry: QueueEntry): QueueEntry {
  const copy = structuredClone(entry)
  copy.images?.forEach(image => { Object.freeze(image.content); Object.freeze(image) })
  if (copy.images) Object.freeze(copy.images)
  if (copy.pastedContents) Object.freeze(copy.pastedContents)
  return Object.freeze(copy)
}

function validEntry(value: unknown, sessionId: string): value is QueueEntry {
  if (!value || typeof value !== "object") return false
  const entry = value as QueueEntry
  return typeof entry.id === "string" && entry.id.length > 0 && entry.sessionId === sessionId
    && typeof entry.text === "string" && typeof entry.displayForm === "string"
    && (entry.restoreText === undefined || typeof entry.restoreText === "string")
    && (entry.targetRunId === undefined || typeof entry.targetRunId === "string")
    && (entry.error === undefined || typeof entry.error === "string")
    && (entry.beforeEdit === undefined || entry.beforeEdit === "queued" || entry.beforeEdit === "failed")
    && (entry.editVersion === undefined || typeof entry.editVersion === "string")
    && ["queue", "steer"].includes(entry.mode)
    && (entry.claimId === undefined || typeof entry.claimId === "string")
    && (entry.foreground === undefined || entry.foreground === true)
    && ["queued", "dispatching", "editing", "failed", "uncertain", "accepted"].includes(entry.state)
    && (entry.pastedContents === undefined || (!!entry.pastedContents && typeof entry.pastedContents === "object"
      && !Array.isArray(entry.pastedContents) && Object.values(entry.pastedContents).every(text => typeof text === "string")))
    && (entry.images === undefined || (Array.isArray(entry.images) && entry.images.every(image =>
      Number.isSafeInteger(image.id) && image.id > 0 && image.content?.type === "image"
      && typeof image.content.filePath === "string" && typeof image.content.mediaType === "string"
      && typeof image.content.source === "string"
      && (image.content.base64 === undefined || typeof image.content.base64 === "string"))))
}

/** One source of truth for pending user messages. Claims remain visible until
 * the canonical conversation accepts them, not until an LLM request succeeds.
 * Storage writes precede ordinary mutations. Ambiguous crash recovery is held
 * for explicit review rather than automatically repeating potentially applied work. */
export class MessageQueue {
  private threads = new Map<string, QueueJournal>()
  private sessionId = "default"
  private run?: { id: string; steering: boolean }
  private foregroundId?: string
  private listeners = new Set<() => void>()
  private snapshot: readonly QueueEntry[] = Object.freeze([])

  constructor(private readonly directory?: string,
    private readonly write: (path: string, contents: string) => void = writeFileAtomic,
    private readonly receipts?: (sessionId: string) => ReadonlySet<string>) {}

  getSnapshot = (): readonly QueueEntry[] => this.snapshot
  getSessionId = (): string => this.sessionId
  getActiveRunId = (): string | undefined => this.run?.id
  getSteeringRunId = (): string | undefined => this.run?.steering ? this.run.id : undefined
  getPauseReason = (): string | undefined => this.threads.get(this.sessionId)?.pauseReason
  getForegroundId = (): string | undefined => this.foregroundId
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  bind(sessionId: string, resumeFrom?: string): void {
    if (this.run) throw new Error("Cannot change queue session during an active run")
    const threads = new Map(this.threads)
    if (resumeFrom && resumeFrom !== sessionId) {
      // A restore is a new journal/fork, potentially in another live TUI.
      // Never consume another writer's queue or automatically execute a copy.
      threads.set(sessionId, this.recover(threads.get(resumeFrom) ?? this.read(resumeFrom), sessionId, resumeFrom))
    } else if (!threads.has(sessionId)) {
      threads.set(sessionId, this.recover(this.read(sessionId), sessionId, sessionId))
    }
    this.foregroundId = undefined
    this.commit(threads, sessionId)
  }

  enqueue(command: QueuedCommand, mode: FollowUpMode = "queue", expectedRunId?: string, foreground = false): QueueEntry {
    if (mode === "steer" && (isCommand(command.text) || (!expectedRunId && !this.getSteeringRunId()))) {
      throw new Error("This turn cannot receive a correction. Press Enter to send it as a follow-up.")
    }
    const targetRunId = mode === "steer" && (!expectedRunId || expectedRunId === this.getSteeringRunId())
      ? this.getSteeringRunId() : undefined
    const entry = freezeEntry({ ...command, id: randomUUID(), sessionId: this.sessionId,
      state: "queued", mode, targetRunId,
      foreground: foreground && !this.run && !this.foregroundId && mode === "queue" ? true : undefined })
    const oldForeground = this.foregroundId
    if (entry.foreground) this.foregroundId = entry.id
    try { this.update([...this.snapshot, entry]) }
    catch (error) { this.foregroundId = oldForeground; throw error }
    return entry
  }

  beginRun(id: string, steering = true): void {
    if (this.run) throw new Error("A queue run is already active")
    this.run = { id, steering }
    this.notify()
  }

  stopSteering(): void {
    if (!this.run?.steering) return
    this.run.steering = false
    this.notify()
  }

  endRun(id: string): void {
    if (this.run?.id !== id) return
    this.run = undefined
    if (!this.snapshot.some(entry => entry.targetRunId === id)) { this.notify(); return }
    this.hold(this.snapshot.map(entry => entry.targetRunId !== id ? entry : { ...entry, targetRunId: undefined,
      state: entry.state === "dispatching" ? "uncertain" : entry.state,
      claimId: undefined,
      error: entry.state === "dispatching" ? "Check whether the correction reached the turn before sending again." : entry.error }))
  }

  isPaused(): boolean { return isQueuePaused(this.snapshot, this.getPauseReason()) }

  canResume(): boolean {
    return !!this.getPauseReason() && !isQueuePaused(this.snapshot) && !this.snapshot.some(entry => entry.state === "uncertain")
  }

  resume(): boolean {
    if (!this.canResume()) return false
    this.update(this.snapshot, null)
    return true
  }

  claimNext(): QueueEntry | undefined {
    if (this.run || this.snapshot.some(entry => entry.state === "dispatching")) return undefined
    const foreground = this.snapshot.find(entry => entry.id === this.foregroundId)
    const first = foreground ?? (this.getPauseReason() ? undefined : this.snapshot.find(entry => entry.state !== "accepted"))
    if (first?.state !== "queued" || first.mode !== "queue") return undefined
    const claim = this.change(first.id, { state: "dispatching", claimId: randomUUID() })
    if (foreground) this.foregroundId = undefined
    return claim
  }

  hasSteering(runId: string): boolean {
    return this.getSteeringRunId() === runId && this.snapshot.some(entry => entry.state === "queued" && entry.targetRunId === runId)
  }

  claimSteering(runId: string): QueueEntry | undefined {
    if (this.getSteeringRunId() !== runId) return
    const entry = this.snapshot.find(item => item.state === "queued" && item.mode === "steer" && item.targetRunId === runId)
    return entry ? this.change(entry.id, { state: "dispatching", claimId: randomUUID() }) : undefined
  }

  acknowledge(id: string, sessionId: string, claimId: string | undefined, transcriptSaved = true): string | undefined {
    const entry = this.snapshot.find(item => item.id === id && item.sessionId === sessionId)
    if (!entry || entry.state !== "dispatching" || !claimId || entry.claimId !== claimId) return
    const accepted = this.snapshot.map(item => item.id === id ? { ...item, state: "accepted" as const } : item)
    try { this.update(transcriptSaved ? this.snapshot.filter(item => item.id !== id) : accepted) }
    catch (error) {
      // Input is already in the canonical conversation. Even if the queue
      // receipt cannot be saved, NEVER make it retryable in this process.
      const warning = `Accepted, but queue receipt could not be saved: ${error instanceof Error ? error.message : String(error)}`
      const entries = Object.freeze(accepted.map(freezeEntry))
      this.threads.set(this.sessionId, { entries, pauseReason: this.getPauseReason() })
      this.snapshot = entries
      this.notify()
      return warning
    }
  }

  fail(id: string, error: string, uncertain = false, claimId?: string): void {
    const entry = this.snapshot.find(item => item.id === id)
    if (!entry || (claimId && (entry.state !== "dispatching" || entry.claimId !== claimId))) return
    this.hold(this.snapshot.map(entry => entry.id === id ? { ...entry, state: uncertain ? "uncertain" : "failed", error,
      claimId: undefined, mode: "queue", targetRunId: undefined } : entry))
  }
  pause(error: string): void {
    const armed = this.foregroundId !== undefined
    this.foregroundId = undefined
    if (!this.getPauseReason() && this.snapshot.some(entry => entry.state !== "accepted")) this.hold(this.snapshot, error)
    else if (armed) this.notify()
  }
  retry(id: string): boolean {
    const failed = this.snapshot.find(entry => entry.id === id)
    if (failed?.state !== "failed") return false
    const { entry, unreadable } = hydrateEntryImages(failed)
    return !unreadable.length && this.requeue(entry, { images: entry.images })
  }
  canSteer(entry: QueueEntry): boolean {
    return entry.state === "queued" && (entry.mode === "steer" || !!this.getSteeringRunId() && !isCommand(entry.text))
  }
  steer(id: string): boolean {
    const entry = this.snapshot.find(item => item.id === id)
    if (!entry || !this.canSteer(entry)) return false
    if (entry.mode === "steer") return !!this.change(id, { mode: "queue", targetRunId: undefined })
    const runId = this.getSteeringRunId()
    return runId !== undefined && !!this.change(id, { mode: "steer", targetRunId: runId })
  }
  resend(id: string): boolean {
    const entry = this.snapshot.find(item => item.id === id)
    return entry?.state === "uncertain" && this.requeue(entry, {
      id: randomUUID(), mode: "queue", targetRunId: undefined, claimId: undefined,
    })
  }
  remove(id: string): boolean {
    const entry = this.snapshot.find(item => item.id === id)
    if (!entry || ["dispatching", "editing"].includes(entry.state)) return false
    this.update(this.snapshot.filter(item => item.id !== id))
    return true
  }
  move(id: string, direction: -1 | 1): boolean {
    const index = this.snapshot.findIndex(entry => entry.id === id)
    const adjacent = this.snapshot[index + direction]
    const entry = this.snapshot[index]
    if (!entry || !adjacent || !["queued", "failed"].includes(entry.state)
      || !["queued", "failed"].includes(adjacent.state)) return false
    const entries = [...this.snapshot]
    ;[entries[index], entries[index + direction]] = [adjacent, entry]
    this.update(entries)
    return true
  }
  edit(id: string): QueueEntry | undefined {
    const entry = this.snapshot.find(item => item.id === id)
    if (!entry || !["queued", "failed"].includes(entry.state)) return
    return this.change(id, { state: "editing", beforeEdit: entry.state as "queued" | "failed", editVersion: randomUUID() })
  }
  cancelEdit(id: string): void {
    const entry = this.snapshot.find(item => item.id === id)
    if (entry?.state === "editing") this.change(id, { state: entry.beforeEdit ?? "queued", beforeEdit: undefined, editVersion: undefined })
  }
  replace(id: string, command: QueuedCommand, expectedEditVersion?: string): boolean {
    const entry = this.snapshot.find(item => item.id === id)
    if (entry?.state !== "editing") return false
    if (expectedEditVersion && entry.editVersion !== expectedEditVersion) return false
    const mode = isCommand(command.text) ? "queue" : entry.mode
    return this.requeue(entry, { ...command, images: command.images, pastedContents: command.pastedContents, restoreText: command.restoreText,
      beforeEdit: undefined, editVersion: undefined,
      mode, targetRunId: mode === "steer" ? entry.targetRunId : undefined })
  }
  clear(): void { if (this.snapshot.length || this.getPauseReason()) this.update([], null) }

  private requeue(entry: QueueEntry, fields: Partial<QueueEntry>): boolean {
    const oldForeground = this.foregroundId
    if (entry.foreground && (fields.mode ?? entry.mode) === "queue") {
      if (oldForeground && oldForeground !== entry.id) return false
      this.foregroundId = fields.id ?? entry.id
    }
    try {
      this.update(this.snapshot.map(item => item.id === entry.id ? { ...item, state: "queued", error: undefined, ...fields } : item))
      return true
    } catch (error) { this.foregroundId = oldForeground; throw error }
  }

  private change(id: string, fields: Partial<QueueEntry>): QueueEntry | undefined {
    if (!this.snapshot.some(entry => entry.id === id)) return
    this.update(this.snapshot.map(entry => entry.id === id ? { ...entry, ...fields } : entry))
    return this.snapshot.find(entry => entry.id === id)
  }
  private update(entries: readonly QueueEntry[], reason?: string | null): void {
    const threads = new Map(this.threads)
    threads.set(this.sessionId, { entries: Object.freeze(entries.map(freezeEntry)),
      pauseReason: entries.some(entry => entry.state !== "accepted") ? reason === null ? undefined : reason ?? this.getPauseReason() : undefined })
    this.commit(threads, this.sessionId)
  }
  private hold(entries: readonly QueueEntry[], reason?: string): void {
    try { this.update(entries, reason) }
    catch (error) {
      // Safety transitions must take effect even with a full disk. A later
      // successful enqueue must not revive messages paused by an interruption.
      this.snapshot = Object.freeze(entries.map(freezeEntry))
      this.threads.set(this.sessionId, { entries: this.snapshot, pauseReason: reason ?? this.getPauseReason() })
      this.notify()
      throw error
    }
  }
  private commit(threads: Map<string, QueueJournal>, sessionId: string): void {
    // Native journals have distinct writer IDs. Per-journal files avoid two
    // concurrent TUI instances overwriting each other's pending messages.
    const journal = threads.get(sessionId) ?? { entries: Object.freeze([]) }
    if (this.directory) this.write(this.path(sessionId), JSON.stringify({ version: 2, sessionId, ...journal }, journalReplacer))
    this.threads = threads
    this.sessionId = sessionId
    this.snapshot = journal.entries
    if (!this.snapshot.some(entry => entry.id === this.foregroundId && entry.mode === "queue")) this.foregroundId = undefined
    this.notify()
  }
  private path(sessionId: string): string {
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(sessionId)) throw new Error("Invalid queue session ID")
    return join(this.directory!, `${sessionId}.json`)
  }
  private read(sessionId: string): QueueJournal {
    if (!this.directory || !existsSync(this.path(sessionId))) return { entries: [] }
    const saved = JSON.parse(readFileSync(this.path(sessionId), "utf8"))
    if ((saved.version !== 1 && saved.version !== 2) || saved.sessionId !== sessionId || !Array.isArray(saved.entries)
      || (saved.pauseReason !== undefined && typeof saved.pauseReason !== "string")
      || !saved.entries.every((entry: unknown) => validEntry(entry, sessionId))) {
      throw new Error("Invalid pending-message store; original file was not overwritten")
    }
    const entries = saved.entries as QueueEntry[]
    if (new Set(entries.map(entry => entry.id)).size !== entries.length) throw new Error("Duplicate pending-message ID")
    return { entries, pauseReason: saved.pauseReason, legacy: saved.version === 1 }
  }
  private recover(journal: QueueJournal, sessionId: string, sourceSessionId: string): QueueJournal {
    const receipts = journal.entries.some(entry => entry.state === "dispatching" || entry.state === "uncertain")
      ? this.receipts?.(sourceSessionId) : undefined
    const entries = Object.freeze(journal.entries.filter(entry => entry.state !== "accepted" && !receipts?.has(entry.id)).map(saved => {
      const { entry, unreadable } = hydrateEntryImages(saved)
      const failed = entry.state === "failed" || entry.beforeEdit === "failed"
      const uncertain = entry.state === "dispatching" || entry.state === "uncertain" || journal.legacy && failed
      return freezeEntry({ ...entry,
        sessionId, targetRunId: undefined, claimId: undefined, state: uncertain ? "uncertain" : failed || unreadable.length ? "failed" : "queued",
        beforeEdit: undefined, editVersion: undefined,
        error: [uncertain ? "Check the transcript before sending again. This message may have reached the agent." : entry.error,
          unreadable.length ? `Image no longer readable: ${unreadable.join(", ")}` : ""].filter(Boolean).join(" ") || undefined })
    }))
    return { entries, pauseReason: entries.length ? journal.pauseReason ?? "Pending messages recovered" : undefined }
  }
  private notify(): void { for (const listener of this.listeners) listener() }
}

/** The queue is paused when the first pending entry failed: delivery never skips
 *  it, so every later message waits until it is retried or removed. */
export function isQueuePaused(entries: readonly QueueEntry[], pauseReason?: string): boolean {
  const first = entries.find(entry => entry.state !== "accepted")
  return !!first && (!!pauseReason || first.state === "failed" || first.state === "uncertain" || first.mode === "steer" && !first.targetRunId)
}
