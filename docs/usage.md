# CLI reference

[← README](../README.md) · [中文版](../README.zh-CN.md)

Download a native binary or install the package using the [quick start](../README.md#quick-start), then connect a provider. Examples below use `zap`; a downloaded binary retains its platform filename unless you rename it. With `bun link`, use `zapdev` instead.

## npm installation

Install Node.js 22+ and run `npm install -g zapagent`. The package downloads the matching native CLI, which already contains its runtime; no separate Bun installation is needed. Run `zap --watch` in your working folder.

If installation scripts were disabled or the binary download failed, `zap` retries the verified download at first launch. Initial setup requires access to GitHub Releases; subsequent cached launches can run offline. Building from source or using the TypeScript SDK still requires Bun.

## Native binary setup

Download the binary matching your OS and CPU from [GitHub Releases](https://github.com/JackCaow/zapagent/releases/latest). This is a terminal application, not a desktop installer. Keep it outside folders you ask agents to modify. See the [release guide](releasing.md) for checksums and signing details.

### macOS and Linux

Give the downloaded file permission to run, then start it from the folder you want to work with. For example, on an Apple Silicon Mac:

```bash
chmod +x /path/to/zap-macos-arm64
cd /path/to/your-workspace
/path/to/zap-macos-arm64 --watch
```

Replace the binary filename with your platform's filename. macOS binaries are not notarized; macOS may require you to approve opening the downloaded program in System Settings → Privacy & Security.

### Windows

Open PowerShell, switch to your working folder, and run the downloaded executable:

```powershell
cd C:\path\to\your-workspace
& "C:\path\to\zap-windows-x64.exe" --watch
```

Use `/connect` in the terminal interface to set up your model service, then enter your task. The browser view opened by `--watch` shows progress; interaction stays in the terminal.

## Usage

```bash
zap
```

Watch the current process in a local, read-only browser view:

```bash
zap --watch
zap --watch --watch-no-open
zap --watch -p "Inspect this project" --output-format stream-json --watch-linger 30
```

The graph updates live from runtime events: model requests, tool approval and
execution, internal subagents, external CLI process states, and final outcomes.
The URL is printed to stderr. It listens on `127.0.0.1` with a per-process access
token; treat the URL as private. Prompts, arguments and tool output are excluded.
Refresh and reconnect restore the view without running tools again. Headless
runs exit normally unless `--watch-linger` is specified (0–300 seconds).
`--watch-port` selects a local port; Watch cannot be combined with `--dev`, ACP,
or workflow commands. See the [runtime design and validation record](architecture/57-watch-runtime-observability.md).

## Getting Started

On first run, use `/connect` to add an AI provider:

```
/connect
```

Supported providers:

- Anthropic (Claude)
- OpenAI Chat Completions (`/chat/completions`)
- OpenAI Responses (`/responses`)
- Compatible endpoints using either OpenAI protocol

### Terminal themes

Enter `/theme` to browse color previews. Use the arrow keys to select a
theme, Enter to apply it, or Esc to close the picker. You can also enter
`/theme fjord` to switch directly. Zap saves the choice across restarts.

| Theme ID | Palette | Terminal background |
| --- | --- | --- |
| `tundra` | Moss green (default) | Dark |
| `fjord` | Glacier blue | Dark |
| `ember` | Burnt orange | Dark |
| `orchid` | Lilac violet | Dark |
| `obsidian` | Muted blue slate with amber and rose status colors | Near black (`#090b10`) |
| `github-dark-default` | GitHub blue and neutral grays | Near black (`#0d1117`) |
| `gruvbox-dark-hard` | Amber, olive and warm gray | Warm black (`#1d2021`) |
| `catppuccin-mocha` | Mauve, mint and soft pastels | Deep lilac (`#1e1e2e`) |
| `parchment` | Blue-green ink on warm paper | Light |

Choose a palette that matches your terminal's background. Zap uses it for
the interactive UI and new output, including code highlighting and diffs.
Text already printed to terminal scrollback keeps the colors it was printed with.

### Local Codex and Claude Code sessions

In the Zap terminal, open `/connect → New connection` and choose **OpenAI Codex
(ChatGPT)** or **Claude Code**. Each turn runs in the local agent. Zap displays
its messages, tool events and permission requests. The CLI owns its credentials,
model requests, available tools and account usage.

* **Codex.** Install the official CLI and the ACP adapter with
  `npm install -g @openai/codex @agentclientprotocol/codex-acp`. Run `codex login`
  or use Zap's Codex login picker, then choose a model with `/model`. The adapter
  starts Codex app-server locally. In Auto, Codex can write within its workspace
  during an interactive task. An escalation request goes through Zap's approval gate.
  Existing Zap Codex connections automatically use this route. If only Zap held
  a login before upgrading, sign in once with the official CLI. Zap ignores its
  old credential file. `zap auth status codex` checks the native login.
  **`zap auth logout codex` signs the local Codex CLI out too** and removes the
  old Zap credential file after successful logout.
* **Claude Code.** Install Anthropic's CLI and sign in directly using
  `claude auth login`. Select **Claude Code** in Zap or use `/agent claude-code`
  for this session. Zap starts the installed `claude` executable in stream-JSON
  mode and resumes its native session for follow-ups. Each user authenticates
  directly with Anthropic. [Claude Code authentication](https://code.claude.com/docs/en/authentication)
  · [Anthropic's conditions for embedding Claude Code](https://code.claude.com/docs/en/legal-and-compliance).

External agents run on the host and can perform actions under their own permission
rules. Zap checkpoints cover writes through its file handlers. Setting
`allowUnsandboxedCommands` to `false` blocks both agents. Zap saves the displayed
transcript. Restoring that transcript, starting a new conversation, or switching
agents starts a fresh native context. Codex applies sandbox mode changes in the current conversation before the next prompt.
Changing its model or reasoning effort starts a new native session.

For Zap's own tools, `/goal`, and `zap -p`, select an API connection in `/model`.
For noninteractive native usage, run `codex exec` or `claude --print`.
Image generation in a subscription session depends on the native agent's tools.
Previously saved image artifacts remain available in Zap history.

### OpenAI Responses API

In `/connect`, create or edit a connection and select **OpenAI Responses** at
**wire protocol**. Set the base URL to `https://api.openai.com/v1` (or your
compatible gateway's API base), then enter its API key and choose a model.
The SDK appends `/responses`; do not add it to the base URL yourself.
Existing connections keep their current protocol until you change it.

Saved connections use `"protocol": "openai-responses"`. `/effort high` is mapped
to `reasoning.effort`; other Responses options such as
`"reasoning": { "summary": "auto" }` may be set in `extraRequestParams` when the
chosen model supports them. Reasoning summaries depend on model/account support.

The adapter supports streamed text, reasoning summaries, parallel function calls,
image inputs, tool-result images, cached-token accounting, cancellation and
request/stream timeouts. It keeps conversation state locally with `store: false`
and replays returned reasoning items and assistant message phases, including
across tool calls. Function arguments are released to the executor only after a
successful terminal response. Token-limit truncation requests continuation without
executing unfinished calls; failed or disconnected responses report errors.

SDK consumers can import `OpenAIResponsesProvider` from `zapagent` with the same
connection options as `OpenAICompatibleProvider`. Responses does not support
`stopSequences`; supplying it produces an explicit error. Server-side conversation
IDs and background responses are not used; built-in hosted tools are not exposed
by this adapter. Existing Chat Completions and Anthropic connections are unchanged.

Protocol reference: [OpenAI Responses migration guide](https://developers.openai.com/api/docs/guides/migrate-to-responses).

## Updating

Run `zap update` to check for the latest stable version and confirm installation.
Use `zap update --yes` (or `-y`) for unattended installation. Network or install
failures return a nonzero exit code; cancelling leaves the installation unchanged.

The interactive CLI also checks in the background (24-hour success cache,
15-minute retry interval after failures). It does not delay startup. A newer
version appears above the input prompt. Enter `/update`, then press `y` to
confirm download, SHA-256 verification, installation and restart with the saved
session. Finish running tasks and queued messages before updating. Cancellation
or installation failure keeps the current session running.

Automatic installation supports global npm installations and standalone
macOS/Linux binaries. Local project dependencies, Bun-managed installations,
Homebrew/source builds and standalone Windows binaries show instructions for
updating with their original installation method. On Windows, use a global npm
installation for automatic updates. No elevation is attempted.

Set `ZAP_DISABLE_UPDATE_CHECK=1` to disable background checks. Background checks
also skip CI, headless output and ACP; explicit `zap update` still checks.

## Messaging while Zap works

Press **Enter** to send a follow-up after the current turn. On Zap's own agent,
**Ctrl+G** adds a correction to the current turn after its running tools finish.
The composer shows this shortcut when the current turn supports it. Use
**Esc twice** to stop the turn and pause its follow-ups. Your draft and
attachments stay in the composer.

Open **Ctrl+Q** or `/queue` to edit, move, or remove a message. Use `r` to
retry a failed send or continue a paused queue. If a connection drops before
delivery is confirmed, the queue keeps the original message for review. You
can view the transcript before deciding whether to send another copy.

## Slash Commands

| Command | Description |
|---------|-------------|
| `/update` | Confirm download, installation and restart with session recovery |
| `/help` | Show command reference |
| `/connect` | Set up provider & API key |
| `/model` | Search and switch models across all configured connections |
| `/theme` | Preview or switch terminal color themes |
| `/effort` | Set reasoning effort (`off`, `cycle`, or a provider value) |
| `/agent` | List conversation agents (`agy`, `codex`, `claude-code`); `/agent <id>` sends messages to that agent, `/agent zap` switches back |
| `/mode` | Choose Auto (default), Manual, or Bypass. Shift+Tab cycles Auto and Manual when idle. |
| `/permissions` | Manage project access and rules, and review recently blocked actions |
| `/sessions` | Browse saved sessions |
| `/queue` | Edit, reorder, or resume follow-up messages (also Ctrl+Q) |
| `/rewind` | Restore code, conversation, or both to a previous turn (empty prompt: Esc twice) |
| `/mem` | Browse memory (`list`, `show`, `forget`) |
| `/mcp` | Manage MCP servers |
| `/serper` | Set Serper web search API key |
| `/compact` | Summarize and compact conversation history |
| `/status` | Show session snapshot: provider, context, cache, MCP |
| `/new` | Start a new session |
| `/clear` | Clear the screen |
| `/copy` | Copy last output to clipboard |
| `/copy-input` | Copy last user input to clipboard |
| `/review` | Review code for bugs & security |
| `/commit` | Stage changes and create a conventional commit |
| `/init` | Generate AGENTS.md for this project |
| `/goal` | Run until independent acceptance and delivery, with no default usage or time limit; use `/goal help` for status, pause, resume, cancel, and budget controls |
| `/supertask` | Start, resume, abort, status, or watch a long-horizon task |
| `/exit` | Exit zapAgent (`/quit` and `/q` also work) |

Describe what you want to build or change. In Auto, Zap can make routine
edits and run commands in authorized projects. In Manual, Zap asks before
making changes or running commands. Use Shift+Tab at the prompt to switch modes.
Select Bypass in `/mode` to skip routine approvals. Press Shift+Tab from Bypass
to return to Auto.
Say “review this first without editing” to ask the agent for analysis only.

In Auto, the agent organizes its work and reports progress through actual
changes and checks. Goals show execution and independent verification status.

Open `/permissions` to manage project access in **Workspace**. Use **← / →**
to switch to **Rules** or **Recently blocked**. In Rules, press **f** to filter
by Allow, Ask, or Deny. Recently blocked shows denials from the current
conversation, newest first, including after compaction or session restore.
In Workspace, you can save project access, make the session read-only, or
forget the saved decision. Saved project access lives in
Zap's user data and is bound to the directory's identity. Locally executed
Shell commands need an approval or a matching user command rule, including
in Bypass. Zap can remember a literal command in the project root. Saving
project access enables the project's saved command rules. Shell requests
forwarded by another agent are approved one call at a time. Repository
settings can restrict these calls. A local command approval covers the whole
invocation, including scripts it runs, with your account's file and network access.
Headless `acceptEdits` runs ordinary local Shell commands in the existing
offline sandbox. Use `--allowed-tools bash` when a trusted automation needs
the configured network access. Explicit Ask and Deny rules still apply.

Claude Code and `/agent codex` show the last cached model on startup, then
refresh it from the installed CLI in the background. Once a conversation starts,
the model reported by the live agent takes precedence. Model metadata is cached
in Zap's user data, scoped to the workspace and runtime configuration.

Codex uses native workspace access in Auto. In Manual, Codex asks Zap to
approve edits and commands that need additional access. Read-only operations
can proceed directly. Claude Code routes approvals to Zap and resumes the
native session between turns. In Manual, it asks before writing files or running Bash.
Writing subagents in Zap keep their private workspaces and use the parent's
approval flow.

If a Codex edit waits without a Zap prompt, check Codex's `PermissionRequest`
hooks. Codex can run a hook before sending the approval to Zap. A hook that
waits for a response in another app can keep the prompt from appearing here.
For `/agent codex`, you can pass a session-only hook override in the existing
`acpAgents` entry for `codex` as `env.CODEX_CONFIG`. For example, set it to
`{"hooks":{"state":{"/absolute/path/to/hooks.json:permission_request:0:0":{"enabled":false}}}}`
using the key of the external approval prompt you want to turn off for that
adapter. For a Codex subscription connection, pass the same `CODEX_CONFIG`
when launching Zap. Only override hooks that solicit a duplicate approval.

The footer shows output speed as `105.4 token/s` for the latest root model request. `~` marks a live estimate (streamed characters ÷ 4); provider-reported output usage calibrates the final rate. Timing starts at first output and excludes tool execution. Missing usage keeps the estimate; non-streaming or very short responses may have no rate. In a local agent session, streamed chunks show an estimated rate. Buffered replies with reported output tokens show `avg` over the full turn, including tool time. When the agent reports its context window, the footer shows used tokens, capacity and percent occupied.

`/model` opens on the current provider and model. Use **← / →** to switch
provider tabs, **↑ / ↓** to highlight a model, and **Enter** to activate it.
Each tab remembers its highlighted model while the picker is open. The **Anthropic
(Claude Code)** tab lists the choices reported by the local Claude CLI.
Selecting one activates Claude Code and requests that model on later turns in Zap.
`Current` reflects the model the CLI reports for the conversation.

On saved connections, the endpoint appears above the list and capabilities
appear below it for the highlighted model. Press `/` to search that tab.
Choose **All** to search across saved connections,
or `p` to jump directly to a provider. Discovery runs independently per connection,
and saved IDs remain available offline. Metadata (`m`), context (`c`), and manual
entry (`t`) use the selected connection. In **All**, manual entry asks for a
connection first. During setup the picker stays on the new connection.
[Terminal recording](recordings/model-aggregation.cast).

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Enter` | Send message |
| `Shift+Enter` | New line — Ghostty / Kitty / iTerm2 / WezTerm / Warp |
| `\` + `Enter` | New line — universal (works in Apple Terminal too) |
| `Ctrl+C` | Cancel running agent / exit |
| `Ctrl+L` | Clear screen |
| `Ctrl+Q` | Manage follow-ups without replacing the current draft |
| `↑ / ↓` (or `Ctrl+P / Ctrl+N`) | Walk prompt history (per-project, prefix-filtered, edge-aware in multi-line buffers) |

Messages sent during a task queue as separate subsequent turns. In `/queue`, use
`e` to edit, `x` to delete, `[`/`]` to reorder, `s` to Steer the active task, and
`q` to toggle the default between Queue and Steer. Steering waits for a complete
tool-result boundary and shares the active run's budget. Editing preserves the
original draft; Esc cancels the edit. Failed or recovered messages stay held for
transcript review and explicit `r` retry; accepted input is never automatically
resent after an API failure. Queue storage is private and bound to each session.

## Built-in Tools

The agent has access to the following tools:

- **Filesystem** — read, write, edit files
- **Glob / Search** — find files and search content
- **Shell commands** — run terminal commands
- **HTTP** — make web requests
- **Web search** — search the web
- **Document reader** — read PDFs, Word docs, and more
- **MCP** — connect external tools via Model Context Protocol

## Environment Variables

Use `/connect` for interactive provider setup. For a new configuration, copy
[`.env.example`](../.env.example) to `.env` and set all three bootstrap values:

```env
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=your_key_here
MODEL=your_model_id
```

The bootstrap requires `OPENAI_BASE_URL`; setting a key alone does not create a
provider. These names also apply to compatible endpoints. For Anthropic, use
`/connect`. Existing saved provider settings take precedence over bootstrap values.
Never commit `.env`.

| Variable | Purpose |
|---|---|
| `ZAPCODE_DATA_DIR` | Override the data directory (default: `~/.zapcode` on macOS, `${XDG_DATA_HOME:-~/.local/share}/zapcode` on Linux, `%APPDATA%\zapcode` on Windows). Affects config, sessions, logs, image cache, memory, background task output, and tool-result storage. Useful for CI, sandboxed runs, and per-environment isolation. |

## Permissions and sandbox approvals

When a Bash command requests to run outside the OS sandbox, the approval menu
supports **this command**, **this session**, or **this project**, plus deny.
Session consent ends on `/new` or session restore. Project consent is bound to
the canonical working directory and stored under the user data directory at
`permissions/projects/<directory-hash>/settings.json`; other clones do not inherit
it. View or revoke `SandboxEscape(*)` in `/permissions`. Project consent also
applies to headless runs from that directory. Repository settings and ordinary
`Bash(*)` rules cannot grant sandbox escape. Explicit deny/ask rules, one-time
approval for dangerous commands, plan mode, and execution-backend restrictions
continue to apply. Choosing a scope authorizes subsequent outside-sandbox commands
in that scope, with full access to host files and network.

Ordinary file, image, document, search and directory reads run without approval,
including paths outside the project, unless an explicit deny/ask rule applies.
Execution-backend filesystem restrictions still apply independently.

**Don't ask again** saves a capability rather than a tool name. An edit inside
the project saves `Capability(fs.write:**)`, which covers every file-editing tool
anywhere in the project; deletes, moves and paths outside the project still ask.
Network requests are remembered per host (`Capability(net.write:api.github.com)`)
and read-only MCP tools per server (`Capability(external.read:mcp:<server>)`).
Deny/ask capability rules apply to the whole family, for example
`Capability(net.read:*.example.com)` as deny also blocks writes to those hosts.

On macOS the sandbox proxy only reaches an allowlist (package registries, git
hosts, common CDNs, plus `sandboxNetwork.allowedDomains`). A Bash command that
needs another host declares it in `network_destinations`; the prompt asks once
per host, **don't ask again** saves `Capability(net.write:<host>)` (the proxy
filters by host, so the command can send as well as receive), and the command
stays inside the sandbox. Only your own grants widen the proxy: this session,
`/permissions` project grants and user settings, never a repository's
`.zapcode/settings*.json`. Hosts in `sandboxNetwork.deniedDomains` are refused
even in bypass mode. Capability rules govern declared hosts only; hosts already
on the allowlist are controlled by `sandboxNetwork`. When a host registers
`http_request`, it does not follow a redirect to another host when the request
has a body. For Bash, a `cd` into a project folder and stdin filters such as
`| tail -20`, `| head -5` or `| grep pattern` do not need their own rule when
they accompany an allowed command. Explicit deny/ask rules still apply to them.

Calls that need no approval keep running while a prompt is open. Waiting calls
are re-checked when their turn comes, so one **don't ask again** clears the rest
of the same kind. When you decline a request, the agent is told not to retry it,
and the identical call is refused without a new prompt until your next message. After you approve the same thing once twice in a
session, the prompt points out that option 2 remembers it.

In the TUI, before multi-step work the agent may call `request_capabilities` to
ask once for what it will need, for example edits under `src/**` and access to one
API host.
Approving saves exactly those capability rules for the session or project; deny
and ask rules still win, and shell commands or running outside the sandbox
cannot be requested this way.

Saving a new project or reference memory note does not ask. Updating an
existing note, pinning one, superseding others, global user/feedback memory and
`memory_merge` still do.

For ordinary tools, open `/permissions` and press `a` to select multiple tools,
choose entire tools, a folder and its descendants, or a project-relative file
glob / Bash command pattern, then review and save for this session or project.
Folder scopes accept relative, absolute and `~/` paths and include future files.
Press `d` on a file approval prompt to prefill its folder and select tools, or
`g` to customize any supported scope. Read/edit groups expand into exact
currently registered tool names; future MCP tools do not inherit the grant.
All session tool grants expire on `/new` or session restore. New project grants
use the same host-owned data directory as sandbox consent; existing repository,
personal and global rules remain readable. Across sources and in both TUI and
Headless, explicit **deny wins over ask, and ask wins over allow**, including
`--allowed-tools` and bypass mode. See [authorization design](architecture/57-tool-authorization.md).

## Optional VM runtime

> **Currently disabled.** zapVM moved to [its own repository](https://github.com/JackCaow/zapVM)
> and VM execution is switched off in zap (`VM_EXECUTION_ENABLED` in
> `src/execution-environment.ts`). Commands always run on the local backend; `executionBackend: "vm"`
> and `ZAPCODE_EXECUTION=vm` are ignored with a notice, and Goal `--install=npm` / `--check`
> are unavailable. The rest of this section describes the runtime for when it is re-enabled.

Local OS sandboxing is the default; it does not require a running VM. Set `executionBackend: "vm"` or `ZAPCODE_EXECUTION=vm` to opt in after provisioning a compatible runtime and image.

The optional VM runtime targets macOS (x64 / arm64), Linux (x64), and Windows (x64 via
Git Bash / MSYS). For VM execution, Linux needs KVM, cgroup v2, and systemd 254 or newer. Windows
needs an Administrator install terminal and Windows build 20348 or newer with
Hyper-V/HCS enabled. macOS needs Apple Virtualization.framework support.

The signed Guest image advertises its execution contract to Zap. Current
images include Python/pip/virtualenv, Node/npm, jq, ripgrep, zip and unzip.
The Guest root filesystem remains read-only; Zap tells the model to use
project-local environments such as `.venv` and `node_modules` instead of OS
package managers or temporary runtime bootstraps. The project workspace is
executable inside the VM, while `.git` and `.zapcode` remain read-only and
non-executable for Guest commands.

The release workflow builds independent Host Runtime images (`host-runtime`),
not images with an embedded Agent. Cloud/Web deployments are a separate delivery
mode and must supply their own Resident Agent runtime and validate its execution
contract. The normal local `zap` command remains host-orchestrated.


## Goal completion

Goals run in the current session by default: planning, tool calls, child agents, independent verification, delivery and blocked reasons appear in the same transcript as normal tasks. `/goal resume` also attaches to the current session. Use `/goal <objective> --background` (or `zap goal <objective> --background`) to start detached, `/goal resume [id] --background` to resume detached, or `/goal background` to hand off the active foreground Goal at its next safe phase boundary. Status, pause and cancel controls remain available while a foreground Goal is running. Esc/Ctrl+C request a pause and the session stays busy until its owned processes are sealed.

A default Goal uses the current workspace and ordinary task execution: shell/network access, permissions, checkpoints and writing subagent isolation stay the same. No full-tree snapshot is required before planning. Foreground work continues the current conversation; background work maintains its own conversation. In the TUI, change the session permission mode before starting/resuming a Goal; a conflicting per-Goal mode is rejected. Changes are made in place and are not automatically rolled back on failed acceptance. `--artifact` explicitly retains the older isolated artifact workflow.

Foreground Goals show tool progress, a brief acceptance conclusion and the delivered Markdown result. Planner/verifier JSON and delivery metadata stay in internal records instead of appearing as chat replies. Leaked DSML protocol tags are filtered from displayed assistant content; ordinary JSON code blocks and tool output remain intact.

Independent acceptance is read-only, has no network tools, and uses bounded observations and relevant file/directory evidence, rechecking recorded paths for drift. A recorded directory freezes only the entries it listed: unrelated new files do not invalidate the evidence, but a listed entry that disappears or changes type or link target does. Dangling links elsewhere in the workspace do not block unrelated tasks. An interrupted ordinary turn without a confirmed terminal outcome requires reconciliation rather than automatic replay of possible side effects.

Goal is objective-driven: a worker response or a green self-test does not complete the Goal. Failed task checks trigger another repair; failed final acceptance creates corrective work from the integrated result and repeats independent acceptance before delivery. Accepted tasks are retained.

New Goals have no default cumulative token, model-call, tool-call or elapsed-time limit. Usage is still recorded across planning, workers, children, repairs and verifiers. Use `/goal status`, `/goal pause` or `/goal cancel` to inspect or interrupt a run. Existing Goals retain their previously configured limits; `budget extend` continues to apply to those bounded runs.

As in an ordinary task, a tool call refused by the permission workflow is reported to the model and does not by itself fail the turn; it is recorded for the verifier, which waits for user input when acceptance depends on it. Execution errors, turns blocked on permissions, uncertain process sealing and indeterminate verification remain explicit blocked or awaiting-acceptance states. They never count as completion or authorize an unsafe retry. Individual requests and commands still have execution timeouts.

Optional user limits can be set when starting a Goal, for example `/goal Produce the report --tokens=2000000 --minutes=120`. Omit these flags for no cumulative limit. Token-limited Goals reserve up to 5% (at most 50,000 tokens) for verification/finalization. Limits also support `--model-calls`, `--provider-attempts`, and `--tool-calls`. A limit is not evidence of completion.

A new foreground message pauses a TUI Goal from the same chat at its next sealed phase boundary. Use `/goal resume` to continue. Other chats and standalone CLI Goals are unaffected. Plan-only permissions stop after planning.

Goals stop automatic continuation on repeated unchanged failed evidence (`GOAL_NO_PROGRESS`). The frozen result is retained for inspection. Structured-result formatting failures receive at most two read-only correction attempts; indeterminate verification can be explicitly resumed against the same candidate without rerunning development. Previous verification records remain immutable. See [Goal architecture](architecture/61-goal-continuation.md).
