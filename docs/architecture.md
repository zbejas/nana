# Architecture — topology, requests, and data flows

## Overview

Nana is a self-hosted document workspace: Markdown notes in folders, multiple task boards, version history, trash, user-to-user and public sharing, live multiplayer editing, a read/edit AI assistant with per-note shared conversations, a JSON API, and an MCP server for external AI clients. Notes are `documents`; tasks are separate `tasks` records grouped by author-scoped `boards`. Boards and notes live in the same folder tree, can be marked private, and can be shared with other accounts or through a public link.

The system is one deployable with two processes: **Bun** serves the SPA, the application API, the Elysia REST API at `/api/v1`, the public OpenAPI docs at `/docs`, and the MCP endpoint at `/mcp` on port `3000`; **PocketBase** serves data, auth, hooks, and admin APIs on `127.0.0.1:8090`. PocketBase is loopback-only; the browser never reaches it directly.

## Key files

| Path | Role |
| --- | --- |
| `src/index.ts` | Bun route registration, security headers, PWA assets, `/api/v1` mount, `/pb` 404 guard, graceful shutdown. |
| `src/frontend.tsx` | React root, Jotai provider, `AuthProvider`, service-worker registration. |
| `src/App.tsx` | Router, protected routes, layout, mobile navigation, `useDocumentData()` call site, `AddToBoardHost`. |
| `src/api/` | Server handlers: chat, export, app version, versioning, auth, rate limiting, static files. |
| `src/api/rest/` | Elysia typed workspace API and browser facade, PocketBase token/API key auth, TypeBox schemas, public OpenAPI and Scalar reference. |
| `src/api/api-keys/` | API key token format, hashing, superuser lookup, impersonation, and owner key management. |
| `src/api/rest/browser/` | Browser-only facade: auth, allowlisted records, files, SSE relay, trash, admin, public shares, version history. Session JWT only. |
| `src/api/versioning/` | Server-side git version store, per-note lock, document reader/patcher, and the version service used by the browser routes. |
| `src/api/rest/collab/` | Session-authenticated Yjs rooms, live text updates, and cursor presence for open notes. |
| `src/lib/collaboration/` | Browser Yjs session, SSE transport, presence resolution, text/merge helpers, and the editor collaboration hook. |
| `src/api/mcp/` | Stateless Streamable HTTP MCP server, tool registration, and per-request transport handling. |
| `src/api/workspace/` | Shared folder, note, board, and task services used by REST and MCP; `Surface` selection and the AI visibility lock. |
| `src/api/pocketbase/` | Caller-token PocketBase REST client shared by chat tools, REST services, and MCP. Never accepts the superuser token. |
| `src/api/chat/` | Chat orchestration, providers, context resolution, SSE streaming, conversation persistence, edit cards, shared-note status/conversation creation, and ask/edit workspace tools. |
| `src/api/chat/group.ts` | Shared-note access/status resolution, disabled reasons, and server-created `scope: "note"` conversations. |
| `src/api/chat/tools/` | Read tools plus edit-mode note/board/task write tools with bounds, author checks, revision checks, and the private lock; strict note-scope registries register only the bound-note tools. |
| `src/api/workspace/sharing.ts` | Caller-token effective person access (`owner`/`view`/`comment`/`edit`) used by shared-note chat; public-link flags are excluded. |
| `src/components/chat/` | Chat dock, page thread, composer, scope tabs, context-usage ring, sources, tool strip, and edit cards. |
| `src/lib/chat/` | Chat store, route-context derivation, scope/note-chat state, SSE client, history grouping, and presence. |
| `src/lib/markdown/sections.ts` | Anchor-validated, section-scoped edits that leave untouched sections not re-sanitized. |
| `src/lib/pocketbase.ts` | Browser client over `/api/v1`; PB-shaped `collection`, `authStore`, `files`, `filter`, and realtime helpers. |
| `src/lib/boards/` | Board types, CRUD, trash/restore, permanent delete, folder/privacy/public-share fields, summaries, realtime subscription. |
| `src/lib/tasks/` | Task types, CRUD, position persistence, note import, realtime subscription. |
| `src/pages/` | Timeline, board detail/trash, chat, settings, auth, onboarding, public pages. |
| `src/components/board/` | Board state, dynamic workflow columns, task cards, task detail panel, inline settings, add-to-board host/picker, note import. |
| `src/components/folder-view/` | Folder contents grid/list, folder state, board rows beside notes, drag targets, board create/edit entry points. |
| `src/components/file-folder-handling/` | Note, folder, and board drag-and-drop plus the folder/document/board context menus. |
| `src/lib/documents/` | Document and attachment CRUD, revisions, version history/restore calls, export helpers, public sharing. |
| `src/components/editor/milkdown/` | Milkdown WYSIWYG, CodeMirror source/split, toolbar, slash menu, inline editor, AI section highlights. |
| `src/lib/sharing/` | Session-sharing client for links, access, shared folders, and comments over `/api/v1/sharing`. |
| `src/components/sharing/` | Owner share panel, permission controls, public-link section, shared rows, and share buttons. |
| `src/pages/SharedPage.tsx` | “Shared with me” index at `/shared`; shared folder contents at `/shared/folders/:id`. |
| `src/state/sharing.ts` | Shared-with-me index, effective access, and realtime invalidation atoms. |
| `src/lib/config.ts` | `serverConfig` / `clientConfig`; the only environment-variable reader. |
| `src/index.css` | Graphite tokens, self-hosted typefaces, global styles, motion, Markdown overrides. |
| `src/assets/fonts/` | Self-hosted Geist and Geist Mono files plus the OFL licence. |
| `src/state/` | Jotai atoms and data, realtime, and lazy-loading hooks. |
| `pocketbase/pb_hooks/` | JSVM hooks, soft-delete trash and public-share routes, relation/owner guards, mailers, cron, bootstrap. |
| `pocketbase/pb_migrations/` | Append-only schema and data migrations. |
| `docker/` | Dockerfile stages, production/dev entrypoint, test entrypoint and compose files. |
| `tests/` | Unit tests plus integration tests against a real PocketBase and Bun server. |
| `docs/` | This knowledge base. |

## How it works

### Topology

```text
Browser / API client / MCP client (same origin; no CORS)
  │
  ▼
Bun :3000 ── src/index.ts
  ├── /api/v1/* ──────────▶ Elysia
  │                          ├── typed workspace ──▶ workspace services ──▶ PB REST (user token)
  │                          ├── browser facade ───▶ allowlists + auth ──▶ PB REST (user token)
  │                          ├── versions ─────────▶ version service ──▶ git store + PB REST
  │                          ├── collab ───────────▶ Yjs rooms + presence ──▶ PB REST (read/access)
  │                          └── auth/files/realtime/public/trash/admin ──▶ PB REST
  ├── /pb, /pb/* ─────────▶ 404 (the public PocketBase proxy is gone)
  ├── /docs, /docs/json ──▶ OpenAPI spec + self-hosted Scalar reference (public)
  ├── /mcp ───────────────▶ MCP Streamable HTTP ──▶ workspace services ──▶ PB REST (user token)
  │                          └── session token or nana_ API key ──▶ PB impersonation
  ├── /api/chat/* ────────▶ AI SDK providers + ask/edit/note-scope tools + edit cards ──▶ PB REST (user token)
  ├── /api/export ────────▶ PB documents/attachments → Markdown/ZIP
  ├── /api/app/version ───▶ GitHub Releases API
  └── /* ─────────────────▶ React SPA (dev: Bun HMR, prod: dist/)
```

There is no embedding service, vector store, or background indexer in the topology. Chat reads notes, boards, and tasks on demand and writes notes, boards, and tasks in edit mode; MCP reads and writes folders, notes, boards, and tasks through the shared workspace services.

### Process responsibilities

| Process | Owns | Entry point |
| --- | --- | --- |
| Bun | SPA serving, application API routes, Elysia `/api/v1`, public OpenAPI docs, MCP endpoint, auth verification, rate limiting, CSP, export, chat/provider orchestration, shared-note chat and person-access checks, workspace services, ask/edit chat tools, chat edit audit, server-side git version history, live Yjs rooms | `src/index.ts` |
| PocketBase | Data, auth records, API rules, schema, hooks, custom routes, mailers, cron; loopback only | `pocketbase/pb_hooks/index.pb.js` |
| Browser | React UI, Jotai state, `/api/v1` client calls, SSE chat client, SSE realtime relay | `src/frontend.tsx` |
| API / MCP clients | JSON requests to `/api/v1` or `/mcp` with a PocketBase user token or a scoped `nana_…` API key; no browser session required | `src/api/rest/`, `src/api/mcp/`, `src/api/api-keys/` |

### Page load

1. Bun serves `index.html` and built assets from `dist/` in production, or the HMR bundle in development.
2. `src/frontend.tsx` mounts React inside `AuthProvider` and the Jotai `Provider`.
3. `src/App.tsx` validates the stored token through `pb.authStore` and `/api/v1/auth/refresh`.
4. Authenticated routes call `useDocumentData()` once in `AppContent`, which loads root documents, recents, folders, and the read-only trash views through `/api/v1/records`, then starts the `/api/v1/realtime` SSE relay.
5. `AddToBoardHost` mounts once at the app root and waits for a note request atom.

### Browser request

1. The browser client in `src/lib/pocketbase.ts` calls `/api/v1/...`; it never calls PocketBase.
2. Auth calls proxy `/api/v1/auth/*`; records calls hit `/api/v1/records/:collection`; files use `/api/v1/files/*`; live updates use `/api/v1/realtime`.
3. The browser facade decodes the JWT for the caller id and rejects an expired/missing token with `401`.
4. Records writes parse JSON or multipart, drop unknown fields and `author`, inject the caller id, validate folder/board/note ownership, and sanitize document content.
5. Elysia calls PocketBase REST on `127.0.0.1:8090` with the caller's token. PocketBase enforces rules and runs hooks, guards, relation cascades, soft-delete routes, and file protection.
6. The response keeps PocketBase's record shape and `{ code, message, data }` envelope so the SPA's existing error handling stays intact.
7. Realtime is a streaming relay: the unauthenticated `GET /api/v1/realtime` opens the SSE handshake, and the authenticated `POST /api/v1/realtime` subscribes the client id to topics. Bun's timeout is disabled for the GET.

### Typed REST request

1. A client calls `/api/v1/folders`, `/notes`, `/boards`, or `/tasks` with a PocketBase user token or a `nana_…` API key, sent raw or as `Authorization: Bearer <token>`.
2. `authenticateApiRequest()` refreshes a session token or hashes the key, looks it up with the superuser, and mints a normal user token through PocketBase impersonation. The key's access/scope joins `ToolContext`.
3. Elysia validates paths, query strings, and JSON bodies with TypeBox. Validation failures return `422`, malformed JSON returns `400`.
4. The handler calls a workspace service with `surface: "user"` and the caller's `ToolContext`.
5. The service calls PocketBase REST with the caller's user token, adds author and visibility filters, and maps upstream `403`/`404` to one generic `not_found`. A read-only key is rejected with `403` before a mutation.
6. The response is JSON. Errors are `{ "error": "message" }` with the status from the `ApiError`.

`GET /docs` serves a Scalar API reference and `GET /docs/json` serves the OpenAPI document. Both are public and use self-hosted assets, including the app's Geist fonts; `/api/v1` itself is authenticated. See [`api.md`](api.md) for the endpoint table.

### MCP request

1. The client sends `POST /mcp` with the same raw or Bearer session token or API key. Every other method returns `405`.
2. Auth runs before any MCP work; a missing, invalid, or revoked credential returns a plain JSON `401`.
3. A malformed JSON body returns a JSON-RPC `-32700` parse error. Transport failures return `-32603`.
4. Bun creates a fresh `McpServer` and a stateless `WebStandardStreamableHTTPServerTransport` for the request. Responses are JSON, not SSE. Read-only keys get only read tools; folder/root scope is carried in `ToolContext`.
5. Tool calls run through `src/api/workspace/` with `surface: "ai"`; the note and board read tools reuse the chat executors.
6. A failed tool returns an MCP `isError` result whose text is `{ "error": { "code", "message" } }`. The HTTP request still succeeds.

MCP is an AI surface: private records and private-folder subtrees are hidden. It is the separate external write surface; chat has its own ask/edit tool set. See [`ai.md`](ai.md).

### Chat request

1. Browser posts to `/api/chat/send` with the user token, `message`, `mode`, and optional `conversationId`, `context`, and `regenerate`.
2. `verifyAuth()` validates the token. An existing `conversationId` is loaded with the caller's token before context or model work. If its `scope` is `note`, Bun re-resolves the note's shared-chat status: the bound note, access level, and disabled reason come from the server, never the send body; attachments and regeneration are rejected and a paused note returns a `note_*` conflict.
3. A non-group context, if present, is resolved server-side from `{ type, id }` with trash and private-lock checks; a document shared with the caller is allowed through effective person access and becomes a strict note scope. The title is loaded from PocketBase, not trusted from the client. `fetchAIConfig()` reads `settings.ai_config` with the server superuser token.
4. Bun creates a **personal** conversation when needed, then appends the user turn with its resolved `context` to `messages`. A shared-note conversation is created only by `POST /api/chat/notes/:id/chat`; its send ignores client context and stores the sender's `author`/`author_label`. `regenerate: true` trims the prior personal exchange first.
5. `createChatTools()` builds `list_notes`, `read_note`, `list_boards`, `read_board`, `list_tasks`, and `read_task` using the caller's `Authorization` header and the AI visibility lock. In `mode: "edit"` it also builds the create/update tools and confirm-first delete tools. A strict `noteScope` replaces the registry with `read_note` only, plus `append_note`/`edit_note`/`update_note` at edit level; view/comment access forces `ask`.
6. `buildSystemPrompt()` adds the shared-note block for a note-scoped turn: bound note id, sender name, access level, the `[Name]` history convention, and the no-other-records rule.
7. `streamText()` runs with `stopWhen(stepCountIs(8))`; reads use PocketBase on demand, and writes go through `src/api/workspace/` with `actor: "ai"`. Note updates add revision checks; board and task writes use the normal ownership, trash, and status guards. AI edits never commit to version history.
8. The stream pump emits named SSE events (`text`, `reasoning`, `tool`, `sources`, `edit`, `done`, `error`) and, for mode-less requests, legacy AI-SDK chunks. Failed tool events carry bounded failure text. After the model stream ends it persists the assistant text, reasoning, terminal tool names/statuses/errors, the ordered text/tool/edit `parts` timeline, sources, stopped flag, and model name as a `messages` row; appending touches the conversation so it sorts to the top.
9. Applied writes persist server-owned `chat_edits` rows and emit `edit` cards. Title generation runs in the background for a new, non-stopped personal conversation with no stream error.
10. The response carries `X-Conversation-Id`, `X-Is-New-Conversation`, `X-Model-Name`, and `X-Chat-Mode` (the effective mode).

### Board request

1. The timeline, sidebar, and folder view load `boards` and `tasks` through `listBoardSummaries()` over `/api/v1/records`. There is no separate board index.
2. `/board/:boardId` loads one board and `listTasks(boardId)`, sorted by `board_order` and `created`.
3. The folder view filters active board summaries to the current folder; the shared view lists active `is_public` boards.
4. Dragging a card writes only the changed rows through `persistTaskPositions()`: `status` and `board_order`, never `board`.
5. Dragging a board between folders calls `updateBoard(id, { folder })`. PocketBase runs `guards/relation_guards.js`, which verifies the incoming folder belongs to the caller and is not trashed.
6. Realtime task events refresh the open board; board and task events refresh timeline and folder summaries after a short debounce.
7. Trashing is a board `POST /api/trash/move-board` (or `PATCH { archived: true }`). Permanent delete is allowed only for trashed boards and cascades their tasks.
8. Public board links use `public_share_token`; `/api/public/boards/:token` validates `is_public`, privacy, expiry, and trash state before returning tasks.

### Live note editing

1. The editor opens a Yjs session from `src/lib/collaboration/` for an existing, non-trash note. The room is keyed by document id and lives in the Bun process.
2. `GET /api/v1/collab/documents/:id/events` accepts a session JWT, resolves the note and effective sharing level through PocketBase, then sends a `sync` frame with the room's Yjs state, state vector, permissions, and current presence. The server seeded the Yjs text from the persisted Markdown; clients never seed a second copy.
3. The Source and WYSIWYG panes bind directly to the room's one canonical `Y.Text` Markdown. A local CodeMirror change becomes ordered canonical operations; a local ProseMirror change becomes the minimal Markdown splice for that transaction. Neither pane diffs React state, and split mode shares the same session rather than copying a value between panes.
4. Local operations are posted to `POST .../update`. The room applies them, broadcasts the binary diff, and increments an in-memory sequence. View-only grantees receive updates and presence but cannot publish text. A non-ok POST requeues the diff and retries with bounded backoff (250 ms, 500 ms, 1 s, 2 s); 400/403 stop immediately, and exhausted retries disconnect so the next sync reconciles. A client that just disconnected keeps a 30-second grace window for a late update POST with the same client id, authenticated user, and stored edit permission; presence and live counts remain live-only.
5. Cursor and selection changes are posted as Yjs relative positions to `POST .../presence`. The browser serializes presence POSTs, waits for queued and in-flight updates to settle, uses left Yjs affinity at line ends, and aborts after 8 seconds; the latest selection wins. The room survives brief reconnects; a room with no viewers is disposed after 45 seconds. Presence older than 45 seconds is dropped.
6. Remote canonical operations are applied to both panes through minimal text/block changes with block/text-context selection mapping; the WYSIWYG pane keeps its local trailing typing paragraph and the source pane applies multi-hunk changes, so a caret or selection in unchanged text keeps its place, and a non-collapsed selection keeps its range. The presence layer paints the other writer's colored caret and selection. A WYSIWYG apply that cannot reproduce the canonical body keeps a bounded publish latch instead of writing a stale editor body back to Yjs. A split-pane callback only reports presence for the focused pane.
7. The room is the content writer. It debounces a PocketBase `PATCH` for 800 ms, caps continuous typing at 5 seconds, and writes with the caller's session token and revision. `ack`, `status`, and `conflict` frames drive the header; a room in error/conflict stops rather than overwriting, and a hard `error` is not retried on a timer. A new editor connection with an edit token re-arms persistence. The last disconnect and graceful shutdown flush pending content. Client teardown stops local edits and listeners immediately, drains queued and in-flight Yjs updates through a bounded graceful close before aborting SSE and destroying the Y.Doc, and uses keepalive on `pagehide` when the update fits the browser limit.
8. While the room is connected, the browser autosaves metadata only (title, tags, attachments) and never PATCHes `content`. `saveDocumentWithMerge()` routes explicit Save to the same metadata path. Save version and restore first drain the session's queued and in-flight Yjs updates, then call `POST .../flush` so their git snapshot cannot precede the room's last keystroke; a disconnected session returns null and falls back to the full save path. Save version commits the finite-guarded max of the saved document revision and the flushed room revision, and preserves live content in the selected-document atom when a flush happened. Typed REST, MCP, and chat writes flush the room before reading a revision or writing the body. Leaving an existing note whose room is not connected hands off one bounded full merge save for the pending local draft, without duplicating writes when the connected room owns content.
9. An external AI content write is adopted into the open room as one server-origin Yjs diff, merged against concurrent local text. The room revision follows the external write; if local text remains, the room persists the merged body before returning. Metadata-only writes adopt the revision without replacing the body. The editor receives the room update and does not re-apply the fetched AI body as a local Yjs transaction; without a room, the normal AI diff path runs.
10. A long-suspended tab does not reload. `CollabSession` records when the tab became hidden and reconnects after 30 seconds hidden through `visibilitychange`/`pagehide`/`pageshow`; the local replica, draft, scroll, and selection stay in place. The reconnect applies the room's current sync instead of rebuilding the document.

### Data flows

| Flow | Path |
| --- | --- |
| Document save | Browser → `/api/v1/records/documents` (JSON or multipart) → Elysia author/relation/sanitize checks → PB hooks (word count) → response; no version is written |
| Save version | Browser → `POST /api/v1/documents/:id/versions` → owner check + revision check → git commit of the current note state → `{ created, version }`; identical state returns `created: false` |
| Version detail | Browser → `GET /api/v1/documents/:id/versions/:versionId` → owner check → git blob read → version fields plus `content` |
| Restore version | Browser → `POST /api/v1/documents/:id/versions/:versionId/restore` → owner + revision check → git commit of current state → PB patch of the selected Markdown body only → `{ document }` |
| Document delete | Browser → `/api/v1/trash/move-document` → PB sets `deleted_at`/`deleted_by` and clears sharing; the record, attachments, and its git repository stay in place |
| Permanent note delete | Browser → `/api/v1/trash/permanent-delete-document` → PB hard-deletes the note and attachments → Bun removes `pb_data/versioning/<noteId>.git` |
| Trash move | Browser → `/api/v1/trash/move-document` → PB marks the live document deleted; `trash_documents` is a read-only view over it |
| Trash restore | Browser → `/api/v1/trash/restore-document` → PB clears the soft-delete fields; a note whose folder is trashed is re-rooted |
| Folder trash | Browser → `/api/v1/trash/move-folder` → PB marks the subtree and its documents, rehomes boards to the root → `{ trashFolderId, movedDocumentIds, movedBoardIds }` |
| Board folder move | Browser → `PATCH /api/v1/records/boards/:id { folder }` → Elysia folder ownership + `guards/relation_guards.js` → realtime refresh |
| Task move | Browser → `PATCH /api/v1/records/tasks/:id` (`status`, `board_order`) → realtime refresh |
| Timeline boards | Browser → `boards` + `tasks` (`fields=board,status`) → per-board open/done/total counts → merged with notes |
| Folder view boards | Browser → `listBoardSummaries()` → filter active boards by `folder = currentFolderId`; shared view filters `is_public` |
| Board trash | Browser → `POST /api/v1/trash/move-board` → timeline, sidebar, and normal folder views exclude it; Trash lists it; public link returns `404` |
| Board delete | Browser → `POST /api/v1/trash/permanent-delete-board` only while trashed → PB cascades the board's tasks and columns |
| Note to task | Browser → `createTaskFromDocument()` → task with `board`, optional `document`, title, excerpt, up to six tags |
| Browser auth | Browser → `/api/v1/auth/*` → PB auth endpoints; token and record keep the PB shape |
| Browser files | Browser → `/api/v1/files/token` + `/api/v1/files/:collection/:record/:file` → PB file token/bytes/thumbnails |
| Browser realtime | Browser → `GET /api/v1/realtime` SSE handshake + authenticated `POST /api/v1/realtime` subscription → PB realtime |
| Live note editing | Browser → `GET /api/v1/collab/documents/:id/events` SSE + `POST .../update` Yjs diffs + `POST .../presence` → per-document room → debounced PB content write with the caller token; `ack`/`status` frames report durability; teardown drains local updates before aborting the stream and late disconnects have a 30-second update grace |
| Live note flush | Browser drains the session's local Yjs queue → `POST /api/v1/collab/documents/:id/flush` → room drains pending content and returns `{ content, revision, durableSeq, persistence }` before a version/restore snapshot |
| Typed REST read/write | API client → `/api/v1` → Elysia handler → workspace service (`surface: "user"`) → PB REST with user token → JSON |
| MCP tool call | MCP client → `POST /mcp` → per-request MCP server → workspace service (`surface: "ai"`) → PB REST with user token → tool result |
| Chat read | Browser → `/api/chat/send` (`mode: "ask"`) → `streamText` + read tools → PB REST with user token → named SSE |
| Chat edit | Browser → `/api/chat/send` (`mode: "edit"`, context) → workspace services with `actor: "ai"` + revision/private checks → PB revision hooks → `chat_edits` (including `operations.before`) → edit SSE card + undo route; deletes create pending rows confirmed via `/api/chat/edits/:id/confirm`. Chat never writes version history. |
| Shared note chat | Browser → `GET/POST /api/chat/notes/:id/chat` → person-access check + server-created `scope: "note"` conversation → `/api/chat/send` with the bound note and strict `noteScope` → `read_note` or note write tools → named SSE; group messages carry sender labels and refresh through realtime. |
| AI write into a live note | Chat/MCP/REST write → flush room → PB revision write → adopt stored body/revision into room as a server-origin Yjs diff → SSE `ack`/`status` + remote editor update |
| Export | Browser → `/api/export` → resolve documents/folders → download attachments → Markdown or ZIP |
| Public share | Public page → `/api/v1/public/*` → PB validates token, expiry, privacy, trash state, and attachment sharing |
| Version check | About tab → `/api/app/version` → cached GitHub Releases lookup |

### Runtime modes

| Mode | How it runs | Notes |
| --- | --- | --- |
| Development | `docker compose -f docker/compose.dev.yml up --build`, or `bun run dev` with a local PocketBase | Bun HMR; CSP allows `ws:`/`wss:` for development. |
| Production | `NODE_ENV=production bun src/index.ts` after `bun run build`, or the production image | Requires `dist/index.html`; strict CSP. |
| Test | `bun run test:docker` | Ephemeral PocketBase and Bun; runs the unit phase and the integration phases. |

Production detection is deliberate: Bun treats the app as production only when `NODE_ENV=production` **and** `dist/index.html` exists. Without the build, it serves the development SPA.

### Design constraints

- **Single origin.** Browser code never hardcodes `:8090` or calls PocketBase; it uses `/api/v1`. `/api/v1` and `/mcp` are same-origin surfaces; there is no CORS layer.
- **Two processes, one container.** The Docker entrypoint runs PocketBase and Bun in parallel and shuts both down.
- **Server-side admin reads.** Settings and AI configuration are admin-only; Bun reads them with the auto-provisioned superuser token.
- **Chat tools are user-scoped and mode-gated.** Workspace reads and writes in `src/api/chat/tools/` must use the caller's token. Ask mode exposes reads only; edit mode adds writes through `src/api/workspace/` with note revision checks, `X-Nana-Actor: ai`, and a server-owned `chat_edits` row. A strict `noteScope` replaces the registry with the bound-note tools and forces Ask below edit access.
- **Shared-note chat is person-shared, not public.** One group conversation is bound to one note; the note owner is its author, public links never grant access, and only the owner manages it. The model can only read or change that note.
- **MCP is a separate external write surface.** It reuses `src/api/workspace/` with the caller's token, author scoping, and `surface: "ai"`. It is not chat and does not extend chat's tool set.
- **REST is the owner surface.** `/api/v1` uses `surface: "user"`, so the owner sees their private records; the AI lock is deliberately not applied there.
- **One AI visibility rule.** `src/api/workspace/privacy.ts` defines hidden folders, list conditions, and record checks. Chat and MCP both consume it; shared-note chat additionally requires effective person access and refuses private notes.
- **No background indexing.** Document saves and trash moves have no fire-and-forget search side effects.
- **Live rooms are process-local and ephemeral.** Yjs state lives in Bun memory; PocketBase remains the persisted source. A restart drops unsent presence and live-only state, and a new room seeds from the note's saved Markdown. The deployment is single-container/single-Bun, so no cross-instance room bus is needed.
- **Live editing is session-only.** The browser sends its PocketBase JWT; API keys, public links, and unauthenticated callers cannot join a room. View grantees can watch; only `edit`/owner can publish updates.
- **SSE needs no timeout.** Chat, PocketBase realtime, and the collaboration event stream explicitly disable Bun's request timeout.
- **Boards trash before permanent deletion.** PocketBase rejects deleting an active board; task creation and updates are blocked on trashed boards.
- **Boards are not trashed with folders.** `boards.folder` does not cascade; folder trash rehomes affected boards to the root.

### Cross-cutting utilities

| Utility | Use |
| --- | --- |
| `src/lib/config.ts` | `serverConfig` / `clientConfig`; the only place to read environment variables. |
| `src/lib/logger.ts` | `createLogger("Module")` for browser and terminal logging. |
| `src/api/auth.ts` | `verifyAuth()` for protected Bun application routes. |
| `src/api/rest/auth.ts` | `authenticateApiRequest()` for `/api/v1` and `/mcp`; accepts raw or Bearer user tokens and refreshes them. |
| `src/api/pocketbase/client.ts` | `pbRequest()` / `pbGet()` with the caller's token; maps upstream statuses to model-safe failures. |
| `src/api/workspace/privacy.ts` | `loadAiVisibility()`, `aiVisibilityConditions()`, `noteIsLocked()`, `boardIsLocked()`, `folderIsLocked()`. |
| `src/api/rate-limiter.ts` | Per-IP limits loaded from `settings.rate_limits`. |
| `src/api/chat/tools/text.ts` | Pure bounds and escaping helpers shared by chat tools and workspace services. |
| `src/lib/markdown/sections.ts` | Anchor validation, section replacement/insertion, and applied-range reporting for chat note edits. |
| `pocketbase/pb_hooks/utils.js` | `requireAdmin`, `parseRequestBody`, `escapeHtml`, `sanitizeUrl`, site/sender helpers. |

## Gotchas & invariants

- **Production needs both `NODE_ENV=production` and `dist/index.html`.** Missing `dist` silently serves the dev SPA.
- **`server.timeout(req, 0)` is required** on `/api/chat/send`, `/api/v1/realtime`, and the collaboration event stream; otherwise long streams are cut off.
- **The browser facade is an allowlist, not a proxy.** It forwards only allowlisted collections and routes, never system/schema/log/backup/superuser paths, and never injects a superuser token.
- **PocketBase is loopback-only.** The container entrypoint binds `127.0.0.1:8090`; `/pb` returns `404`. Do not publish `8090` or add a pass-through proxy back to PocketBase.
- **The superuser token belongs to configuration, credential exchange, and server-owned audit rows.** `fetchAIConfig()`, the rate limiter, API key lookup/exchange, and `chat_edits` persistence use it; chat tool workspace calls, REST, and MCP must use the caller's token.
- **Chat writes are mode-gated; MCP has its own write surface.** Ask mode exposes reads only. Work-mode writes go through `src/api/workspace/` with a user token, `X-Nana-Actor: ai`, `chat_edits`, and note revision checks; deletes are confirm-first; MCP has a separate tool list and destructive-tool design.
- **Shared-note scope is a separate registry.** A strict `noteScope` registers only `read_note` (plus `append_note`/`edit_note`/`update_note` at edit level) and binds the conversation's document. It is not workspace chat and must not fall back to the normal list/board/task/folder tools. Public links never grant access.
- **Chat note edits are section-scoped and revision-checked.** `read_note` returns `revision` and `versionToken`; the note update tools pass one back. A stale value returns `conflict`. `src/lib/markdown/sections.ts` carries untouched sections through instead of replacing the whole note.
- **`read_note` authorizes before flushing.** Guessing a note id must not flush someone else's live room; a room in conflict/error returns a tool failure instead of stale content.
- **Version history is manual-only and git-backed.** Only an explicit Save version commits the current note state into `pb_data/versioning/<noteId>.git`. Autosave, chat, MCP, live editing, and trash moves never commit. Restoring commits the current state first (when it differs from HEAD), then applies only the Markdown body; title, tags, folder, and privacy stay. Permanent delete removes the repository. The UI never exposes commit ids, branches, or git terms.
- **Only the server seeds a live Yjs room.** Clients apply the room's `sync` update before folding their loaded Markdown in. Seeding both sides independently duplicates the whole note when Yjs merges the two inserts.
- **AI writes on an open note are room updates.** The stored body is adopted as one server-origin diff; the editor must not replay the fetched AI body. Metadata-only writes adopt the revision so the next flush does not self-conflict.
- **A hard room error is terminal until a new editor joins.** `flush()`/`scheduleFlush()` stop on `persistence: "error"` or `"conflict"`; do not add a timer retry loop.
- **Tab resume must not reload the document.** `CollabSession` reconnects after 30 seconds hidden; a reload would discard the local draft and scroll/selection.
- **The browser facade must forward `revision`.** PocketBase's revision guard is the concurrency boundary; dropping the field turns every stale save into a silent overwrite.
- **Private means hidden from AI, not from the owner.** `/api/v1` is the owner surface and intentionally returns private notes, boards, and folder contents. Only chat and MCP apply `loadAiVisibility()`.
- **MCP tool failures are not HTTP failures.** `POST /mcp` returns `200` with an `isError` text result; only auth, transport, and JSON-RPC errors use HTTP statuses.
- **`/docs` is public by design.** The API itself is authenticated. The Scalar bundle and Geist fonts are served under `/docs/` from `node_modules` and `src/assets/fonts`, not a CDN.
- **A task requires a board.** The `board` relation is required after migration `0000018_created_boards.js`; UI code cannot create a task without one.
- **Trashed boards freeze task writes.** `createRule`/`updateRule` require `board.archived = false`. Deletion of a task on a trashed board remains allowed.
- **Permanently deleting a trashed board cascades its tasks.** The `tasks.board` relation has `cascadeDelete: true`; notes linked through `tasks.document` stay in the library.
- **Incoming relations need a request guard.** PocketBase relation rules see the stored record, so `guards/relation_guards.js` checks `folder`, `parent`, `board`, and `document` on create/update. Removing it allows filing a record into another user's folder or linking a foreign/trashed note.
- **Folder trash rehomes boards.** `boards.folder` uses `cascadeDelete: false`; `move-folder` and permanent folder delete clear the folder pointer instead of deleting boards. `movedBoardIds` reports the rehomed rows from a trash move.
- **Trash is a soft-delete state.** `documents` and `folders` keep their ids, attachments, and version repositories while `deleted_at` is set; version routes hide a trashed note. `trash_documents` and `trash_folders` are read-only views; direct deletes are superuser-only.
- **Hard-deleting a folder cascades.** `folders.parent` and `documents.folder` cascade, so permanent folder delete removes the subtree, notes, git repositories, and attachments. Soft delete does not trigger the cascade.
- **Tasks have no `author`.** Ownership comes from `board.author`; the board relation cascades and the note link does not.
- **`0000020` adds an optional folder relation without a backfill.** Existing boards stay at the workspace root until someone moves them.
- **Board summaries count tasks from one query.** `listBoardSummaries()` includes boards with no tasks; don't replace it with per-board requests.
- **`useDocumentData()` runs once.** It is called at `AppContent` and nowhere else; board pages own their own task state.
- **Rate limits apply before the workspace surfaces.** `/api/v1`, `/docs`, and `/mcp` pass through `checkRateLimit()` at the Bun edge. REST and MCP requests get a 60-second Bun request ceiling; workspace PocketBase calls default to 30 seconds. Chat note/board reads pass an 8-second signal; task reads and chat writes use the 30-second default.
- **Migrations run on container boot.** The entrypoint runs `PB_MIGRATING=1 pocketbase migrate up` before starting either process; a fresh test database therefore includes the current migration head (`0000035`).

## Related docs

- [`api.md`](api.md) — route-level contracts for Bun application routes, Elysia `/api/v1`, MCP, and PocketBase.
- [`frontend.md`](frontend.md) — routes, Jotai state, board/folder UI, chat UI.
- [`ai.md`](ai.md) — chat ask/edit tools, write path, MCP boundary, privacy lock, and persistence.
- [`pocketbase.md`](pocketbase.md) — schema, rules, migrations, board trash lifecycle, board folders.
- [`security.md`](security.md) — trust boundaries, MCP authorization, CSP, secrets.
- [`deployment.md`](deployment.md) — build, Docker, upgrades, persistence.
