import type { MessageQueue, QueueEntry } from "./messageQueue.js"
import { looksLikeDroppedFilePath } from "../commands/submit.js"

export function createDeliveryReceipt() {
  let state: "unsent" | "submitted" | "accepted" = "unsent"
  return {
    get state() { return state },
    submit: () => { if (state === "unsent") state = "submitted" },
    accept: () => {
      if (state === "accepted") return false
      state = "accepted"
      return true
    },
  }
}

export interface QueueDelivery {
  providerReady: () => boolean
  dispatch: (entry: QueueEntry, accepted: (transcriptSaved?: boolean) => void, submitted: () => void) => Promise<unknown>
  command: (entry: QueueEntry, accepted: (transcriptSaved?: boolean) => void) => Promise<void | { inputRequired: boolean; result?: unknown }>
  onError: (message: string) => void
}

/** Consume one independent turn, not a merged batch. A failure blocks the
 * remaining queue until the user chooses retry/edit/delete/reorder. */
export async function deliverNextMessage(queue: MessageQueue, delivery: QueueDelivery): Promise<boolean> {
  const entry = queue.claimNext()
  if (!entry) return false
  const receipt = createDeliveryReceipt()
  let commandMayHaveRun = false
  const accept = (transcriptSaved = true) => {
    if (!receipt.accept()) return
    const warning = queue.acknowledge(entry.id, entry.sessionId, entry.claimId, transcriptSaved)
    if (warning) delivery.onError(warning)
  }
  try {
    let result: unknown
    if (entry.text.startsWith("/") && !looksLikeDroppedFilePath(entry.text)) {
      commandMayHaveRun = true
      const command = await delivery.command(entry, accept)
      if (!command?.inputRequired) {
        accept()
        return true
      }
      // Commands that require an agent turn use the local loop. A normal
      // return without a receipt means the dispatcher stopped before it ran.
      commandMayHaveRun = false
      result = command.result
    } else {
      if (!delivery.providerReady()) throw new Error("Provider unavailable. Message kept; configure a provider and retry.")
      const unreadable = entry.images?.filter(image => image.content.base64 === undefined).map(image => image.content.filePath)
      if (unreadable?.length) throw new Error(`Queued image is no longer readable: ${unreadable.join(", ")}`)
      result = await delivery.dispatch(entry, accept, receipt.submit)
    }
    if (receipt.state !== "accepted") throw new Error("Run did not accept the message. It remains queued for review.")
    if (result === undefined) {
      queue.pause("Previous run did not finish")
      return false
    }
    const stopped = result && typeof result === "object" && "stopped" in result ? result.stopped : undefined
    if (stopped && stopped !== "end_turn") {
      queue.pause(`Previous run stopped (${String(stopped)})`)
      return false
    }
    return true
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    if (queue.getSessionId() !== entry.sessionId) return false
    const accepted = receipt.state === "accepted"
    try { if (!accepted) queue.fail(entry.id, reason, commandMayHaveRun || receipt.state === "submitted", entry.claimId) }
    catch (storageError) { delivery.onError(`Cannot save failed-message state: ${String(storageError)}`) }
    try { if (accepted) queue.pause("Previous run did not finish") }
    catch (storageError) { delivery.onError(`Cannot save paused queue: ${String(storageError)}`) }
    const stoppedByUser = queue.getPauseReason() === "Stopped by you"
      && (error instanceof Error && error.name === "AbortError" || /^aborted$/i.test(reason))
    if (!stoppedByUser) delivery.onError(reason)
    return false
  }
}
