/**
 * Image-cache cleanup — keeps two directories under control:
 *
 *   ~/.zapcode/image-paste/   OS clipboard pastes.
 *                             Filenames are timestamps (`paste-<ts>.png`).
 *                             ONE source of truth — once deleted, the
 *                             image is unrecoverable. Strict policy:
 *                             keep history and pending-queue references.
 *
 *   ~/.zapcode/image-cache/   SVG raster outputs + URL downloads.
 *                             Filenames are content-hash. If a hash gets
 *                             deleted and accessed again, the producer
 *                             regenerates from source — so eviction is
 *                             cheap. Loose policy: age out anything not
 *                             touched in the last N days.
 *
 *   ~/.zapcode/paste-history/ Oversized text-paste sidecars referenced from
 *                             history.jsonl. Strict policy mirrors
 *                             image-paste: keep only referenced files.
 *
 * Cleanup runs once at App mount (useEffect with []), so failures
 * never block startup. All file ops are best-effort: try/catch swallows
 * everything. If something goes wrong, disk just doesn't shrink that
 * session.
 */

import {
  closeSync,
  existsSync,
  openSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  unlinkSync,
} from "node:fs"
import type { Dirent } from "node:fs"
import { createHash } from "node:crypto"
import { basename, join, resolve } from "node:path"
import { StringDecoder } from "node:string_decoder"
import { getAppDataDir } from "../zapsdk/utils/platform.js"

// ─── tunables ────────────────────────────────────────────────────────

/** image-cache files older than this since last access get evicted.
 *  Content-addressed, so re-creation is automatic on next miss. */
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000  // 30 days
// Prompt history is capped at 200 entries, but each entry may still carry up
// to 128KB of inline pasted text. The prune pass must see every ref that can
// exist in a valid capped history file, otherwise older sidecar text pastes can
// be deleted while ↑ history can still navigate to them.
const HISTORY_REF_READ_MAX_BYTES = 64 * 1024 * 1024
const SESSION_REF_SCAN_CHUNK_BYTES = 256 * 1024
const SESSION_REF_SCAN_CARRY_CHARS = 64 * 1024
const PLACEHOLDER_ID_RE = /^[1-9]\d*$/
const CONTENT_ADDRESSED_SIDECAR_RE = /^[a-f0-9]{64}\.txt$/

/** Internal struct returned for caller-side logging. `skipped` explains a
 *  pass that stopped early and may have kept garbage. */
export type PruneResult = { deleted: number; bytesFreed: number; skipped?: string }

// ─── image-paste/ — strict, history-driven prune ────────────────────

/**
 * Walk ~/.zapcode/image-paste/ and remove every file that is NOT
 * referenced by history.jsonl or a durable pending-message journal. History
 * is capped at 200 entries (see prompt.tsx MAX_HISTORY); queue ownership lasts
 * until an entry is accepted or removed, independent of history rollover.
 *
 * Reads history.jsonl directly off disk rather than going through
 * prompt.tsx's in-memory `history` array, both to avoid cross-module
 * state coupling and so this works even if prompt.tsx hasn't been
 * imported yet (it has, but the decoupling is cleaner).
 */
export function pruneOrphanedPasteImages(pendingQueueRefs?: ReadonlySet<string>): PruneResult {
  const result: PruneResult = { deleted: 0, bytesFreed: 0 }
  try {
    const dataDir = getAppDataDir()
    const pasteDir = join(dataDir, "image-paste")
    if (!existsSync(pasteDir)) return result

    const referenced = collectReferencedPaths(join(dataDir, "history.jsonl"), "imageRefs")
    for (const path of pendingQueueRefs ?? collectPendingQueueImagePaths(dataDir)) referenced.add(path)

    for (const entry of readdirSync(pasteDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const fp = join(pasteDir, entry.name)
      if (referenced.has(fp) || referenced.has(resolve(fp))) continue
      try {
        const sz = statSync(fp).size
        unlinkSync(fp)
        result.deleted += 1
        result.bytesFreed += sz
      } catch { /* file already gone or no perm — skip */ }
    }
  } catch (err) { result.skipped = describePruneError(err) } // never block boot
  return result
}

/** Pending queues keep file references, not image bytes. Scan only the known
 * projects/<project>/follow-ups/*.json layout, without following symlinks or
 * opening referenced image paths. Accepted/removed entries no longer own files.
 * Let unreadable or malformed journals abort this prune pass: an incomplete
 * live set must not authorize deletion of potentially recoverable attachments. */
function collectPendingQueueImagePaths(dataDir: string): Set<string> {
  const referenced = new Set<string>()
  const projects = join(dataDir, "projects")
  if (!existsSync(projects) || !lstatSync(projects).isDirectory()) return referenced
  for (const project of readdirSync(projects, { withFileTypes: true })) {
    if (!project.isDirectory()) continue
    const projectDir = join(projects, project.name)
    const queueDir = readdirSync(projectDir, { withFileTypes: true })
      .find(entry => entry.name === "follow-ups" && entry.isDirectory())
    if (!queueDir) continue
    const directory = join(projectDir, queueDir.name)
    for (const file of readdirSync(directory, { withFileTypes: true })) {
      if (!file.isFile() || !file.name.endsWith(".json")) continue
      const saved = JSON.parse(readFileSync(join(directory, file.name), "utf8"))
      if ((saved?.version !== 1 && saved?.version !== 2) || !Array.isArray(saved.entries)) {
        throw new Error("Invalid pending-message store")
      }
      for (const entry of saved.entries) {
        if (entry?.state === "accepted") continue
        if (!entry || typeof entry !== "object" ||
          (entry.images !== undefined && !Array.isArray(entry.images))) {
          throw new Error("Invalid pending-message entry")
        }
        for (const image of entry.images ?? []) {
          const path = image?.content?.filePath
          if (typeof path === "string" && path) referenced.add(resolve(path))
        }
      }
    }
  }
  return referenced
}

export function pruneOrphanedPasteHistoryText(): PruneResult {
  const result: PruneResult = { deleted: 0, bytesFreed: 0 }
  try {
    const dataDir = getAppDataDir()
    const pasteDir = join(dataDir, "paste-history")
    if (!existsSync(pasteDir)) return result

    const referenced = collectReferencedPasteHistoryTextPaths(dataDir)

    for (const entry of readdirSync(pasteDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const fp = join(pasteDir, entry.name)
      if (referenced.has(fp) && !isCorruptContentAddressedTextSidecar(fp)) continue
      try {
        const sz = statSync(fp).size
        unlinkSync(fp)
        result.deleted += 1
        result.bytesFreed += sz
      } catch { /* file already gone or no perm — skip */ }
    }
  } catch { /* defensive — never block boot */ }
  return result
}

function collectReferencedPasteHistoryTextPaths(dataDir: string): Set<string> {
  const referenced = collectReferencedPaths(join(dataDir, "history.jsonl"), "pastedContentRefs")
  for (const path of collectSessionRestoreTextRefs(join(dataDir, "projects"))) {
    referenced.add(path)
  }
  return referenced
}

function collectSessionRestoreTextRefs(root: string): Set<string> {
  const referenced = new Set<string>()
  if (!existsSync(root)) return referenced
  const visit = (dir: string) => {
    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        visit(path)
        continue
      }
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue
      collectSessionRestoreTextRefsFromFile(path, referenced)
    }
  }
  visit(root)
  return referenced
}

function collectSessionRestoreTextRefsFromFile(path: string, referenced: Set<string>): void {
  const buffer = Buffer.alloc(SESSION_REF_SCAN_CHUNK_BYTES)
  let fd: number | undefined
  try {
    fd = openSync(path, "r")
    const decoder = new StringDecoder("utf8")
    let carry = ""
    let position = 0
    for (;;) {
      const bytesRead = readSync(fd, buffer, 0, buffer.length, position)
      if (bytesRead <= 0) break
      position += bytesRead
      const text = carry + decoder.write(buffer.subarray(0, bytesRead))
      collectSessionRestoreTextRefsFromText(text, referenced)
      carry = text.slice(-SESSION_REF_SCAN_CARRY_CHARS)
    }
    const finalText = carry + decoder.end()
    if (finalText) {
      collectSessionRestoreTextRefsFromText(finalText, referenced)
    }
  } catch {
    // unreadable session file — skip
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch {}
    }
  }
}

function collectSessionRestoreTextRefsFromText(text: string, referenced: Set<string>): void {
  const re = /"zapRestoreTextRef"\s*:\s*"((?:\\.|[^"\\])*)"/g
  for (;;) {
    const match = re.exec(text)
    if (!match) return
    const ref = parseJsonStringLiteral(match[1])
    if (ref) referenced.add(ref)
  }
}

function parseJsonStringLiteral(value: string): string | null {
  try {
    const parsed = JSON.parse(`"${value}"`)
    return typeof parsed === "string" && parsed ? parsed : null
  } catch {
    return null
  }
}

/**
 * Parse history.jsonl and collect every filePath referenced via the chosen
 * history ref field. Malformed lines are skipped. Missing file is fine —
 * empty set. Caller decides what to do with the set.
 */
function collectReferencedPaths(
  historyPath: string,
  field: "imageRefs" | "pastedContentRefs",
): Set<string> {
  const referenced = new Set<string>()
  if (!existsSync(historyPath)) return referenced
  try {
    const content = readHistoryTail(historyPath)
    for (const line of content.split("\n")) {
      if (!line.trim()) continue
      try {
        const entry = JSON.parse(line) as Record<string, unknown>
        const refs = entry[field]
        if (refs && typeof refs === "object" && !Array.isArray(refs)) {
          for (const [id, fp] of Object.entries(refs)) {
            if (!PLACEHOLDER_ID_RE.test(id)) continue
            if (typeof fp === "string" && fp) referenced.add(fp)
          }
        }
      } catch { /* malformed entry — skip */ }
    }
  } catch { /* unreadable — return what we have */ }
  return referenced
}

function isCorruptContentAddressedTextSidecar(path: string): boolean {
  const name = basename(path)
  if (!CONTENT_ADDRESSED_SIDECAR_RE.test(name)) return false
  try {
    const content = readFileSync(path, "utf-8")
    const hash = createHash("sha256").update(content).digest("hex")
    return `${hash}.txt` !== name
  } catch {
    return true
  }
}

function readHistoryTail(historyPath: string): string {
  const size = statSync(historyPath).size
  if (size <= HISTORY_REF_READ_MAX_BYTES) return readFileSync(historyPath, "utf-8")

  const start = Math.max(0, size - HISTORY_REF_READ_MAX_BYTES)
  const buffer = Buffer.alloc(size - start)
  const fd = openSync(historyPath, "r")
  try {
    let offset = 0
    while (offset < buffer.length) {
      const bytesRead = readSync(fd, buffer, offset, buffer.length - offset, start + offset)
      if (bytesRead <= 0) break
      offset += bytesRead
    }
  } finally {
    closeSync(fd)
  }
  const text = buffer.toString("utf-8")
  const firstNewline = text.indexOf("\n")
  return firstNewline >= 0 ? text.slice(firstNewline + 1) : ""
}

// ─── image-cache/ — loose, age-based prune ──────────────────────────

/**
 * Walk ~/.zapcode/image-cache/ and remove any file whose mtime is
 * older than CACHE_TTL_MS. Safe because filenames are content-hashes:
 * the SVG/URL producer (zapsdk/utils/image.ts) regenerates on miss.
 * Pending queues still need their cached files for recovery without fetching
 * or rasterizing their original sources, so retain those references.
 */
export function pruneStaleImageCache(pendingQueueRefs?: ReadonlySet<string>): PruneResult {
  const result: PruneResult = { deleted: 0, bytesFreed: 0 }
  try {
    const cacheDir = join(getAppDataDir(), "image-cache")
    if (!existsSync(cacheDir)) return result

    const referenced = pendingQueueRefs ?? collectPendingQueueImagePaths(getAppDataDir())
    const cutoff = Date.now() - CACHE_TTL_MS
    for (const entry of readdirSync(cacheDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      const fp = join(cacheDir, entry.name)
      try {
        const st = statSync(fp)
        if (st.mtimeMs >= cutoff || referenced.has(resolve(fp))) continue
        unlinkSync(fp)
        result.deleted += 1
        result.bytesFreed += st.size
      } catch { /* skip */ }
    }
  } catch (err) { result.skipped = describePruneError(err) }
  return result
}

// ─── unified entry point ────────────────────────────────────────────

/**
 * Run both prune passes. Call this once at App mount.
 * Returns combined stats for optional debug logging.
 */
export function pruneImageStorage(): PruneResult {
  // Both image stores honor the same queue ownership; scan the journals once.
  // An unreadable journal skips both passes rather than risk deleting its files.
  let queued: Set<string> | undefined
  let queueError: string | undefined
  try { queued = collectPendingQueueImagePaths(getAppDataDir()) }
  catch (err) { queueError = `pending-message journals unreadable: ${describePruneError(err)}` }
  const none: PruneResult = { deleted: 0, bytesFreed: 0 }
  const a = queued ? pruneOrphanedPasteImages(queued) : none
  const b = queued ? pruneStaleImageCache(queued) : none
  const c = pruneOrphanedPasteHistoryText()
  const skipped = [queueError, a.skipped, b.skipped].filter((reason): reason is string => !!reason)
  return {
    deleted: a.deleted + b.deleted + c.deleted,
    bytesFreed: a.bytesFreed + b.bytesFreed + c.bytesFreed,
    ...(skipped.length ? { skipped: skipped.join("; ") } : {}),
  }
}

function describePruneError(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
