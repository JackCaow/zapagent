import type { LogType, ToolCallInfo, UserImageRef, LogEntry } from "../ui/types.js"
import {
  isMarkdownFenceClose,
  isMarkdownStandaloneLine,
  looksLikeTableRow,
  markdownFenceOpening,
  markdownMathClose,
  parseAlignRow,
  type MathBlockClose,
} from "../ui/markdown-delimiters.js"

type AddLog = (
  type: LogType,
  text: string,
  tool?: ToolCallInfo,
  images?: UserImageRef[],
  agentPath?: string[],
  extra?: Partial<LogEntry>,
) => void

type SetStr = (v: string) => void
type SetBool = (v: boolean) => void

/** Keep provider chunk frequency from becoming React render frequency. */
// 20fps is visually continuous for token streaming while leaving enough CPU
// budget for immediate keyboard/palette renders in Ink's single JS thread.
export const STREAM_PREVIEW_FRAME_MS = 50
export const FROZEN_STREAM_PREVIEW_FRAME_MS = 100

/**
 * The dynamic Ink frame must stay shorter than the terminal viewport. Long
 * paragraphs and a frozen Static buffer can otherwise grow without bound and
 * force wrapAnsi/Yoga/Text layout to revisit the full reply on every keypress.
 * The complete text still lives in PreviewBuf and is committed to the
 * transcript; this only limits the live preview shown before that commit.
 */
export const STREAM_PREVIEW_MAX_CHARS = 1600
export const STREAM_PREVIEW_MAX_LINES = 12

export function limitStreamingTailForDisplay(text: string, prefixAlreadyOmitted = false): string {
  let start = Math.max(0, text.length - STREAM_PREVIEW_MAX_CHARS)
  let newlines = 0
  for (let i = text.length - 1; i >= start; i--) {
    if (text[i] !== "\n") continue
    newlines++
    if (newlines >= STREAM_PREVIEW_MAX_LINES) {
      start = i + 1
      break
    }
  }
  if (start === 0 && !prefixAlreadyOmitted) return text
  if (start > 0 && text[start - 1] !== "\n") {
    const nextLine = text.indexOf("\n", start)
    if (nextLine >= 0 && nextLine - start < 160) start = nextLine + 1
  }
  return `… live preview trimmed; full output is preserved …\n\n${text.slice(start)}`
}

export interface StreamingPreviewDeps {
  addLog: AddLog
  setStreamingText: SetStr
  setIsStreaming: SetBool
  setThinkingText: SetStr
  setIsThinking: SetBool
  /** Returns true when Static commits are currently frozen (palette/dialog open).
   *  Read after each addLog call to decide whether to advance committedOffset. */
  getIsFrozen: () => boolean
}

interface TextPreviewBuf {
  kind: "text"
  text: string
  /** Char index up to which Markdown has been committed to <Static>. */
  committedOffset: number
  /** Char index up to which Markdown has been *sent* (committed or buffered).
   *  When frozen, committedOffset stays behind so the frozen content remains
   *  visible in the streaming tail. bufferSentOffset advances to prevent
   *  duplicate addLog calls on subsequent deltas. */
  bufferSentOffset: number
  /** Start of the unfinished line and the part that has not been searched for LF. */
  lineStart: number
  searchFrom: number
  blockClose: "```" | MathBlockClose | undefined
  flow: "paragraph" | "table-header" | "table" | undefined
}

type PreviewBuf = TextPreviewBuf | { kind: "thinking"; text: string }

function createTextBuffer(text: string): TextPreviewBuf {
  return {
    kind: "text", text, committedOffset: 0, bufferSentOffset: 0,
    lineStart: 0, searchFrom: 0, blockClose: undefined, flow: undefined,
  }
}

function isMarkdownCommitBoundary(buf: TextPreviewBuf, line: string): boolean {
  const trimmed = line.trim()
  if (buf.blockClose) {
    const closed = buf.blockClose === "```" ? isMarkdownFenceClose(trimmed) : line.includes(buf.blockClose)
    if (closed) buf.blockClose = undefined
    return false
  }
  if (buf.flow === "table" && looksLikeTableRow(line)) return false
  if (buf.flow === "table-header" && parseAlignRow(line)) {
    buf.flow = "table"
    return false
  }

  const continuingParagraph = buf.flow === "paragraph" || buf.flow === "table-header"
  buf.flow = undefined
  if (!trimmed) return true
  if (markdownFenceOpening(trimmed) !== undefined) {
    buf.blockClose = "```"
    return false
  }
  const mathClose = markdownMathClose(trimmed)
  if (mathClose) {
    if (!trimmed.includes(mathClose, mathClose.length)) buf.blockClose = mathClose
    return false
  }
  if (!isMarkdownStandaloneLine(line, trimmed)) {
    buf.flow = !continuingParagraph && looksLikeTableRow(line) ? "table-header" : "paragraph"
  }
  return false
}

/** Only blank lines outside fenced code and display math can end a live batch. */
function findMarkdownCommitEnd(buf: TextPreviewBuf): number {
  let end = buf.bufferSentOffset
  let newline = buf.text.indexOf("\n", buf.searchFrom)
  while (newline !== -1) {
    const line = buf.text.slice(buf.lineStart, newline)
    buf.lineStart = newline + 1
    if (isMarkdownCommitBoundary(buf, line)) end = buf.lineStart
    newline = buf.text.indexOf("\n", buf.lineStart)
  }
  buf.searchFrom = buf.text.length
  return end
}

export interface StreamingPreview {
  /** Handle a `content_delta` event for a text content piece. Appends to the
   *  buffer, commits the completed Markdown in one liveStreamed log entry
   *  per content piece per frame, and updates the in-flight tail in the
   *  dynamic frame. Also resets thinking state — providers that interleave
   *  thinking + text would otherwise leave the spinner stuck. */
  onTextDelta(id: string, text: string): void

  /** Handle a `content_delta` event for a thinking content piece. Lazy-starts
   *  the thinkingStartedAt timestamp on the first delta of the piece. */
  onThinkingDelta(id: string, text: string): void

  /** Handle `content_final.text`. Flushes the suffix of the authoritative
   *  final text after the already published prefix and clears its preview. */
  onTextFinal(id: string, finalText: string): void

  /** Handle `content_final.thinking`. Returns the elapsed thinking ms so the
   *  caller can stamp it on the addLog entry. */
  onThinkingFinal(id: string): { thinkingMs: number }

  /** Clear the dynamic-frame streaming/thinking UI indicators *without*
   *  discarding the underlying buffers. Used when the model transitions
   *  to a tool call (tool_call_pending or content_final.tool_call): the
   *  text/thinking content_final may still fire later, and we don't want
   *  to drop the buffer prematurely. The matching content_final will
   *  cleanly complete via onTextFinal / onThinkingFinal afterwards. */
  interruptPreviews(): void

  /** Called from the run's `finally`: drain any in-flight pieces whose
   *  content_final never fired (canonical case is Esc-abort mid-stream). */
  drainOnAbort(): void

  /** Called by useLogs immediately after the Static freeze buffer is flushed
   *  to State. Clears any streaming-text state that was held pending because
   *  onTextFinal fired while frozen (content stayed in tail instead of being
   *  erased). */
  onStaticFlushed(): void
}

export function createStreamingPreview(deps: StreamingPreviewDeps): StreamingPreview {
  const previewById = new Map<string, PreviewBuf>()
  let thinkingStartedAt: number | null = null
  let frameTimer: ReturnType<typeof setTimeout> | null = null
  const dirtyTextIds = new Set<string>()
  let lastTextId: string | null = null
  let visibleTextId: string | null = null
  let dirtyThinkingId: string | null = null
  let streamingActive = false
  let thinkingActive = false
  // True when onTextFinal fired while frozen: content is in the Static buffer
  // (not yet visible) and streamingText was NOT cleared so the user can still
  // see the response in the tail. Cleared by onStaticFlushed after the buffer
  // flushes to Static, or by the next onTextDelta (new run started).
  let pendingClearStreamingState = false

  function clearFrameTimerIfIdle(): void {
    if (dirtyTextIds.size > 0 || dirtyThinkingId !== null || frameTimer === null) return
    clearTimeout(frameTimer)
    frameTimer = null
  }

  function visibleText(buf: TextPreviewBuf): string {
    // Avoid first allocating the entire frozen suffix just to discard its
    // beginning. The probe is capped to MAX + one short line-search window.
    const probeStart = Math.max(
      buf.committedOffset,
      buf.text.length - STREAM_PREVIEW_MAX_CHARS - 160,
    )
    return limitStreamingTailForDisplay(
      buf.text.slice(probeStart),
      probeStart > buf.committedOffset,
    )
  }

  function setStreamingActive(next: boolean): void {
    if (streamingActive === next) return
    streamingActive = next
    deps.setIsStreaming(next)
  }

  function setThinkingActive(next: boolean): void {
    if (thinkingActive === next) return
    thinkingActive = next
    deps.setIsThinking(next)
  }

  function flushUiFrame(finalTextId?: string): void {
    if (frameTimer !== null) {
      clearTimeout(frameTimer)
      frameTimer = null
    }

    for (const id of dirtyTextIds) {
      const buf = previewById.get(id)
      if (buf?.kind === "text") flushMarkdown(buf, id === finalTextId)
    }
    dirtyTextIds.clear()

    if (lastTextId !== null && lastTextId !== finalTextId) {
      const buf = previewById.get(lastTextId)
      if (buf?.kind === "text") {
        visibleTextId = lastTextId
        deps.setStreamingText(visibleText(buf))
      }
    }
    lastTextId = null

    if (dirtyThinkingId !== null) {
      const buf = previewById.get(dirtyThinkingId)
      if (buf?.kind === "thinking") deps.setThinkingText(buf.text)
      dirtyThinkingId = null
    }
  }

  function scheduleUiFrame(): void {
    if (frameTimer !== null) return
    // Palette/approval interaction has priority over token animation. Static
    // commits are already buffered while frozen, so a 10fps preview is enough
    // to show progress and materially reduces keypress/frame collisions.
    const delay = deps.getIsFrozen()
      ? FROZEN_STREAM_PREVIEW_FRAME_MS
      : STREAM_PREVIEW_FRAME_MS
    frameTimer = setTimeout(flushUiFrame, delay)
  }

  function cancelTextFrame(): void {
    dirtyTextIds.clear()
    lastTextId = null
    clearFrameTimerIfIdle()
  }

  function cancelThinkingFrame(id?: string): void {
    if (id === undefined || dirtyThinkingId === id) dirtyThinkingId = null
    clearFrameTimerIfIdle()
  }

  function flushMarkdown(buf: TextPreviewBuf, includeTail: boolean): void {
    // When the freeze just lifted, sync committedOffset to match what was
    // already sent to the buffer (now flushed to Static). Without this, the
    // next setStreamingText call would show flushed content in BOTH the
    // tail and Static simultaneously.
    if (!deps.getIsFrozen() && buf.bufferSentOffset > buf.committedOffset) {
      buf.committedOffset = buf.bufferSentOffset
    }

    const start = buf.bufferSentOffset
    const end = includeTail ? buf.text.length : findMarkdownCommitEnd(buf)
    if (end <= start) return
    deps.addLog("agent", buf.text.slice(start, end), undefined, undefined, undefined, {
      liveStreamed: true,
      firstOfStream: start === 0,
    })
    buf.bufferSentOffset = end
    if (!deps.getIsFrozen()) buf.committedOffset = end
  }

  return {
    onTextDelta(id, text) {
      // New streaming started — cancel any pending clear from a prior run that
      // ended while frozen (its content is already in the Static buffer).
      pendingClearStreamingState = false
      const previous = previewById.get(id)
      const buf = previous?.kind === "text" ? previous : createTextBuffer("")
      buf.text += text
      previewById.set(id, buf)
      if (thinkingActive) {
        cancelThinkingFrame()
        deps.setThinkingText("")
      }
      setThinkingActive(false)
      // Paint the first visible text with the streaming indicator. Subsequent
      // deltas and Markdown commits still share the frame timer.
      if (!streamingActive && text && !deps.getIsFrozen()) {
        visibleTextId = id
        deps.setStreamingText(visibleText(buf))
      }
      setStreamingActive(true)
      // Markdown commits and live-tail updates share one 20fps frame so a
      // burst of provider chunks uses a single React update.
      dirtyTextIds.add(id)
      lastTextId = id
      scheduleUiFrame()
    },

    onThinkingDelta(id, text) {
      const previous = previewById.get(id)
      const buf = previous?.kind === "thinking" ? previous : { kind: "thinking" as const, text: "" }
      buf.text += text
      previewById.set(id, buf)
      setThinkingActive(true)
      dirtyThinkingId = id
      scheduleUiFrame()
      if (thinkingStartedAt === null) thinkingStartedAt = Date.now()
    },

    onTextFinal(id, finalText) {
      const previous = previewById.get(id)
      const buf = previous?.kind === "text" ? previous : createTextBuffer(finalText)
      // Some providers revise text while finalizing a piece.
      if (buf.text !== finalText) buf.text = finalText
      previewById.set(id, buf)
      // Preserve insertion order while applying the final text before any
      // pending deltas for this piece can reach Static.
      dirtyTextIds.add(id)
      flushUiFrame(id)
      previewById.delete(id)
      visibleTextId = null
      if (deps.getIsFrozen()) {
        // Content went into the Static buffer, not yet visible. Keep
        // streamingText showing so the user can still read the response
        // while the palette is open. onStaticFlushed() will clear it after
        // the buffer flushes to State when the palette closes.
        pendingClearStreamingState = true
        deps.setStreamingText(visibleText(buf))
        setStreamingActive(false)
      } else {
        deps.setStreamingText("")
        setStreamingActive(false)
      }
    },

    onThinkingFinal(id) {
      // Capture startedAt BEFORE clearing the ref. Returning ms === 0 from a
      // post-clear read was the visible bug in the old single-method flow.
      const startedAt = thinkingStartedAt
      const thinkingMs = startedAt !== null ? Math.max(0, Date.now() - startedAt) : 0
      cancelThinkingFrame(id)
      previewById.delete(id)
      deps.setThinkingText("")
      setThinkingActive(false)
      thinkingStartedAt = null
      return { thinkingMs }
    },

    interruptPreviews() {
      cancelTextFrame()
      cancelThinkingFrame()
      visibleTextId = null
      deps.setStreamingText("")
      setStreamingActive(false)
      deps.setThinkingText("")
      setThinkingActive(false)
      thinkingStartedAt = null
    },

    drainOnAbort() {
      cancelTextFrame()
      cancelThinkingFrame()
      for (const [, buf] of previewById) {
        if (!buf.text) continue
        if (buf.kind === "text") {
          flushMarkdown(buf, true)
        } else {
          const startedAt = thinkingStartedAt
          const thinkingMs = startedAt !== null ? Math.max(0, Date.now() - startedAt) : 0
          deps.addLog("thinking", buf.text, undefined, undefined, undefined, { thinkingMs })
        }
      }
      previewById.clear()
      visibleTextId = null
      thinkingStartedAt = null
      deps.setThinkingText("")
      setThinkingActive(false)
      // If onTextFinal already fired while frozen (pendingClearStreamingState=true),
      // the content is in the freeze buffer waiting to flush. Leave streamingText
      // visible; onStaticFlushed() will clear it when the palette closes.
      if (!pendingClearStreamingState) {
        deps.setStreamingText("")
        setStreamingActive(false)
      }
    },

    onStaticFlushed() {
      if (pendingClearStreamingState) {
        pendingClearStreamingState = false
        cancelTextFrame()
        deps.setStreamingText("")
        setStreamingActive(false)
      }
      for (const [id, buf] of previewById) {
        if (buf.kind !== "text" || buf.committedOffset === buf.bufferSentOffset) continue
        buf.committedOffset = buf.bufferSentOffset
        if (id === visibleTextId) deps.setStreamingText(visibleText(buf))
      }
    },

  }
}
