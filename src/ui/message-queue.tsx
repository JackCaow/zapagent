/** @jsxImportSource react */
import { useEffect, useRef, useState } from "react"
import { Box, Text, useInput } from "ink"
import { DialogFrame } from "./dialog-frame.js"
import { commandInput } from "./controlled-input.js"
import { useTermWidth } from "./term-width.js"
import { truncateToWidth } from "./truncate.js"
import { useColors } from "./theme-context.js"
import { queuedCommandPreview } from "../queue/inputQueue.js"
import { isQueuePaused, type MessageQueue, type QueueEntry } from "../queue/messageQueue.js"

export function queuePanelHeading(entries: readonly QueueEntry[], active = false, pauseReason?: string): string {
  if (isQueuePaused(entries, pauseReason)) return `Queue paused · ${entries.length} pending · Ctrl+Q manage`
  if ((!active && entries.every(entry => entry.state === "queued" || entry.state === "dispatching"))
      || (entries.length === 1 && entries[0]?.state === "dispatching" && entries[0]?.mode === "queue")) {
    return `Sending · ${entries.length}`
  }
  return `Follow-ups · ${entries.length} · Ctrl+Q manage`
}

function entryStatus(entry: QueueEntry): string {
  if (entry.state === "uncertain") return "Check delivery"
  if (entry.state === "failed") return "Send failed"
  if (entry.state === "dispatching") return "Sending"
  if (entry.state === "editing") return "Editing"
  if (entry.mode === "steer") return entry.targetRunId ? "Adjust this turn · waiting" : "Turn ended · send next with s"
  return "Queued"
}

export function QueuePanel({ entries: allEntries, active, canSteer, foregroundId, pauseReason, showShortcuts }: {
  entries: readonly QueueEntry[]; active?: boolean; canSteer?: boolean; foregroundId?: string; pauseReason?: string; showShortcuts?: boolean
}) {
  const c = useColors()
  const width = Math.max(10, useTermWidth() - 2)
  const entries = allEntries.filter(entry => entry.id !== foregroundId && entry.state !== "accepted")
  const paused = isQueuePaused(entries, pauseReason)
  if (!entries.length && !active) return null
  return <Box paddingX={1} flexDirection="column">
    {entries.length > 0 && <Text color={paused ? c.warning : c.text.faint}>{truncateToWidth(queuePanelHeading(entries, active, pauseReason), width)}</Text>}
    {entries.slice(0, 3).map(entry => <Text key={entry.id} color={entry.state === "failed" || entry.state === "uncertain" ? c.warning : c.text.faint}>
      {truncateToWidth(`${entry.mode === "steer" ? "↪" : "↳"} ${entryStatus(entry)} · ${queuedCommandPreview(entry)}`, width)}
    </Text>)}
    {entries.length > 3 && <Text color={c.text.faint}>… {entries.length - 3} more</Text>}
    {active && showShortcuts && <Text color={c.text.faint}>{truncateToWidth(`Enter send after this turn${canSteer ? " · Ctrl+G adjust this turn" : ""}`, width)}</Text>}
  </Box>
}

interface QueueDialogProps {
  queue: MessageQueue
  entries: readonly QueueEntry[]
  onEdit: (id: string) => void
  onError: (error: string) => void
  onCancel: () => void
}

export function QueueDialog(props: QueueDialogProps) {
  const c = useColors()
  const width = Math.max(10, useTermWidth() - 2)
  const [height, setHeight] = useState(process.stdout.rows ?? 24)
  useEffect(() => {
    const resize = () => setHeight(process.stdout.rows ?? 24)
    process.stdout.on("resize", resize)
    return () => { process.stdout.off("resize", resize) }
  }, [])
  const entries = props.entries.filter(entry => entry.state !== "accepted")
  const [selectedId, setSelectedId] = useState(entries[0]?.id)
  const [confirmResend, setConfirmResend] = useState<string>()
  const live = useRef({ ...props, selectedId, confirmResend })
  live.current = { ...props, selectedId, confirmResend }
  const selectedIndex = Math.max(0, entries.findIndex(entry => entry.id === selectedId))
  const selected = entries[selectedIndex]
  const pauseReason = props.queue.getPauseReason()
  useInput((input, key) => {
    const state = live.current
    const pending = state.queue.getSnapshot().filter(entry => entry.state !== "accepted")
    const index = Math.max(0, pending.findIndex(entry => entry.id === state.selectedId))
    const entry = pending[index]
    const command = commandInput(input, key)
    if (key.escape) { state.onCancel(); return }
    if (command !== "r") setConfirmResend(undefined)
    const select = (next: number) => {
      const id = pending[Math.max(0, Math.min(pending.length - 1, next))]?.id
      live.current.selectedId = id
      setSelectedId(id)
    }
    try {
      if (key.upArrow && !key.shift) { select(index - 1); return }
      if (key.downArrow && !key.shift) { select(index + 1); return }
      if (command === "r") {
        if (entry?.state === "uncertain") setConfirmResend(entry.id)
        else if (entry?.state === "failed") {
          if (!state.queue.retry(entry.id)) state.onError("Message remains queued. Check attachments and any send in progress.")
        } else if (!state.queue.resume()) state.onError("Resolve the blocked message before continuing.")
        return
      }
      if (command === "y" && entry?.state === "uncertain" && state.confirmResend === entry.id) {
        if (!state.queue.resend(entry.id)) state.onError("A message is already scheduled to send.")
        return
      }
      if (!entry) return
      if (command === "e") { state.onEdit(entry.id); return }
      if (command === "s") {
        if (!state.queue.steer(entry.id)) state.onError("This message cannot adjust the current turn.")
        return
      }
      if (command === "x" || key.delete || key.backspace) {
        if (!state.queue.remove(entry.id)) state.onError("A sending or editing message cannot be removed.")
        return
      }
      if (command === "[" || (key.shift && key.upArrow)) state.queue.move(entry.id, -1)
      if (command === "]" || (key.shift && key.downArrow)) state.queue.move(entry.id, 1)
    } catch (error) { state.onError(error instanceof Error ? error.message : String(error)) }
  })

  const count = Math.max(1, Math.min(5, Math.floor((height - 20) / 2)))
  const start = Math.max(0, Math.min(selectedIndex - Math.floor(count / 2), entries.length - count))
  const editable = selected?.state === "queued" || selected?.state === "failed"
  const actions = [selected?.state === "failed" ? "r retry" : selected?.state === "uncertain" ? "r send again" : props.queue.canResume() && "r continue queue",
    selected && props.queue.canSteer(selected) && (selected.mode === "steer" ? "s send next" : "s adjust this turn"),
    entries.length > 1 && "↑↓ select", editable && "e edit", selected && selected.state !== "dispatching" && "x remove",
    entries.length > 1 && editable && "[/] move", "Esc close"]
  return <DialogFrame title="Follow-up messages" hint={actions.filter(Boolean).join(" · ")}>
    {pauseReason && <Text color={c.warning}>{truncateToWidth(`Queue paused · ${pauseReason}`, width)}</Text>}
    <Box marginTop={1} flexDirection="column">
      {entries.slice(start, start + count).map((entry, i) => <Box key={entry.id} flexDirection="column">
        <Text color={entry.id === selected?.id ? c.accent : c.text.primary} bold={entry.id === selected?.id}>
          {truncateToWidth(`${entry.id === selected?.id ? "›" : " "} ${start + i + 1}. ${queuedCommandPreview(entry)}`, width)}
        </Text>
        <Text color={c.text.faint}>{truncateToWidth(`  ${entryStatus(entry)}`, width)}</Text>
      </Box>)}
      {!entries.length && <Text color={c.text.faint}>No pending messages.</Text>}
      {entries.length > count && <Text color={c.text.faint}>{start + 1}–{Math.min(start + count, entries.length)} of {entries.length}</Text>}
    </Box>
    {selected && confirmResend === selected.id
      ? <Text color={c.warning}>{truncateToWidth("May already be delivered · y send a new copy", width)}</Text>
      : selected?.error && <Text color={c.warning}>{truncateToWidth(selected.error, width)}</Text>}
  </DialogFrame>
}
