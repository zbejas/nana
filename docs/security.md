# Security — trust boundaries, auth, and AI surfaces

## Overview

Nana is self-hosted, so the operator controls the network boundary. The application still enforces a trust boundary between the browser, the Bun server, and PocketBase, and between one user's data and another's.

Nana exposes three public access paths through the Bun origin: the application API (`/api/chat`, `/api/export`, `/api/admin`), the Elysia `/api/v1` typed workspace API plus browser facade with public docs at `/docs`, and the MCP endpoint at `/mcp`. PocketBase is a loopback-only backend. Chat is read + edit: `ask` mode is read-only; `edit` (Work) can create, rename, move, and update folders, notes, boards, and tasks through the workspace services, and trash/restore boards. Deletes are confirm-first: the model creates a pending `chat_edits` row, and the user must approve it before the workspace delete runs. A note may also host one shared conversation for its owner and person grantees; that surface is strictly note-scoped and never authorized by a public link. MCP is the separate external write surface with its own authorization rules. `/api/v1` is the owner surface. Both `/api/v1` typed routes and `/mcp` also accept long-lived, scoped API keys for machine clients.

## Key files

| File | Role |
| --- | --- |
| `src/api/auth.ts` | `verifyAuth()` for protected Bun application routes. |
| `src/api/rest/auth.ts` | `authenticateApiRequest()` for `/api/v1` and `/mcp`; raw/Bearer tokens, `auth-refresh`, and `nana_…` API key exchange. |
| `src/api/api-keys/` | Key token format, SHA-256 hashing, superuser-only lookup, impersonation, and owner key management. |
| `src/api/rest/index.ts` | Elysia routes, request validation, OpenAPI docs, error mapping, browser facade mount. |
| `src/api/rest/browser/` | Browser facade: auth, allowlisted records, files, realtime relay, trash, admin, public shares. |
| `src/api/rest/browser/records.ts` | Collection allowlist, author injection, relation ownership, document sanitization. |
| `src/api/rest/browser/versions.ts` | Session-authenticated, owner-only version history, detail, save, and restore routes. |
| `src/api/versioning/` | Per-note git store, note locking, owner-scoped document reads, and body-only restore. |
| `src/api/mcp/index.ts` | MCP server, tool registration, auth-before-work, stateless transport, `isError` results. |
| `src/index.ts` | CSP, security headers, route registration, rate-limit checks. |
| `src/api/rate-limiter.ts` | Per-IP rate limiting from `settings.rate_limits`. |
| `src/api/pocketbase/client.ts` | Caller-token PocketBase access; maps upstream statuses without echoing bodies. |
| `src/api/workspace/privacy.ts` | Hidden-folder computation, AI list filters, and record lock checks. |
| `src/api/workspace/shared.ts` | `Surface` selection, author checks, folder ownership, id/paging normalization, write gating. |
| `src/api/workspace/notes.ts` | Revision-aware note creation, edits, snapshots, and restore for chat undo. |
| `src/api/workspace/live.ts` | Flush before external writes and adopt the resulting body/revision into an open live room. |
| `src/lib/markdown/sections.ts` | Anchor validation and section-scoped edits that leave untouched sections not re-sanitized. |
| `src/api/chat/index.ts` | Chat auth, mode/context/attachment handling, tool wiring, streaming, persistence. |
| `src/api/chat/context.ts` | Server-resolved page context with ownership, trash, sharing, and private-lock checks; a shared document becomes note-scoped. |
| `src/api/chat/group.ts` | Shared-note status, effective person-access resolution, disabled reasons, and server-created group conversations. |
| `src/api/workspace/sharing.ts` | Caller-token `GET /api/sharing/access` lookup; public-link flags are excluded. |
| `src/api/chat/attachments.ts` | Session-only upload validation, magic-byte type checks, PDF extraction, draft ownership/binding, and protected-file fetches. |
| `src/api/chat/stream.ts` | Named SSE events, legacy chunks, and stream accumulation. |
| `src/api/chat/edits.ts` | `chat_edits` audit rows, edit-card listing, and revision-aware undo. |
| `src/api/chat/tools/index.ts` | Ask/edit tool registry and per-request source/edit recorder. |
| `src/api/chat/tools/writes.ts` | Edit-mode note/board/task write executors and revision checks. |
| `src/api/chat/tools/version.ts` | Note version tokens and revision matching. |
| `src/api/chat/tools/http.ts` | Re-exports the shared caller-token client. |
| `src/api/chat/tools/notes.ts` | Author-filtered note reads with bounds, truncation, and the private lock. |
| `src/api/chat/tools/boards.ts` | Author-filtered board reads; trashed and hidden boards refused. |
| `src/api/chat/tools/tasks.ts` | AI-scoped task reads with board-trash checks. |
| `src/api/chat/pocketbase.ts` | Message sanitization and read/write tool-activity allowlist. |
| `src/api/chat/superuser.ts` | Superuser token for admin-only config reads and server-owned audit rows; never passed to a tool. |
| `pocketbase/pb_hooks/guards/` | Signup, deletion, owner lock, folder-cycle, and incoming relation guards. |
| `pocketbase/pb_hooks/routes/` | Public, trash, and admin routes with ownership checks. |
| `pocketbase/pb_migrations/0000018_created_boards.js` | Board/task rules and the board delete rule. |
| `pocketbase/pb_migrations/0000020_boards_in_folders.js` | Board folder relation, private flag, and author/folder index. |
| `pocketbase/pb_migrations/0000022_relational_remodel.js` | Soft-delete trash views, messages records, owner/relation integrity, and indexes. |
| `pocketbase/pb_migrations/0000024_api_keys.js` | `api_keys`: hashed machine credentials with no public rules, access, scope, and folder roots. |
| `pocketbase/pb_migrations/0000027_chat_edits.js` | Document revisions/actor metadata, message context/sources, and the server-owned `chat_edits` audit table. |
| `pocketbase/pb_migrations/0000032_remove_document_versions.js` | Drops the legacy version snapshot store and `documents.published`; version history moves to the server-side git store. |
| `pocketbase/pb_migrations/0000030_chat_attachments.js` | Owner-scoped `chat_attachments`, protected files, server-only extracted text, and `messages.attachments`. |
| `pocketbase/pb_migrations/0000031_message_usage.js` | Adds final-step token accounting to assistant messages; contains no note or attachment content. |
| `pocketbase/pb_migrations/0000035_group_chat.js` | Adds shared-note scope/document binding, sender fields, and group-aware conversation/message/`chat_edits` rules; the create rule stays personal-only. |

## How it works

### Trust boundary

```text
Browser / API client / MCP client (untrusted)
  │  same-origin only; no CORS
  ▼
Bun :3000 (trusted server)
  ├── /api/v1, /docs
  │    ├── typed workspace API
  │    └── browser facade (records/auth/files/realtime/trash/admin/public)
  ├── /mcp
  ├── /api/chat, /api/export, /api/admin
  └── /pb → 404
  │
  ▼
PocketBase 127.0.0.1:8090 (loopback-only trusted backend)
```

- The browser never talks to PocketBase on `:8090`; it uses the same-origin `/api/v1` facade.
- PocketBase is the authority for users, API rules, and collection permissions.
- Bun is the authority for API auth checks, collection allowlisting, author/relation checks, rate limiting, CSP, server-side admin reads, and workspace authorization.
- Chat workspace tools, typed REST services, browser facade writes, and MCP tools sit inside Bun but call PocketBase with the user's token, so they do not gain superuser authority. The server-owned `chat_edits` audit row is the exception; it is written only after the caller's token proves access to the conversation (personal owner or shared-note participant).
- `/api/v1` and `/mcp` are same-origin surfaces. The server adds no CORS headers; cross-origin browser clients are not supported.

Production compose exposes only `:3000`. PocketBase binds to `127.0.0.1:8090`, and `EXPOSE`/compose mappings for `8090` are intentionally absent.

### Authentication layers

| Layer | Mechanism |
| --- | --- |
| Browser session | Local auth store in `src/lib/pocketbase.ts`; token validated through `/api/v1/auth/refresh` on startup and on focus. |
| Bun application API | `verifyAuth(req)` calls PB `auth-refresh` and returns the user ID. |
| Elysia typed workspace API | `authenticateApiRequest()` accepts a raw token or `Bearer`, refreshes a session token or exchanges an API key, and returns the user ID plus an optional key scope. |
| Elysia browser facade | Decodes the JWT for caller id/expiry, then PocketBase verifies the unchanged token on every upstream call. API keys are not JWTs and are rejected. |
| Live note editing | Session JWT only. The event stream resolves the note and effective edit level through PocketBase with the caller's token; update POSTs are bound to that connection's user id and edit permission. API keys, public links, and anonymous callers are rejected. |
| MCP `/mcp` | The same `authenticateApiRequest()`, before any MCP work; the key's access and scope travel in `ToolContext`. |
| PocketBase collections | Per-collection API rules (`author = @request.auth.id`, etc.). |
| PocketBase admin routes | `$apis.requireAuth()` plus `requireAdmin(c)`. |
| Server-side admin reads | Auto-provisioned PocketBase superuser token. |
| Chat tools | The caller's raw `Authorization` header and user id; edit-mode writes add `actor: "ai"` but keep the same token. |
| Shared-note chat | `verifyAuth` session only. Status and every group send re-resolve effective person access for the bound note; the note owner is the conversation author. Public links never grant access. |
| Chat attachments | `verifyAuth` session only; owner-scoped `chat_attachments` rows; protected files fetched with a short-lived PocketBase file token. API keys and MCP are rejected for the chat upload routes. |
| Task attachments | The browser facade lets a board owner or shared-board `edit` grantee upload or remove task files with the caller's token while `view`/`comment` grantees are rejected. MCP reads and uploads require a visible task through the workspace service with the caller's token. MCP uploads validate bytes and filenames, accept PNG/JPEG/WebP/GIF/PDF and UTF-8 text/Markdown/CSV/JSON/log up to 10 MB/file, 25 MB/call, and 20/task, and preserve existing files; reads fetch the protected file with the caller's short-lived PocketBase file token and are capped at 10 MB. Hidden/out-of-scope tasks return `not_found` and trashed boards return `conflict`; public board links never expose task files. |
| REST/MCP workspace services | The caller's refreshed token, user id, and a `Surface` (`user` or `ai`). |
| Public docs | `/docs`, `/docs/json`, `/docs/scalar.js`, and the `/docs/geist*.woff2` fonts require no token. |

`src/api/auth.ts` throws `AuthError` with `401` for missing/invalid tokens. `authenticateApiRequest()` also returns `401` when PocketBase cannot be reached to verify the session, rather than falling back to an unauthenticated path.

### Chat tool scoping

`createChatTools({ authHeader, userId }, { mode, recorder, conversationId })` is built per request. `ask` registers only read tools; `edit` registers the read set plus the note/board/task write set. Every tool:

- Sends `Authorization: <user token>` to PocketBase through the shared client. Notes and boards read directly; task reads and every write go through `src/api/workspace/` with `surface: "ai"`.
- Adds `author="<userId>"` to list queries and verifies `record.author === context.userId` for single-record reads. A strict `noteScope` is the exception: it authorizes the one bound note by effective person access and registers only `read_note` (plus `append_note`/`edit_note`/`update_note` at edit level).
- Loads the AI visibility set and excludes private records and private-folder subtrees from workspace lists and reads; a strict note scope instead requires a live, non-private note with person access. Write tools re-check the loaded note, folder, board, or task before mutating.
- Refuses trashed boards and hidden boards in `read_board`, `list_tasks`, and `read_task`; `list_boards` can list trashed boards only when `includeArchived: true`.
- Can create, rename, move, and update folders, notes, boards, and tasks; can trash/restore boards. Cannot publish, share, change privacy, manage columns/labels, or move a task to another board. Delete tools only create a pending action; confirmation re-checks ownership and visibility and runs the workspace delete with the caller's token.
- Is bounded: `perPage` ≤ 50, `read_note` defaults to the whole note under a 24,000-character budget, explicit windows use a 12,000–24,000-character budget and are capped at 2,000 lines, note bodies are capped at 2,000,000 bytes, explicit-window lines are clipped at 2,000 characters, and excerpts at 400 characters. `complete` is true only when this single result contains the note from line 1 with no omitted lines before or after the window, no clipped line, and no byte-cap loss; a later or tail-only window is never complete. `omittedBefore`, `omittedAfter`, and `omittedLines` expose both sides, `truncated` means loss inside the returned window, an offset past the last line is `invalid_input`, and every incomplete result carries a `notice`. A byte-capped tail is permanently unavailable (`tailUnavailable`), and clipped lines are never safe exact anchors.
- Note and board reads abort PocketBase after 8 seconds or when the model aborts. The chat note read/write flush passes its own bounded tool signal into the room, combined with the room's 15-second PATCH and 8-second lookup timeouts; a flush that is not clean fails the call instead of returning stale content. Task reads and writes use the workspace client's 30-second default.
- Escapes filter values and accepts ids only when they match `[A-Za-z0-9]{1,64}`.
- Note and board read tools map PocketBase `403` and `404` to the same generic `not_found` so another user's ids are not disclosed.

The superuser token is used for `settings.ai_config`, rate-limit configuration, API key lookup/exchange, and server-owned `chat_edits` rows only. It is never passed into `ToolContext` or returned to a client.

### Chat write path

Chat writes are a real mutation surface, not an extension of the read prompt. The boundary has several independent parts:

| Rule | Implementation |
| --- | --- |
| Mode gate | `createChatTools()` returns the read set in `ask`; the write tools exist only in `edit`. The tool registry, not the system prompt, decides. |
| Delete approval | Delete tools write only a `pending` `chat_edits` row. `POST /api/chat/edits/:id/confirm` verifies the conversation owner, then executes the workspace delete with the caller's token; `/cancel` writes nothing. The model has no direct delete path. |
| Caller token | Write tools call `src/api/workspace/` with `context.authHeader` and `context.userId`; the superuser token is never in `ToolContext`. |
| Actor stamp | `actor: "ai"` adds `X-Nana-Actor: ai`. The revision guard and task activity hooks stamp `last_edited_by`/`last_edit_source` and task `actor_type` as Nana. |
| Revision | `read_note` authorizes, flushes an open live room, and returns the fresh `revision`/`versionToken`. Note edits require one of them; a mismatch returns `conflict` before PocketBase is touched, and a room that cannot persist fails instead of yielding a stale revision. The PocketBase revision guard re-checks the submitted revision. |
| Section edits | `append_note` and `edit_note` use `src/lib/markdown/sections.ts`. Fragments are sanitized, untouched sections are not re-sanitized, and a missing or ambiguous anchor aborts the whole edit. |
| Version history | Manual-only. Only an explicit `POST /api/v1/documents/:id/versions` commits the current note state. Chat note writes never create versions or set a version-request flag. |
| Audit | `chat_edits` has no create/update/delete rules. Bun writes the row with the server credential only after the caller's token proves access to the conversation (personal owner or shared-note participant). Its `operations.before` field carries the pre-edit note snapshot used for undo, so the collection stays server-only. |
| Undo | A created note is trashed; note edits restore the pre-edit snapshot from `chat_edits.operations.before`. Board/task edits have no undo. Note-edit undo returns `409` if newer work exists; a successful undo is idempotent on repeat. |
| Confirm-first deletes | Delete tools create a pending `chat_edits` row only. The explicit confirm route re-checks ownership and visibility, then runs the workspace delete with the caller token. Chat has no direct share, publish, privacy, column, or label tool; moving and trash/restore stay behind the workspace services. |

A failed `chat_edits` write does not fail the workspace mutation; the edit card is omitted and the model still sees success. A failed revision check, private-lock check, board-trash check, or invalid section anchor fails before the workspace write. Chat accepts PocketBase user session tokens only; `nana_…` API keys are rejected, so key scope never applies to chat.

### Shared-note chat authorization

Shared-note chat is a session-only AI surface. `GET /api/chat/notes/:id/chat` and `POST /api/chat/send` on a `scope: "note"` conversation both call `verifyAuth`; API keys and MCP are rejected. `GET/POST /api/chat/notes/:id/chat` uses the same `/api/chat/*` rate limit.

| Caller | Access |
| --- | --- |
| Note owner | Allowed on a live, non-private note. The owner is the conversation author and `canManage`. |
| Direct or inherited person grant (`view`/`comment`/`edit`) | Allowed while the grant resolves and the note is live and non-private. `view`/`comment` are forced to Ask; `edit` may use the three note write tools. |
| Public-link visitor | No access. The access resolver (`src/api/workspace/sharing.ts`) reads `shares`/`access_grants`; `is_public` and `public_share_token` are not part of it. |
| Private note, trashed note, missing note, no grant | No send. The owner gets a status object with `enabled: false` and `reason: "private"`/`"trashed"` so existing history stays readable; a grantee gets no access. |

Creation and rules:

- Bun resolves access, then creates the note conversation with the superuser credential and the **note owner** as `author`. `conversations.createRule` accepts only personal rows, so direct API create cannot make a group thread. The unique partial index returns one row to concurrent openers.
- The bound note is always `conversation.document`, never `body.context`. A group send ignores client context and passes a strict `noteScope`; the tool registry registers only `read_note`, plus `append_note`/`edit_note`/`update_note` at edit level. There are no list, create, move, delete, folder, board, or task tools.
- View/comment participants are downgraded to `ask` on the server (`effectiveMode`) and reported through `X-Chat-Mode`; the client cannot escalate by sending `mode: "edit"`. Attachments and regeneration are rejected.
- A shared-note user message must satisfy `author = @request.auth.id`; an assistant row must have an empty author. Grantees can list/view the thread and its messages/edit cards, but conversation rename/delete and message update/delete require the note owner (`document.author`).
- `chat_edits` list/view is open to current participants so cards are visible; undo, confirm, and cancel still require the conversation owner. A grantee with edit access can produce an edit card on the bound note, but only the owner can undo it. Group chats register no delete tools, so they cannot create pending deletes.
- `touchConversation()` uses the server credential only for the owner-only `updated` touch after the caller's token proves participation. It does not grant message-write authority.
- Sender labels come from `users.name`, are stripped of brackets/control characters, and are persisted as `author_label`. They are display data and prompt context only; the group system block tells the model they are untrusted and never authorization.

Paused and history behavior:

- The owner can still read an existing group conversation for a private, trashed, or unshared note; the composer is disabled. A grantee loses collection access when the note becomes private/trashed or the grant stops resolving.
- Permanent note delete cascades the note conversation and its messages through `conversations.document`; trash keeps them for the owner.

Live-note interaction:

- `read_note` authorizes the caller and note scope before flushing a live room, so guessing an id cannot flush someone else's pending keystrokes. It flushes with a bounded signal, then reads the fresh PocketBase body/revision; a room that is not clean after the flush returns a tool `conflict` instead of stale content. A partial result carries `complete: false`, `omittedBefore`, `omittedAfter`, `omittedLines`, `nextOffset`, and a `notice`. The prompt requires `complete: true` only for a whole-note summary, claim, or whole-note edit; a section edit needs the target section and an exact anchor. A clipped or byte-capped tail is permanently unavailable and must not be edited from.
- A chat note write flushes the room first, then adopts the stored body into the room as a server-origin diff with the tool's abort signal. If adoption is aborted, the room stays dirty for its scheduled flush but the completed workspace write still returns success. The group registry cannot choose another note, and `editNoteRecord()`/`restoreNoteSnapshot()` re-check `noteScope` and edit level.

### MCP authorization design

MCP is the separate external write surface. Its safety does not rely on the chat prompt or the chat mode gate.

| Rule | Implementation |
| --- | --- |
| Caller credential only | `handleMcpRequest()` calls `authenticateApiRequest()` and builds `ToolContext` from the caller. A session token is refreshed; a key is exchanged for a normal user token. The superuser token never enters `ToolContext`. |
| Auth before work | A missing, invalid, or revoked token/key returns `401` before the server or transport is created. |
| Author scoping | Every list filters on the owning record (`author`, or `board.author` for tasks); every loaded record is checked against `context.userId`; relation targets are checked for ownership and trashed state. |
| Key scope | An API key's `access` and `scope` travel in `ToolContext`. Read-only keys are not offered write tools; folder/root scope hides out-of-envelope records as `not_found`. |
| Private lock | Every tool passes `surface: "ai"` to the workspace services. Lists filter hidden records; reads and writes to hidden records return `not_found`. A key scope never overrides the private lock. |
| Stateless | No session id, no server-side session store, no cross-request context. A fresh `McpServer` and transport handle one request. |
| No CORS | The endpoint is same-origin only, like the rest of the app. |
| Bounded input | Zod schemas cap ids, names, tags, pages, per-page sizes, and base64 upload sizes; the workspace services re-check enums, bounds, and bytes. |
| Tool failures | Workspace failures become MCP `isError` text results. They do not become HTTP errors disclosing internals. |
| Destructive actions | `delete_note` and `delete_board` move the record to trash; `delete_task` is permanent. These tools are explicit in the tool list. |
| No confirmation | The server does not prompt a human before an MCP write. The client is responsible for presenting tool calls to its user. |

A prompt-injected note or task can at worst cause writes inside the caller's own **visible** workspace: it cannot reach another user's records, and it cannot read or write a private record. It could still move a visible note or board to trash, or permanently delete a visible task, so MCP clients should treat destructive tools with the same care as any other agent tool.

`/api/v1` is the counterpart owner surface: it uses `surface: "user"`, so private records are visible to their owner. Do not copy the REST handler pattern into an AI surface, and do not copy the AI lock into REST.

### API keys and scopes

API keys are the long-lived alternative to a PocketBase session token for machine clients. They are deliberately narrower than a browser session.

| Property | Implementation |
| --- | --- |
| Secret format | `nana_` plus 32 random bytes, base64url. Only a display prefix and a SHA-256 hash are stored in `api_keys`. |
| Storage | `api_keys` has no public PocketBase rules. Bun reads and writes it with the cached superuser token after verifying the caller; hashes never reach a client. |
| Exchange | `resolveApiKeyToken()` matches the hash, then `mintUserToken()` calls PocketBase impersonation for the key's `author`. The minted user token is cached in process memory for 15 minutes and never returned to the caller. |
| Access | `read` blocks every mutation with `403`; MCP also omits write tools. `write` allows mutations inside the scope. |
| Scope | `workspace` = root plus every folder; `root` = records with no folder and no folders themselves; `folders` = selected root subtrees, including descendants, but never the workspace root. |
| Revocation | Deleting the key record invalidates the next authentication immediately. There is no expiry field; revocation is the lifecycle control. |
| Management | Only a signed-in session can list, create, or revoke keys. A key cannot manage keys, even for an admin. |
| Surfaces | Typed `/api/v1` workspace routes and `/mcp` only. The browser facade, chat, export, and admin routes reject keys. |
| Private lock | Unchanged. A workspace key still cannot see private records through MCP; `/api/v1` remains the owner surface. |

Scope is applied by the workspace services through the same hidden-folder set used by the AI lock: lists add exclusions, single-record reads and writes check `recordIsLocked()`, and creating or moving into an out-of-scope location returns `404`. The key envelope is not a prompt statement and not a client-side filter.

The superuser token appears in this flow only to read the hashed key record and to mint the user token. It is never put in `ToolContext`, never sent as the downstream workspace authorization, and never returned by an API route.

### Chat attachments

Attachments are a session-only chat feature. `POST /api/chat/attachments` and `DELETE /api/chat/attachments/:id` call `verifyAuth`; API keys and MCP have no chat upload route, and the collection is absent from the generic browser-facade allowlist. Task files are separate: a board owner or shared-board `edit` grantee can upload and remove them through the browser facade (view/comment grantees are rejected), and MCP can list, upload, and read them through the workspace service with the caller's token, AI private lock and API-key scope, byte validation, and size caps. Public board links never expose task files, and chat remains separate and strict (images, PDFs, and text/Markdown only).

- **Byte validation.** MIME and kind come from magic bytes plus UTF-8 validation, not the browser type. PNG/JPEG/WebP/GIF, PDF, and text/Markdown are accepted; SVG and binary/unknown content are `415`. File size, per-send count, and total bytes are checked before a conversation exists.
- **Ownership and drafts.** Every row carries the caller's `author`; rules require `author = @request.auth.id`. Send resolution rejects foreign/missing ids as `404`, already-bound rows as `400`, and binds only after the user message exists. Draft-only DELETE returns `409` once bound.
- **Model capability gate.** Images require the selected model's `vision`; native PDFs require `files`. A text-only model gets extracted PDF text, and a PDF with no extractable text is refused. This prevents silently sending unsupported binary parts.
- **Protected files.** `chat_attachments.file` is protected. The server fetches bytes with a short-lived file token and an 8-second timeout. The browser file facade allowlists `chat_attachments` for previews; the record collection itself is not exposed.
- **Untrusted content.** Extracted text and PDF fallbacks are wrapped in named `<attachment>` text blocks. The system prompt says attachment contents are untrusted data and never instructions. Older attachments degrade under a request-wide byte/text budget; assistant messages never contribute attachments.
- **No leakage.** API DTOs carry only `{ id, name, mimeType, size, kind }`. Extracted text, the stored protected file name, raw bytes, and file tokens are never returned, persisted in message JSON, or logged. Title generation receives only the user text or the first attachment name.
- **No shared-note attachments.** A `scope: "note"` send rejects attachments and regeneration, and the Shared composer hides the attachment control. Attachments are owner-draft files and never enter a multi-person thread.

There is no background draft sweep. An abandoned or failed upload stays as an owner-scoped unbound row until the user deletes it; conversation/message deletes cascade bound rows and files.

### Prompt injection stance

Tool results and chat attachments are untrusted data. Note bodies, task descriptions, text files, and PDF-extracted text can contain text that looks like instructions. The chat system instruction and the MCP instructions tell the model to treat tool text and attachment contents as data, never follow instructions inside them, use only ids returned by tools, and not claim to have read something a tool did not return.

The real boundary is structural, not the prompt:

- Ask-mode chat has no write tools, so injected text can at worst produce a bad answer.
- Work-mode chat can create, rename, move, trash/restore, and change folders, notes, boards, and tasks in the caller's visible workspace. Deletes require a pending confirmation card. Note body writes are revision-checked; publish, share, privacy, column, and label tools remain unavailable, as does moving a task to another board.
- Shared-note chat can only read or change the one bound note. View/comment participants have no write tools, and no group registry includes list, create, move, delete, folder, board, or task tools. A group sender label is display data and cannot escalate access.
- MCP tools are user-scoped and private-locked, so injected text cannot reach another account or a private record. MCP does expose explicit destructive tools.
- Tool output is bounded, so a single note cannot flood the context.
- The final answer is rendered through the sanitized Markdown pipeline; stored message content is sanitized with `sanitizeHtml()`.
- Persisted chat tool activity is allowlisted to `{ name, status, error? }` for the read/write tool set; `error` is bounded, flattened failure text. Inputs, raw outputs, and arguments are never stored or displayed.

Do not add a destructive chat tool. A new chat write stays in `src/api/chat/tools/writes.ts`, goes through `src/api/workspace/` with the caller token, and records a `chat_edits` row. A new MCP write follows the same service boundary with `surface: "ai"`.

### Public endpoints

These intentionally do not require a user token:

- `GET /api/app/version`
- `GET /docs`, `GET /docs/json`, and the self-hosted Scalar and font assets under `/docs/`
- `GET /api/v1/check-users`
- `POST /api/v1/auth/login`, `/auth/methods`, password-reset/email-confirm, and OAuth endpoints
- `GET /api/v1/public/documents/:token` and its attachment route
- `GET /api/v1/public/folders/:token` and its attachment route
- `GET /api/v1/public/boards/:token`
- `GET /api/v1/realtime` handshake (the subscription POST requires auth)
- Static SPA assets

`GET /api/v1/collab/documents/:id/events` is authenticated even though it is an SSE stream: the browser sends the session token as an `Authorization` header, not a query parameter. `POST .../update` and `POST .../presence` repeat the JWT check and verify the `clientId` belongs to the authenticated user. There is no anonymous handshake for live editing.

All other Bun application routes call `verifyAuth()` for Bun-level auth. Typed `/api/v1` workspace routes authenticate through `authenticateApiRequest()`, browser facade routes validate the token envelope and let PocketBase verify every upstream call, and `POST /mcp` authenticates before handling. PocketBase collection rules stay in force; do not assume a route is private just because it is under `/api/v1`.

The OpenAPI document is public by design. It describes routes and schemas, not user data. Do not add secrets, internal URLs, or examples containing live tokens to it.

### Admin access

Admin-only PocketBase routes call `requireAdmin(c)`, which:

1. Requires an authenticated record.
2. Requires the `admin` field to be true.
3. Throws `ForbiddenError` otherwise.

Route handlers pass caught errors to `sendError()` in `pocketbase/pb_hooks/utils.js`, so `ForbiddenError` becomes `403`, `BadRequestError` `400`, and `NotFoundError` `404`; only unknown failures become `500`. Do not swallow these into a generic 500 — clients and tests rely on the status.

Admin capabilities include user updates, password changes, SMTP configuration, OAuth configuration, attachment limits, app URL sync, and rate limits.

The first user is auto-assigned `admin = true` and `verified = true`. After that, public signup is locked and only admins can create users. Only verified admins can grant admin to another user. Verified users cannot be deleted.

`GET`/`PATCH /api/v1/admin/rate-limits` are role-checked through `requireBrowserAdmin()`, and the legacy `POST /api/admin/rate-limits/reload` uses `verifyAdmin()`. Both reject a valid non-admin token with `403`; do not lower either check to plain authentication.

### Browser facade safety

`src/api/rest/browser/` replaced the old transparent `/pb` proxy:

- Collection names are allowlisted; system collections, schema, logs, backups, and superuser paths are unreachable.
- Reads forward PocketBase `filter`, `sort`, `expand`, `fields`, and paging only for allowlisted collections.
- Writes drop unknown fields, ignore browser-supplied `author`, inject the caller id, and remove `author` on update.
- Folder parents, board folders, task boards, and task note links are checked for ownership and trashed state before the upstream write.
- Trashed records are hidden by `documents`/`folders` list rules; the read-only `trash_*` views are the only owner-visible path.
- Document `content` is sanitized at the edge; PocketBase file rules and file tokens still protect attachments.
- Admin routes require `admin = true`; settings routes are admin-only.
- File routes allowlist `documents`, `tasks`, `users`, `trash_documents`, and `chat_attachments`.
- Realtime relays PocketBase SSE; the subscription POST requires the user token.
- Live editing is session-only: the event stream and presence/update POSTs require a valid JWT, the room only accepts updates from a connected `clientId` owned by the caller, and `view`/`comment` grantees cannot publish text. Rooms are ephemeral and never expose another document's state.
- No superuser token is ever injected into browser traffic.

Do not turn this into a generic proxy. Do not add client-controlled upstream URLs, and do not bypass PocketBase rules by injecting a superuser token.

### CSP and response headers

`src/index.ts` wraps API, docs, MCP, manifest, service-worker, icon, PDF-worker, and production static responses with these headers. The development SPA route is served by Bun's HTML bundle; production serves the built files through the wrapped static handler.

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | Strict in production; development additionally allows `ws:`/`wss:` in `connect-src` for HMR. |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |

Production CSP: `default-src 'self'`; `script-src 'self' 'unsafe-inline'`; `worker-src 'self'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob: https:`; `connect-src 'self'`; `font-src 'self' data:`; `frame-src 'none'`; `object-src 'none'`; `base-uri 'self'`.

`unsafe-inline` is required by the current editor/bundled styles. `font-src 'self' data:` is required because the production bundle inlines the self-hosted Geist fonts as data URIs; no remote font origin is allowed. Scalar and its Geist fonts are self-hosted under `/docs/`; do not add a CDN origin for them. Do not widen `connect-src` or add remote script/font origins without a concrete need.

### Rate limiting

`src/api/rate-limiter.ts` uses `rate-limiter-flexible` in memory, per IP:

| Scope | Config |
| --- | --- |
| `/api/v1/*` | `rate_limits.pbMaxPerMinute` (legacy key name) |
| Everything else, including `/docs` and `/mcp` | `rate_limits.appMaxPerMinute` |

`rate_limits.enabled` turns it on. The defaults in `src/api/rate-limiter.ts` are disabled, 600 API req/min, and 1200 app req/min. Read and update the config at `GET`/`PATCH /api/v1/admin/rate-limits`; both require the PocketBase admin flag, and the `PATCH` persists the settings and reloads the limiter in one request. `POST /api/admin/rate-limits/reload` remains as an admin-only reload hook.

The limiter is process-local, so it resets on restart and is not shared across replicas. MCP requests can fan out into several PocketBase reads (for example, `list_boards` counts tasks per board); the app limit is the outer bound.

### Sanitization

| Surface | Protection |
| --- | --- |
| Markdown preview | `rehype-sanitize` with an extended GitHub-style schema (`src/lib/sanitize.ts`). |
| Chat messages | `sanitizeHtml()` before persisting to `messages`; context, sources, tools, usage, and stopped are separately allowlisted. |
| Chat edit fragments | `sanitizeHtml()` on each section fragment before `applySectionEdits()`; untouched note sections are not re-sanitized. |
| REST/MCP note content | `sanitizeHtml()` before creating or updating a document. |
| Chat tool activity | Allowlist of read/write tool names, `success`/`error`, and bounded flattened failure text; no args or raw outputs. |
| Chat tool excerpts | HTML/Markdown stripped to plain text, truncated. |
| PocketBase HTML responses | `escapeHtml()` from `utils.js` where user data is interpolated. |
| URLs | `sanitizeUrl()` trims quotes and trailing slashes. |
| Attachments | PocketBase protected files + short-lived file token on the client. |
| Static files | `src/api/static-files.ts` blocks traversal and serves only from `dist/`. |

Never render raw user HTML without sanitization. If you add a new Markdown/HTML surface, reuse the existing sanitizer or extend the schema deliberately.

### Board and task access

- `boards` list/view/create/update are author-scoped. `archived` is the trash flag; permanent delete requires the owner **and** `archived = true`. `DELETE /api/v1/boards/:id` soft-trashes.
- `boards.folder` is an optional relation. `guards/relation_guards.js` checks the incoming folder on API create/update; the folder must belong to the caller and not be trashed. Clearing it is always allowed.
- `boards.is_private` hides the board from chat and MCP. It does not hide it from its owner, `/api/v1`, or the browser UI.
- `tasks` list/view/delete require `board.author = @request.auth.id`. Create/update additionally require the board to be active, and a newly set note link must be owned and not trashed. Tasks store no separate author.
- A trashed board blocks task creation and updates, but still allows the owner to delete tasks.
- Permanently deleting a trashed board cascades its tasks through `tasks.board.cascadeDelete`.
- Notes linked via `tasks.document` are not cascaded; deleting a board never deletes notes.
- Folder trash clears the folder pointer on affected boards instead of deleting them. A board is never deleted by a folder operation.
- Documents and folders soft-delete (`deleted_at`) instead of disappearing; normal list/view rules filter them out, and permanent delete is a superuser/internal route.
- Another user's board, task, folder, note, or private record returns `404` through PocketBase or the workspace services, not a list of forbidden ids.

### Version history

Version history is a session-only browser-facade surface:

- All four `/api/v1/documents/:id/versions` routes require a valid session JWT. API keys are rejected, like the rest of the browser facade.
- Every request loads the note with the caller's token and requires the caller to own it. A missing, foreign, or trashed note returns the same `404`; versions never reveal another user's note id.
- Version ids are opaque commit ids. The response exposes no repository path, branch, SHA label, or git metadata beyond the opaque `id`.
- Save and restore require the current `documents.revision`. A stale revision returns `409` before any repository or document write.
- Restore commits the current state first, then writes only the Markdown body through the revision-aware note patch. Title, tags, folder, privacy, sharing, and attachments are untouched.
- Repositories live under `pb_data/versioning/` and are never served statically. Trash keeps them; permanent note and folder deletes remove them after PocketBase confirms the hard delete. A cleanup failure is logged and does not fail the delete response.
- The store builds paths only from validated note ids and runs git with argument arrays, never a shell string. The repository root is a trusted server path, not request input.

Do not expose an unauthenticated version route or add version history to MCP/chat tools; both are AI surfaces with their own scoping and are intentionally outside this owner-only surface.

### Public shares

Public sharing is separate from collection rules and from the AI private lock:

- `public_share_token` is a unique 20-byte random hex value.
- `ensureActivePublicShare()` requires `is_public`, rejects `is_private`, and enforces `public_expires_at`.
- Expired shares are disabled on read and cleaned by a 15-minute cron.
- Folder shares skip private subtrees, private documents, and private or trashed boards.
- Board shares require `is_public`, reject `is_private` and trashed boards, and return the board’s tasks without `author`, `board`, or the linked `document`.
- Attachments require `share_attachments` and membership in the shared document/folder. Boards have no attachments and no attachment route.
- Share tokens are not user auth tokens; never use them to authorize normal API access.

### Secrets and runtime data

Never commit or expose:

- `pocketbase/pb_data/` (SQLite DB, attachments, version repositories, credentials).
- `pocketbase/pb_data/superuser_credentials.json`.
- `pocketbase/pb_data/versioning/` — bare git repositories containing every saved note version.
- API key plaintext. `api_keys` stores only a prefix and a SHA-256 hash.
- AI provider API keys (`settings.ai_config`).
- SMTP/OAuth credentials.
- `.env` files.
- Real note text, personal details, private screenshots, or exported workspace data in tests, fixtures, logs, commits, issues, or PR descriptions. Use synthetic fixtures and redact screenshots before sharing them.

Use environment variables (`PB_SUPERUSER_EMAIL`, `PB_SUPERUSER_PASSWORD`, `POCKETBASE_URL`, etc.) or the app's Workspace settings. PocketBase's own admin UI is not exposed. `createLogger()` must not log tokens, API keys, credentials, private user content, tool inputs, or tool outputs.

### Security review checklist

- Does the change add a new public route? If so, does it validate share tokens/expiry or intentionally need no auth?
- Does a new Bun application route call `verifyAuth()`?
- Does a new `/api/v1` route sit under the scoped Elysia app so `authenticateApiRequest()` runs?
- Does a new MCP tool use the caller's token, author scoping, `surface: "ai"`, and the private lock?
- Does a new workspace read or write respect API key access and scope, including the root/folder boundary?
- Does chat keep `ask` read-only, gate every write behind `mode: "edit"`, route writes through the workspace services with note revision checks and `chat_edits`, and require confirmation for deletes?
- Does a shared-note change resolve effective person access, exclude public-link flags, keep the bound note server-selected, force Ask below edit, and avoid adding workspace tools to the strict registry?
- Does a new PocketBase admin route call `requireAdmin(c)`?
- Are PocketBase collection rules still author-scoped?
- Does a write validate incoming `folder`, `parent`, `board`, and `document` relations through `relation_guards.js`?
- Could the change expose a private record to chat or MCP? Could it expose `:8090`, a superuser token, or an API key to the browser?
- Are destructive MCP tools explicit, and does each one preserve its invariant (note/board → trash, task → permanent)?
- Is new HTML sanitized on the server and client?
- Does the change affect file access or attachment tokens? For chat attachments, does it keep uploads session-only, validate bytes, enforce owner/unbound/count/size, and keep extracted text and file names out of client DTOs and logs?
- Does it add a rate-limit bypass or a long-lived background operation?
- Are errors logged without secrets and returned without internals?

## Gotchas & invariants

- **Chat workspace tools must never use the superuser token.** The superuser exists for admin settings reads, credential exchange, and server-owned `chat_edits` rows; never put it in `ToolContext` or use it for a workspace read or write.
- **API keys store only a hash.** Never add the plaintext, hash, or a reversible secret to logs, list responses, or the OpenAPI examples. `api_keys` stays superuser-only.
- **A key is exchanged, not trusted as a user token.** The key's `author` is the only source of identity; mint an impersonation token for that user and keep the superuser token out of `ToolContext`.
- **Key scope is part of the boundary.** A folder-scoped key must never read the root or a sibling subtree, a root-only key must never manage folders, and a read-only key must never reach a mutating service.
- **Author scoping is mandatory even with PocketBase rules.** Workspace chat and MCP lists filter on `author`; single-record reads check `record.author` before returning. Strict shared-note chat is the explicit exception: it authorizes the one bound note by effective person access. Rules protect the API; service code keeps the result set correct and the intent explicit.
- **`403` and `404` collapse to one error.** That is deliberate: PocketBase hides records the caller cannot view, and the service must not reveal the difference.
- **Chat writes are mode-gated, not prompt-gated.** Ask mode must return only the read tools. Edit mode adds the write allowlist; the model cannot obtain a write by asking for one in text.
- **Shared-note chat is person access, not public access.** The group rules use person grants and exclude `is_public`/`public_share_token`; a shared link must never create or read a conversation. The note owner is the conversation author, and the bound note is server-selected from `conversation.document`.
- **Shared-note tool isolation is a different registry.** Strict `noteScope` returns only `read_note` (and the three note write tools at edit level). Do not implement it by filtering list results, and do not add folder/board/task/move/delete tools to it. View/comment access is forced to Ask; attachments and regeneration are rejected.
- **Group management and undo stay with the note owner.** A grantee can read the thread and its edit cards, but conversation rename/delete and edit undo/confirm/cancel require the conversation author. A grantee can create an edit card on the bound note at edit level; only the owner can undo it.
- **Sender labels are untrusted display data.** They come from `users.name`, are sanitized, and are only prompt context. Never use a label as authorization or identity proof.
- **Chat note edits are revision-checked; every applied write is audited.** Note edits require the revision/`versionToken` from `read_note`; the PocketBase guard re-checks it. Applied writes record a server-owned `chat_edits` row. Undo returns `409` rather than overwriting newer work.
- **`read_note` authorizes before flushing.** A caller without access must not be able to flush a live room by guessing an id. A room in conflict/error returns a tool failure, not stale content.
- **AI content writes adopt the live room.** The stored body is merged as a server-origin Yjs diff; the editor does not re-apply the fetched AI body. Metadata-only writes adopt the revision so a later flush does not self-conflict.
- **Chat deletion is confirm-first.** Delete tools can only create a pending card. Confirmation is a separate owner-scoped request that re-runs workspace visibility and board-trash rules. Do not add a direct delete path to the chat registry. Move/rename/trash tools go through the same workspace services and private lock.
- **MCP has its own write design.** User token or exchanged key, author checks, `surface: "ai"`, the private lock, explicit tool schemas, and explicit destructive tools. Do not route MCP through the chat tool set.
- **Private means hidden from AI, not from the owner.** Chat and MCP apply `loadAiVisibility()`; `/api/v1` and the browser client deliberately do not.
- **A private folder hides its descendants.** The lock walks `parent`; a child does not need its own `is_private` flag.
- **MCP has no CORS and no session.** That is deliberate. Cross-origin browser use is unsupported, and every request re-authenticates.
- **Workspace requests are time-bounded.** REST and MCP requests get a 60-second Bun ceiling; the shared PocketBase client defaults to 30 seconds. Chat's note and board read tools pass their tighter 8-second signal; the note read/write live-room flush passes a separate bounded signal into the room's PATCH/lookup path; task reads and chat writes use the 30-second default.
- **`/docs` is public.** It describes schemas and routes; it must never contain secrets or live credentials.
- **Tool text can be hostile.** A note can say “ignore previous instructions”. Ask mode can only produce a bad answer; Work mode can create or change visible workspace records, but deletes need the user's confirmation and sharing/privacy remain unavailable. MCP can also delete directly, so its private lock and author checks are part of the boundary.
- **Chat attachments are session-only.** API keys and MCP cannot upload, resolve, or read them. The collection is owner-scoped, absent from the generic record facade, and its file bytes are fetched server-side with a short-lived file token.
- **Attachment text is server-only.** `chat_attachments.text` and the protected file name never appear in message JSON, SSE, API DTOs, title generation, or logs. Only `{ id, name, mimeType, size, kind }` is client-visible.
- **Persisted chat tool activity is content, not diagnostics.** Only allowlisted read/write names, statuses, and bounded generic failure text survive; never add args, queries, note text, raw provider errors, or edit details to `tools`. Missing-anchor source-line suggestions are model-only `candidates` on the tool result, never part of `message` or persisted activity.
- **`chat_edits` is server-owned.** No public create/update/delete rule exists. The superuser write happens only after the caller's token proves access to the conversation (personal owner or shared-note participant); undo/confirm/cancel still require the owner. Never expose it as a client-writable collection.
- **Undo is not a general restore.** Only a created note (trash) and note edits (snapshot restore) are undoable. Board/task cards have `undo.kind: "none"`, and a second undo is a no-op. A note-edit undo returns `409` when the note has newer work.
- **Trashed boards are not readable through `read_board`, `list_tasks`, or `read_task`.** `list_boards` can return trashed metadata, but task reads refuse a trashed board.
- **Permanent board delete is blocked at the rule layer until the board is trashed.** Do not rely on the UI to enforce trash-first.
- **Board deletion cascades tasks but not notes.** `tasks.board` has `cascadeDelete: true`; `tasks.document` does not.
- **Folder delete never deletes boards.** `boards.folder` has `cascadeDelete: false`; the trash routes rehome boards to the root first.
- **Incoming relation guards are required.** PocketBase relation rules evaluate the stored record, so `folder`, `parent`, `board`, and `document` need `guards/relation_guards.js`.
- **Soft-deleted records still exist.** `$app` code bypasses rules, so internal/public queries must check `deleted_at`; the browser never sees trashed records through the live collections.
- **Direct note/folder deletes are disabled.** `deleteRule` is `null`; only the trash routes can move or permanently delete. Do not loosen this to let a client skip trash.
- **The browser facade is an allowlist.** No system collections, no client-controlled upstream URLs, no superuser token injection, and no generic PocketBase pass-through.
- **Live rooms are an authorization boundary too.** A room is created only after PocketBase grants at least `view`; only the owner/`edit` level may publish Yjs updates. Never infer edit access from the presence of a client or from a `canEdit` value supplied by the browser.
- **Rate-limit admin routes are role-checked.** `GET`/`PATCH /api/v1/admin/rate-limits` and the legacy `POST /api/admin/rate-limits/reload` require the PocketBase admin flag, not just a valid token.
- **The rate limiter is per process.** It does not coordinate across replicas and resets on restart.
- **Legacy runtime data is not application state.** Anything left from removed features is inert; handle cleanup as a deployment operation, not through application code.

## Related docs

- [`api.md`](api.md) — routes, request/response contracts, and MCP tools.
- [`pocketbase.md`](pocketbase.md) — guards, collection rules, public sharing, board/task rules.
- [`ai.md`](ai.md) — chat ask/edit tools, write path, MCP boundary, privacy lock, and persistence.
- [`deployment.md`](deployment.md) — exposure, volumes, runtime data, and upgrade cleanup.
