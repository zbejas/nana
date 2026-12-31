import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createDocument, createDocumentVersion, updateDocument } from '../../lib/documents';
import { saveDocumentWithMerge } from '../../lib/documents/save';
import { createLogger } from '../../lib/logger';

const logger = createLogger('DocActions');
import { getDefaultHomepageRoute, getLastNonDocumentRoute } from '../../lib/settings';
import type { Document } from '../../lib/documents/types';
import type { CollabFlushResult } from '../../lib/collaboration/protocol';

function finiteRevision(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function latestRevision(...values: unknown[]): number | null {
    let latest: number | null = null;
    for (const value of values) {
        const revision = finiteRevision(value);
        if (revision === null) continue;
        latest = latest === null ? revision : Math.max(latest, revision);
    }
    return latest;
}

interface UseDocumentActionsOptions {
    urlDocumentId: string | undefined;
    document: Document | null;
    title: string;
    content: string;
    tags: string[];
    newAttachments: File[];
    removedAttachments: string[];
    folderId?: string | null;
    creationSessionId: number;
    isReadOnly: boolean;
    isSavingRef: React.MutableRefObject<boolean>;
    onSave: (
        document: Document,
        options?: { creationSessionId?: number; preserveContent?: boolean },
    ) => void;
    onApplyMergedContent?: (content: string) => void;
    /** Flush the live room before a save/version snapshot. Null when offline. */
    onFlushContent?: () => Promise<CollabFlushResult | null>;
    onReset: () => void;
    onSetSaving: (saving: boolean) => void;
    onSetPublishing: (publishing: boolean) => void;
    onShowToast: (message: string, type: 'error' | 'success' | 'info') => void;
    onSetError: (error: string | null) => void;
}

export function useDocumentActions({
    urlDocumentId,
    document,
    title,
    content,
    tags,
    newAttachments,
    removedAttachments,
    folderId,
    creationSessionId,
    isReadOnly,
    isSavingRef,
    onSave,
    onApplyMergedContent,
    onFlushContent,
    onReset,
    onSetSaving,
    onSetPublishing,
    onShowToast,
    onSetError,
}: UseDocumentActionsOptions) {
    const navigate = useNavigate();
    const location = useLocation();
    const saveResetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cancelNavigateTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const creationSessionIdRef = useRef(creationSessionId);

    useEffect(() => {
        creationSessionIdRef.current = creationSessionId;
    }, [creationSessionId]);

    useEffect(() => {
        return () => {
            if (saveResetTimeoutRef.current) {
                clearTimeout(saveResetTimeoutRef.current);
                saveResetTimeoutRef.current = null;
            }

            if (cancelNavigateTimeoutRef.current) {
                clearTimeout(cancelNavigateTimeoutRef.current);
                cancelNavigateTimeoutRef.current = null;
            }
        };
    }, []);

    const handleSave = useCallback(async () => {
        if (isReadOnly) {
            onShowToast('Trash documents are read-only', 'info');
            return;
        }

        onSetSaving(true);
        isSavingRef.current = true;
        onSetError(null);

        try {
            const sessionAtStart = creationSessionIdRef.current;
            const saveTitle = title.trim() || 'Untitled';
            let savedDocument: Document;
            let preserveContent = false;

            // Check if we're creating a new document or updating existing
            if (urlDocumentId !== 'new' && document?.id) {
                const result = await saveDocumentWithMerge({
                    base: document,
                    title: saveTitle,
                    content,
                    tags,
                    attachments: newAttachments,
                    removeAttachments: removedAttachments,
                    onMergedContent: onApplyMergedContent,
                });
                savedDocument = result.document;
                // Metadata saves can advance the revision. Let the live room
                // write its pending body now so the saved record, the room,
                // and the version snapshot agree before the UI reports success.
                try {
                    const flushed = (await onFlushContent?.()) ?? null;
                    if (flushed) {
                        preserveContent = true;
                        const revision = latestRevision(savedDocument.revision, flushed.revision);
                        if (revision !== null) {
                            savedDocument = { ...savedDocument, revision };
                        }
                    }
                } catch (flushError) {
                    // A metadata-only save returned the room's last persisted
                    // body; do not let the atom adopt it over live content.
                    preserveContent = true;
                    logger.warn('Live content flush failed after save', {
                        error: flushError instanceof Error ? flushError.message : String(flushError),
                    });
                }
                logger.info('Document saved successfully', { id: document.id });
            } else {
                savedDocument = await createDocument({
                    title: saveTitle,
                    content: content.trim(),
                    tags,
                    folder: folderId || undefined,
                });

                // Upload attachments separately if there are any
                if (newAttachments.length > 0) {
                    savedDocument = await updateDocument(savedDocument.id, {
                        attachments: newAttachments,
                    });
                }

                logger.info('New document created', { id: savedDocument.id });

                if (creationSessionIdRef.current !== sessionAtStart) {
                    logger.debug('Skipping post-save navigation — a new document session started');
                    return;
                }
            }

            // Update the global state with saved document
            onSave(savedDocument, {
                creationSessionId: sessionAtStart,
                ...(preserveContent ? { preserveContent: true } : {}),
            });

            // If we just created a new document (from /document/new), navigate to its URL
            if (urlDocumentId === 'new') {
                navigate(`/document/${savedDocument.id}`, { replace: true });
            }
        } catch (err: any) {
            logger.error('Failed to save document', { error: err.message });
            onSetError(err.message || 'Failed to save document');
        } finally {
            onSetSaving(false);
            // Keep isSavingRef true for a short time to avoid subscription race
            if (saveResetTimeoutRef.current) {
                clearTimeout(saveResetTimeoutRef.current);
            }

            saveResetTimeoutRef.current = setTimeout(() => {
                isSavingRef.current = false;
            }, 200);
        }
    }, [
        title,
        content,
        tags,
        newAttachments,
        removedAttachments,
        document,
        folderId,
        creationSessionId,
        urlDocumentId,
        navigate,
        isSavingRef,
        onSave,
        onApplyMergedContent,
        onFlushContent,
        onSetSaving,
        onSetError,
        onShowToast,
        isReadOnly,
    ]);

    const handlePublish = useCallback(async () => {
        if (isReadOnly) {
            onShowToast('Trash documents are read-only', 'info');
            return;
        }

        if (!document?.id) {
            onShowToast('Save the note first before saving a version', 'error');
            return;
        }

        onSetPublishing(true);
        isSavingRef.current = true;

        try {
            // Persist the editor state first, then commit that exact revision.
            const saved = await saveDocumentWithMerge({
                base: document,
                title: title.trim() || 'Untitled',
                content,
                tags,
                attachments: newAttachments,
                removeAttachments: removedAttachments,
                onMergedContent: onApplyMergedContent,
            });
            // The room owns the body. Drain the client queue and flush the
            // room before the server commits a version; otherwise a debounce
            // window can snapshot the previous keystroke even though the
            // editor shows the new text.
            const flushed = (await onFlushContent?.()) ?? null;
            const revision = latestRevision(saved.document.revision, flushed?.revision)
                ?? finiteRevision(document.revision);
            const savedDocument = flushed && revision !== null
                ? { ...saved.document, revision }
                : saved.document;

            // Update global state with the save even if the version commit fails.
            onSave(savedDocument, {
                creationSessionId: creationSessionIdRef.current,
                ...(flushed ? { preserveContent: true } : {}),
            });

            if (revision === null) {
                throw new Error('Reload the note before saving a version.');
            }

            const result = await createDocumentVersion(document.id, revision);

            onShowToast(
                result.created ? 'Version saved' : 'No changes since the last version',
                result.created ? 'success' : 'info',
            );
        } catch (err: any) {
            logger.error('Failed to save version', { error: err.message });
            onShowToast(err.message || 'Failed to save version', 'error');
        } finally {
            onSetPublishing(false);
            isSavingRef.current = false;
        }
    }, [
        document?.id,
        document?.revision,
        title,
        content,
        tags,
        newAttachments,
        removedAttachments,
        isSavingRef,
        onSave,
        onApplyMergedContent,
        onFlushContent,
        onSetPublishing,
        onShowToast,
        isReadOnly,
    ]);

    const handleCancel = useCallback(() => {
        logger.debug('[DocumentEditor] handleCancel called');
        onReset();
        const fallbackRoute = getDefaultHomepageRoute();
        const previousRoute = getLastNonDocumentRoute();
        const currentRouteWithSearch = `${location.pathname}${location.search}`;
        const nextRoute = previousRoute && previousRoute !== currentRouteWithSearch
            ? previousRoute
            : fallbackRoute;

        logger.debug('[DocumentEditor] Reset called, navigating to previous route', { nextRoute });
        // Use setTimeout to ensure state updates before navigation
        if (cancelNavigateTimeoutRef.current) {
            clearTimeout(cancelNavigateTimeoutRef.current);
        }

        cancelNavigateTimeoutRef.current = setTimeout(() => {
            navigate(nextRoute);
        }, 0);
    }, [onReset, navigate, location.pathname, location.search]);

    return {
        handleSave,
        handlePublish,
        handleCancel,
    };
}
