import { describe, expect, jest, test } from 'bun:test';
import * as Y from 'yjs';
import { caretAssocForMarkdown } from '../../src/lib/collaboration/text';
import {
    canSendPresence,
    CollabSession,
    isCollabPersistencePhase,
    reduceCollabAck,
    reduceCollabConflict,
    reduceCollabStatus,
    type CollabPersistenceContext,
    type CollabPersistenceSnapshot,
} from '../../src/lib/collaboration/session';
import type { CollabAckFrame } from '../../src/lib/collaboration/protocol';

function snapshot(overrides: Partial<CollabPersistenceSnapshot> = {}): CollabPersistenceSnapshot {
    return {
        phase: 'clean',
        durableSeq: 0,
        revision: 1,
        conflict: null,
        ...overrides,
    };
}

function context(overrides: Partial<CollabPersistenceContext> = {}): CollabPersistenceContext {
    return {
        lastLocalSeq: 0,
        pendingLocalUpdates: false,
        ...overrides,
    };
}

function ack(overrides: Partial<CollabAckFrame> = {}): CollabAckFrame {
    return {
        type: 'ack',
        durableSeq: 4,
        revision: 7,
        savedAt: '2026-10-31T00:00:00.000Z',
        ...overrides,
    };
}

describe('reduceCollabAck', () => {
    test('returns a clean note to clean and adopts the durable sequence', () => {
        const next = reduceCollabAck(
            snapshot({ phase: 'saving', durableSeq: 2, revision: 5 }),
            ack({ durableSeq: 4, revision: 7 }),
            context(),
        );

        expect(next).toEqual({
            phase: 'clean',
            durableSeq: 4,
            revision: 7,
            conflict: null,
        });
    });

    test('does not clear dirty state while local updates are pending', () => {
        const next = reduceCollabAck(
            snapshot({ phase: 'dirty', durableSeq: 2 }),
            ack({ durableSeq: 4 }),
            context({ pendingLocalUpdates: true }),
        );

        expect(next.phase).toBe('dirty');
        expect(next.durableSeq).toBe(4);
    });

    test('ignores an ack older than the last local update', () => {
        const next = reduceCollabAck(
            snapshot({ phase: 'dirty', durableSeq: 3 }),
            ack({ durableSeq: 4 }),
            context({ lastLocalSeq: 6 }),
        );

        expect(next.phase).toBe('dirty');
    });

    test('an ack that covers the last local update clears dirty state', () => {
        const next = reduceCollabAck(
            snapshot({ phase: 'saving', durableSeq: 3 }),
            ack({ durableSeq: 6 }),
            context({ lastLocalSeq: 6 }),
        );

        expect(next.phase).toBe('clean');
    });

    test('keeps a conflict until a covering ack resolves it', () => {
        const conflict = snapshot({
            phase: 'conflict',
            conflict: { type: 'conflict', revision: 8, reason: 'revision' },
        });

        const stale = reduceCollabAck(conflict, ack({ durableSeq: 4 }), context({ lastLocalSeq: 6 }));
        expect(stale.phase).toBe('conflict');

        const resolved = reduceCollabAck(conflict, ack({ durableSeq: 6 }), context({ lastLocalSeq: 6 }));
        expect(resolved.phase).toBe('clean');
        expect(resolved.conflict).toBeNull();
    });
});

describe('reduceCollabStatus', () => {
    test('exposes a server saving phase and revision', () => {
        const next = reduceCollabStatus(
            snapshot({ durableSeq: 4 }),
            { type: 'status', persistence: 'saving', revision: 8 },
            context(),
        );

        expect(next.phase).toBe('saving');
        expect(next.revision).toBe(8);
    });

    test('does not let a premature clean status hide pending local work', () => {
        const next = reduceCollabStatus(
            snapshot({ phase: 'dirty', durableSeq: 4 }),
            { type: 'status', persistence: 'clean', revision: 8 },
            context({ lastLocalSeq: 5 }),
        );

        expect(next.phase).toBe('dirty');
    });

    test('accepts clean when no local update is outstanding', () => {
        const next = reduceCollabStatus(
            snapshot({ phase: 'saving', durableSeq: 4 }),
            { type: 'status', persistence: 'clean', revision: 8 },
            context({ lastLocalSeq: 4 }),
        );

        expect(next.phase).toBe('clean');
    });

    test('keeps error and conflict phases visible', () => {
        expect(reduceCollabStatus(
            snapshot(),
            { type: 'status', persistence: 'error', revision: 8 },
            context(),
        ).phase).toBe('error');

        expect(reduceCollabStatus(
            snapshot(),
            { type: 'status', persistence: 'conflict', revision: 8 },
            context(),
        ).phase).toBe('conflict');
    });
});

describe('reduceCollabConflict', () => {
    test('records the server conflict and its revision', () => {
        const next = reduceCollabConflict(
            snapshot({ phase: 'saving', revision: 4 }),
            { type: 'conflict', revision: 9, reason: 'merge', serverMarkdown: '# Server' },
        );

        expect(next.phase).toBe('conflict');
        expect(next.revision).toBe(9);
        expect(next.conflict?.serverMarkdown).toBe('# Server');
    });
});

describe('presence ordering', () => {
    test('waits for queued or in-flight local Yjs updates', () => {
        expect(canSendPresence(0, 0)).toBe(true);
        expect(canSendPresence(1, 0)).toBe(false);
        expect(canSendPresence(0, 1)).toBe(false);
        expect(canSendPresence(2, 1)).toBe(false);
    });

    test('a non-ok update POST re-arms retry after inflight settles', async () => {
        const originalFetch = globalThis.fetch;
        const calls: string[] = [];
        globalThis.fetch = (async (input: string | URL | Request) => {
            calls.push(String(input));
            return new Response('{}', { status: 500 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => '',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            (session as unknown as { clientId: string }).clientId = 'client';
            (session as unknown as { status: string }).status = 'connected';
            (session as unknown as { canEdit: boolean }).canEdit = true;
            (session as unknown as { queuedUpdates: Uint8Array[] }).queuedUpdates = [
                Y.encodeStateAsUpdate(new Y.Doc()),
            ];

            await (session as unknown as { flushUpdates: () => Promise<void> })
                .flushUpdates();

            expect(calls).toHaveLength(1);
            expect((session as unknown as { inflightUpdates: number }).inflightUpdates)
                .toBe(0);
            expect((session as unknown as { updateTimer: unknown }).updateTimer)
                .not.toBeNull();

            await new Promise((resolve) => setTimeout(resolve, 300));
            expect(calls.length).toBeGreaterThanOrEqual(2);
        } finally {
            session.destroy();
            globalThis.fetch = originalFetch;
        }
    });

    test('presence POSTs serialize and the latest selection wins', async () => {
        const originalFetch = globalThis.fetch;
        const bodies: Array<{ presence: { anchor: unknown } }> = [];
        let releaseFirst: (() => void) | null = null;
        globalThis.fetch = (async (
            input: string | URL | Request,
            init?: RequestInit,
        ) => {
            if (String(input).includes('/presence')) {
                bodies.push(JSON.parse(String(init?.body ?? '{}')));
                if (bodies.length === 1) {
                    return new Promise<Response>((resolve) => {
                        releaseFirst = () => resolve(new Response('{}', { status: 200 }));
                    });
                }
            }
            return new Response('{}', { status: 200 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: 'abc',
            getToken: () => '',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                synced: boolean;
                canEdit: boolean;
                updateTimer: ReturnType<typeof setTimeout> | null;
                presenceTimer: ReturnType<typeof setTimeout> | null;
                presenceInflight: boolean;
                queuedUpdates: Uint8Array[];
                flushPresence: () => Promise<void>;
            };
            internals.clientId = 'client';
            internals.status = 'connected';
            internals.synced = true;
            internals.canEdit = true;
            session.applyLocalMarkdown('abc');
            internals.queuedUpdates = [];
            if (internals.updateTimer) clearTimeout(internals.updateTimer);
            internals.updateTimer = null;

            session.sendSelection({ anchor: 0, head: 0, focused: true });
            if (internals.presenceTimer) clearTimeout(internals.presenceTimer);
            internals.presenceTimer = null;

            const first = internals.flushPresence();
            expect(bodies).toHaveLength(1);
            expect(internals.presenceInflight).toBe(true);

            session.sendSelection({ anchor: 2, head: 2, focused: true });
            releaseFirst!();
            await first;
            await new Promise((resolve) => setTimeout(resolve, 5));

            expect(bodies).toHaveLength(2);
            const firstPosition = Y.createAbsolutePositionFromRelativePosition(
                bodies[0]!.presence.anchor as Y.RelativePosition,
                session.doc,
            );
            const secondPosition = Y.createAbsolutePositionFromRelativePosition(
                bodies[1]!.presence.anchor as Y.RelativePosition,
                session.doc,
            );
            expect(firstPosition?.index).toBe(0);
            expect(secondPosition?.index).toBe(2);
        } finally {
            session.destroy();
            globalThis.fetch = originalFetch;
        }
    });

    test('persistent 500s stop after bounded backoff and keep queued work', async () => {
        const originalFetch = globalThis.fetch;
        const calls: string[] = [];
        globalThis.fetch = (async (input: string | URL | Request) => {
            calls.push(String(input));
            return new Response('{}', { status: 500 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => '',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                canEdit: boolean;
                queuedUpdates: Uint8Array[];
                updateTimer: ReturnType<typeof setTimeout> | null;
                updateRetryAttempt: number;
                updateRetryTerminal: boolean;
                reconnectTimer: ReturnType<typeof setTimeout> | null;
                flushUpdates: () => Promise<void>;
            };
            internals.clientId = 'client';
            internals.status = 'connected';
            internals.canEdit = true;
            internals.queuedUpdates = [Y.encodeStateAsUpdate(new Y.Doc())];

            for (let attempt = 0; attempt < 5; attempt += 1) {
                await internals.flushUpdates();
                if (internals.updateTimer) {
                    clearTimeout(internals.updateTimer);
                    internals.updateTimer = null;
                }
            }

            expect(calls).toHaveLength(5);
            expect(internals.updateRetryAttempt).toBe(4);
            expect(internals.updateRetryTerminal).toBe(true);
            expect(internals.status).toBe('offline');
            expect(internals.reconnectTimer).not.toBeNull();
            expect(internals.queuedUpdates.length).toBeGreaterThan(0);
        } finally {
            session.destroy();
            globalThis.fetch = originalFetch;
        }
    });

    test('a successful update POST resets retry backoff', async () => {
        const originalFetch = globalThis.fetch;
        globalThis.fetch = (async () => new Response('{}', { status: 200 })) as typeof fetch;
        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => '',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                canEdit: boolean;
                queuedUpdates: Uint8Array[];
                updateRetryAttempt: number;
                updateRetryTerminal: boolean;
                flushUpdates: () => Promise<void>;
            };
            internals.clientId = 'client';
            internals.status = 'connected';
            internals.canEdit = true;
            internals.updateRetryAttempt = 3;
            internals.updateRetryTerminal = true;
            internals.queuedUpdates = [Y.encodeStateAsUpdate(new Y.Doc())];

            await internals.flushUpdates();

            expect(internals.updateRetryAttempt).toBe(0);
            expect(internals.updateRetryTerminal).toBe(false);
        } finally {
            session.destroy();
            globalThis.fetch = originalFetch;
        }
    });

    test('a hung presence POST times out and releases the in-flight guard', async () => {
        jest.useFakeTimers();
        const originalFetch = globalThis.fetch;
        globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    reject(new DOMException('Aborted', 'AbortError'));
                });
            })) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: 'abc',
            getToken: () => '',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                synced: boolean;
                canEdit: boolean;
                updateTimer: ReturnType<typeof setTimeout> | null;
                presenceTimer: ReturnType<typeof setTimeout> | null;
                presenceInflight: boolean;
                queuedUpdates: Uint8Array[];
                flushPresence: () => Promise<void>;
            };
            internals.clientId = 'client';
            internals.status = 'connected';
            internals.synced = true;
            internals.canEdit = true;
            session.applyLocalMarkdown('abc');
            internals.queuedUpdates = [];
            if (internals.updateTimer) clearTimeout(internals.updateTimer);
            internals.updateTimer = null;

            session.sendSelection({ anchor: 1, head: 1, focused: true });
            if (internals.presenceTimer) clearTimeout(internals.presenceTimer);
            internals.presenceTimer = null;

            const pending = internals.flushPresence();
            expect(internals.presenceInflight).toBe(true);
            jest.advanceTimersByTime(8_000);
            await pending;

            expect(internals.presenceInflight).toBe(false);
        } finally {
            session.destroy();
            globalThis.fetch = originalFetch;
            jest.useRealTimers();
        }
    });

    test('a queued update with no timer re-arms retry before presence', async () => {
        const originalFetch = globalThis.fetch;
        const calls: string[] = [];
        globalThis.fetch = (async (input: string | URL | Request) => {
            calls.push(String(input));
            return new Response('{}', { status: 500 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => '',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            (session as unknown as { clientId: string }).clientId = 'client';
            (session as unknown as { status: string }).status = 'connected';
            (session as unknown as { canEdit: boolean }).canEdit = true;
            (session as unknown as { lastSelection: unknown }).lastSelection = {
                anchor: 0,
                head: 0,
                focused: true,
            };
            (session as unknown as { queuedUpdates: Uint8Array[] }).queuedUpdates = [
                new Uint8Array([1]),
            ];

            await (session as unknown as { flushPresence: () => Promise<void> })
                .flushPresence();

            expect(calls).toEqual([]);
            expect((session as unknown as { updateTimer: unknown }).updateTimer)
                .not.toBeNull();
            expect((session as unknown as { presenceTimer: unknown }).presenceTimer)
                .not.toBeNull();
        } finally {
            session.destroy();
            globalThis.fetch = originalFetch;
        }
    });
});

describe('teardown and explicit local flush', () => {
    test('destroy drains queued and in-flight updates before aborting the stream', async () => {
        const originalFetch = globalThis.fetch;
        const updates: Array<{ clientId: string; update: string }> = [];
        let releaseFirst: (() => void) | null = null;
        let firstStarted = false;
        globalThis.fetch = (async (
            input: string | URL | Request,
            init?: RequestInit,
        ) => {
            if (String(input).includes('/update')) {
                updates.push(JSON.parse(String(init?.body ?? '{}')) as {
                    clientId: string;
                    update: string;
                });
                if (!firstStarted) {
                    firstStarted = true;
                    return new Promise<Response>((resolve) => {
                        releaseFirst = () => resolve(
                            new Response(JSON.stringify({ ok: true, seq: 1 }), { status: 200 }),
                        );
                    });
                }
                return new Response(JSON.stringify({ ok: true, seq: 2 }), { status: 200 });
            }
            return new Response('{}', { status: 200 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => 'token',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                synced: boolean;
                canEdit: boolean;
                abortController: AbortController | null;
                queuedUpdates: Uint8Array[];
                inflightUpdates: number;
                updateTimer: ReturnType<typeof setTimeout> | null;
                flushUpdates: () => Promise<boolean>;
            };
            let aborted = false;
            internals.clientId = 'client';
            internals.status = 'connected';
            internals.synced = true;
            internals.canEdit = true;
            internals.abortController = {
                abort: () => {
                    aborted = true;
                },
            } as unknown as AbortController;

            session.applyLocalMarkdown('abcd');
            const first = internals.flushUpdates();
            session.applyLocalMarkdown('abcde');
            expect(internals.queuedUpdates).toHaveLength(1);

            const destroying = session.destroy();
            expect(aborted).toBe(false);
            expect(updates).toHaveLength(2);
            expect(session.markdown).toBe('abcde');
            session.applyLocalMarkdown('ignored');

            releaseFirst!();
            await Promise.all([first, destroying]);

            expect(aborted).toBe(true);
            expect(updates.every((entry) => entry.clientId === 'client')).toBe(true);
            expect(updates.every((entry) => entry.update.length > 0)).toBe(true);
            expect(internals.queuedUpdates).toEqual([]);
            expect(internals.inflightUpdates).toBe(0);
            expect(internals.updateTimer).toBeNull();
        } finally {
            await session.destroy();
            globalThis.fetch = originalFetch;
        }
    });

    test('explicit flush waits for queued and already in-flight updates', async () => {
        const originalFetch = globalThis.fetch;
        const bodies: Array<{ clientId: string; update: string }> = [];
        const releases: Array<() => void> = [];
        globalThis.fetch = (async (
            input: string | URL | Request,
            init?: RequestInit,
        ) => {
            if (String(input).includes('/update')) {
                bodies.push(JSON.parse(String(init?.body ?? '{}')) as {
                    clientId: string;
                    update: string;
                });
                const seq = bodies.length;
                return new Promise<Response>((resolve) => {
                    releases.push(() => resolve(
                        new Response(JSON.stringify({ ok: true, seq }), { status: 200 }),
                    ));
                });
            }
            return new Response('{}', { status: 200 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => 'token',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                synced: boolean;
                canEdit: boolean;
                queuedUpdates: Uint8Array[];
                inflightUpdates: number;
                updateTimer: ReturnType<typeof setTimeout> | null;
                lastLocalSeq: number;
                flushUpdates: () => Promise<boolean>;
            };
            internals.clientId = 'client';
            internals.status = 'connected';
            internals.synced = true;
            internals.canEdit = true;

            session.applyLocalMarkdown('abc');
            const first = internals.flushUpdates();
            session.applyLocalMarkdown('abcd');
            expect(bodies).toHaveLength(1);

            let resolved = false;
            const flushing = session.flushLocalUpdates().then(() => {
                resolved = true;
            });
            expect(bodies).toHaveLength(2);
            expect(internals.updateTimer).toBeNull();
            await Promise.resolve();
            expect(resolved).toBe(false);

            releases[0]!();
            releases[1]!();
            await Promise.all([first, flushing]);

            expect(resolved).toBe(true);
            expect(bodies).toHaveLength(2);
            expect(internals.queuedUpdates).toEqual([]);
            expect(internals.inflightUpdates).toBe(0);
            expect(internals.updateTimer).toBeNull();
            expect(internals.lastLocalSeq).toBe(2);
        } finally {
            await session.destroy();
            globalThis.fetch = originalFetch;
        }
    });

    test('explicit flush fails clearly while offline and keeps queued work', async () => {
        const originalFetch = globalThis.fetch;
        let calls = 0;
        globalThis.fetch = (async () => {
            calls += 1;
            return new Response('{}', { status: 200 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => 'token',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                canEdit: boolean;
                queuedUpdates: Uint8Array[];
            };
            internals.clientId = '';
            internals.status = 'offline';
            internals.canEdit = true;
            internals.queuedUpdates = [Y.encodeStateAsUpdate(new Y.Doc())];

            let failure: unknown = null;
            try {
                await session.flushLocalUpdates();
            } catch (error) {
                failure = error;
            }
            expect(failure instanceof Error).toBe(true);
            expect((failure as Error).message).toContain('Reconnect to the live session');
            expect(calls).toBe(0);
            expect(internals.queuedUpdates).toHaveLength(1);
        } finally {
            await session.destroy();
            globalThis.fetch = originalFetch;
        }
    });
});

describe('keepalive body limit', () => {
    test('uses keepalive only when requested and encoded JSON body fits under 60 KiB', async () => {
        const originalFetch = globalThis.fetch;
        const keepalives: Array<boolean | undefined> = [];
        const encodedSizes: number[] = [];
        globalThis.fetch = (async (
            _input: string | URL | Request,
            init?: RequestInit,
        ) => {
            keepalives.push(init?.keepalive);
            encodedSizes.push(new TextEncoder().encode(String(init?.body ?? '')).byteLength);
            return new Response('{}', { status: 200 });
        }) as typeof fetch;

        const session = new CollabSession({
            documentId: 'doc',
            initialContent: '',
            getToken: () => '',
            onRemoteText: () => {},
            onPresence: () => {},
            onStatus: () => {},
            onPermission: () => {},
        });

        try {
            const internals = session as unknown as {
                clientId: string;
                status: string;
                canEdit: boolean;
                queuedUpdates: Uint8Array[];
                flushUpdates: (
                    options?: { closing?: boolean; keepalive?: boolean },
                ) => Promise<boolean>;
            };
            internals.clientId = 'client';
            internals.status = 'connected';
            internals.canEdit = true;

            internals.queuedUpdates = [new Uint8Array([1])];
            await internals.flushUpdates();

            // 46053 raw bytes -> 61404 base64 chars + 33 JSON framing bytes = 61437.
            internals.queuedUpdates = [new Uint8Array(46053)];
            await internals.flushUpdates({ keepalive: true });

            // 46054 raw bytes -> 61408 base64 chars + 33 JSON framing bytes = 61441.
            internals.queuedUpdates = [new Uint8Array(46054)];
            await internals.flushUpdates({ keepalive: true });

            expect(keepalives).toEqual([false, true, false]);
            expect(encodedSizes).toEqual([37, 61437, 61441]);
            expect(encodedSizes[1]).toBeLessThanOrEqual(60 * 1024);
            expect(encodedSizes[2]).toBeGreaterThan(60 * 1024);
        } finally {
            session.destroy();
            globalThis.fetch = originalFetch;
        }
    });
});

describe('presence relative-position association', () => {
    test('a left-associated line-end caret stays before a peer newline run', () => {
        const local = new Y.Doc();
        const peer = new Y.Doc();
        local.getText('content').insert(0, 'abc\ndef');
        Y.applyUpdate(peer, Y.encodeStateAsUpdate(local));

        const text = local.getText('content');
        const markdown = text.toString();
        expect(caretAssocForMarkdown(markdown, 3)).toBe(-1);

        const left = Y.createRelativePositionFromTypeIndex(text, 3, -1);
        const right = Y.createRelativePositionFromTypeIndex(text, 3, 0);

        peer.getText('content').insert(3, '\n\n');
        Y.applyUpdate(local, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(local)));
        Y.applyUpdate(peer, Y.encodeStateAsUpdate(local, Y.encodeStateVector(peer)));

        const resolve = (position: Y.RelativePosition) =>
            Y.createAbsolutePositionFromRelativePosition(position, local)?.index ?? -1;

        expect(local.getText('content').toString()).toBe('abc\n\n\ndef');
        expect(resolve(left)).toBe(3);
        expect(resolve(right)).toBe(5);
    });

    test('a relative selection is unresolvable until the text update arrives', () => {
        const sender = new Y.Doc();
        const receiver = new Y.Doc();
        sender.getText('content').insert(0, 'abc');
        const relative = Y.createRelativePositionFromTypeIndex(
            sender.getText('content'),
            2,
            -1,
        );

        expect(Y.createAbsolutePositionFromRelativePosition(relative, receiver)).toBeNull();

        Y.applyUpdate(receiver, Y.encodeStateAsUpdate(sender));
        expect(
            Y.createAbsolutePositionFromRelativePosition(relative, receiver)?.index,
        ).toBe(2);
    });

    test('mid-text association follows the character as before', () => {
        const local = new Y.Doc();
        const peer = new Y.Doc();
        local.getText('content').insert(0, 'abcdef');
        Y.applyUpdate(peer, Y.encodeStateAsUpdate(local));

        const text = local.getText('content');
        expect(caretAssocForMarkdown(text.toString(), 2)).toBe(1);
        const right = Y.createRelativePositionFromTypeIndex(text, 2, 1);

        peer.getText('content').insert(0, 'XY');
        Y.applyUpdate(local, Y.encodeStateAsUpdate(peer, Y.encodeStateVector(local)));

        expect(Y.createAbsolutePositionFromRelativePosition(right, local)?.index).toBe(4);
    });
});

describe('isCollabPersistencePhase', () => {
    test('accepts the frozen phase names only', () => {
        for (const phase of ['clean', 'dirty', 'saving', 'error', 'conflict']) {
            expect(isCollabPersistencePhase(phase)).toBe(true);
        }
        expect(isCollabPersistencePhase('saved')).toBe(false);
        expect(isCollabPersistencePhase(undefined)).toBe(false);
    });
});
