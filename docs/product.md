# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person or a small trusted team running Nana on their own machine or server. They write to think, keep notes they intend to return to, and want the work around those notes in the same place. They chose self-hosting on purpose: their data is not a product.

The working scene spans a desk at night with a low lamp, a browser window that should feel like paper rather than a dashboard, and the same desk in daylight on a phone or on a train.

## Product Purpose

Nana is a self-hosted document workspace: notes, folders, multiple boards of tasks, attachments, explicit version history, live co-editing, public sharing, and an AI assistant that reads the reader's own notes and boards, plus one shared conversation per shared note. It exists so a person can think in notes and carry the follow-up work on boards without handing their data to a third-party service.

Success: a person can sign in, write a note, put the follow-up on a board, find both again in a month, and share a read-only link without thinking about the stack underneath.

## Positioning

One self-hosted workspace with one content model instead of separate notes, task, and AI services. Notes live in `documents`; folders organise notes and boards; boards hold separate work items that may point at a source note without duplicating or cascade-deleting each other. Private records stay hidden from every AI and public surface.

The technical position matches the product claim: one Bun server, one React SPA, one PocketBase instance, and a browser that only talks to the Bun origin. PocketBase stays loopback-only, and the same workspace is exposed through `/api/v1` and MCP for external tools.

## Operating Context

- Self-hosted with Docker Compose or a direct container on a personal machine or server. PocketBase data, attachments, and version repositories stay under the owner's control.
- Daily use mixes long-form Markdown writing, live co-editing on open notes, file and screenshot attachments, explicit saved versions, and read-only sharing.
- Boards live in the folder tree beside notes. Tasks move through Todo, Next up, In progress, and Done; a task may reference one note; boards and notes never cascade into each other.
- Chat has Work and Ask modes. Work can manage folders, notes, boards, and tasks; deletes require a confirmation card; sharing and privacy changes stay out of chat. On a shared note there is one shared conversation for everyone with access.
- External clients use the owner-scoped JSON API or the stateless MCP endpoint. Private records stay hidden from AI regardless of client.

## Capabilities and Constraints

### Surfaces

| Surface | Job |
| --- | --- |
| Timeline | Find and reopen recent notes and boards; filter by date and type; open a board's menu or public share. |
| Boards | Keep several boards of work; file them in folders beside notes; move tasks through Todo, Next up, In progress, and Done; import a note as a task; mark a board private; share a read-only public board page; move a board to trash without deleting its tasks. |
| Board trash | Restore a trashed board, or delete it permanently and remove its tasks while keeping the source notes. |
| Folders | Browse and reorganise notes, boards, and folders. |
| Document editor | Write Markdown, attach files, save version history, co-edit live, and share. |
| Chat | Manage the workspace in Work, or ask read-only questions in Ask; use one shared conversation on a shared note. |
| API and MCP | Reach the same workspace from an external tool through the owner's JSON API and a stateless MCP endpoint. |
| Public note, board, or folder | Read-only shared writing with no app chrome. |
| Settings | Account, preferences, workspace administration, AI providers, API keys, and about. |

### Constraints

- Bun server, React SPA, and PocketBase data layer. The browser talks only to `/api/v1`; PocketBase is not a public surface.
- Version history is explicit and git-backed per note. Autosave, chat, and MCP never commit a version.
- Live co-editing is server-seeded and ephemeral; saved Markdown remains the persistent source.
- Self-hosted, no telemetry, no third-party account requirement. Public sharing is opt-in and revocable.
- Private notes, boards, folders, and folder descendants stay out of AI chat, MCP, and public surfaces.
- There is no auto-embed or background indexer.

## Brand Commitments

- **Name and tagline:** Nana, "Not Another Notes App".
- **Mascot:** the rabbit and its note. Never call the mascot a fox. The rabbit-note mark anchors the shell; the full mascot stays in About, public pages, the install prompt, and app icons.
- **Voice:** concrete, calm, second person. Buttons are verbs, labels are nouns, and board copy states consequences plainly. No exclamation marks, no "simply", no "Oops", and no emoji in UI copy.
- **Identity:** a quiet paper-and-graphite workspace with one restrained ember accent and one sans voice. Standard controls and keyboard behaviour, no gamification, no engagement mechanics, and no badges for their own sake.
- **Ownership:** self-hosted, no telemetry, no third-party account. Public sharing is opt-in and revocable.

## Evidence on Hand

- Brand and icon assets: `design/icons/` (icon system, previews, and usage notes), `src/assets/nana-512.png`, and `src/assets/fonts/` (self-hosted Geist and Geist Mono with their licence file).
- Product and engineering docs: `README.md`, `docs/architecture.md`, `docs/frontend.md`, `docs/ai.md`, `docs/security.md`, and `docs/design.md`.
- Runnable app and fixtures: Bun server in `src/`, PocketBase hooks and migrations in `pocketbase/`, unit and integration tests in `tests/`.
- Absences: the repository contains no testimonials, customer logos, press coverage, benchmarks, pricing, or case studies. Do not fabricate them.

## Product Principles

1. **The writing is the point.** Every surface clears space for reading and writing. Boards, chat, and settings are supporting rooms, not competing products.
2. **Quiet ownership.** Self-hosted, no telemetry, no third-party account. Public sharing is opt-in and revocable, and private records stay out of every AI and public surface.
3. **One content model.** Notes live in `documents`; folders organise notes and boards; boards group separate work items; a task may point at the note it came from, but neither side duplicates or deletes the other. Trash protects before permanent deletion.
4. **Familiar affordances, editorial material.** Use standard controls, keyboard behaviour, and structure, then give them a distinct visual world built from paper and graphite, one restrained ember accent, and a single sans voice rather than neon glass.
5. **The interface should disappear.** Every action has a touch path and a keyboard path. No gamification, no engagement mechanics, no badges for their own sake.

## Accessibility & Inclusion

- Every action must have a touch path and a keyboard path; keyboard shortcuts are additive, not the only route.
- Mobile and desktop are both first-class; mobile web is the product, not a reduced companion.
- Respect `prefers-reduced-motion`; animation is visual only and never blocks the task.
- No formal WCAG target is recorded in the repository beyond these behaviours.
