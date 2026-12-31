import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyAttachmentFileToken,
  ensureAttachmentFileToken,
  getAttachmentUrlWithFreshToken,
  getCachedAttachmentFileToken,
} from './documents/attachments';
import {
  isProtectedAttachmentUrl,
  normalizeImageSource,
  shouldRetryProtectedImage,
} from './attachment-images';

export interface AttachmentImageState {
  src: string | null;
  loading: boolean;
  failed: boolean;
  onError: () => void;
}

interface InternalState {
  key: string;
  url: string | null;
  loading: boolean;
  failed: boolean;
  retries: number;
}

function initialState(rawSrc: string | null | undefined): InternalState {
  const key = rawSrc ?? '';
  const normalized = normalizeImageSource(rawSrc);
  if (!normalized) {
    return { key, url: null, loading: false, failed: false, retries: 0 };
  }
  if (!isProtectedAttachmentUrl(normalized)) {
    return { key, url: normalized, loading: false, failed: false, retries: 0 };
  }
  const token = getCachedAttachmentFileToken();
  if (!token) {
    return { key, url: null, loading: true, failed: false, retries: 0 };
  }
  return {
    key,
    url: applyAttachmentFileToken(normalized, token),
    loading: false,
    failed: false,
    retries: 0,
  };
}

function statesEqual(left: InternalState, right: InternalState): boolean {
  return (
    left.key === right.key &&
    left.url === right.url &&
    left.loading === right.loading &&
    left.failed === right.failed &&
    left.retries === right.retries
  );
}

/**
 * Resolve a protected attachment image through the current file token, retry
 * once with a fresh token after an error, and report a final failed state so
 * callers can render a placeholder instead of a broken image.
 */
export function useAttachmentImage(rawSrc: string | null | undefined): AttachmentImageState {
  const key = rawSrc ?? '';
  const [stored, setStored] = useState<InternalState>(() => initialState(rawSrc));
  const current = stored.key === key ? stored : initialState(rawSrc);
  const stateRef = useRef<InternalState>(current);
  stateRef.current = current;

  useEffect(() => {
    let cancelled = false;
    const initial = initialState(rawSrc);
    const normalized = normalizeImageSource(rawSrc);

    if (!initial.loading || !normalized) {
      setStored((previous) => (statesEqual(previous, initial) ? previous : initial));
      return;
    }

    setStored((previous) => (statesEqual(previous, initial) ? previous : initial));

    void ensureAttachmentFileToken()
      .then((token) => {
        if (cancelled) return;
        const nextUrl = applyAttachmentFileToken(normalized, token);
        setStored((previous) =>
          previous.key === initial.key
            ? { ...previous, url: nextUrl, loading: false, failed: false }
            : previous
        );
      })
      .catch(() => {
        if (cancelled) return;
        setStored((previous) =>
          previous.key === initial.key
            ? { ...previous, url: null, loading: false, failed: true }
            : previous
        );
      });

    return () => {
      cancelled = true;
    };
  }, [key]);

  const onError = useCallback(() => {
    const keyNow = rawSrc ?? '';
    const normalized = normalizeImageSource(rawSrc);
    if (!normalized) return;

    const currentState = stateRef.current.key === keyNow
      ? stateRef.current
      : initialState(rawSrc);

    if (shouldRetryProtectedImage(normalized, currentState.retries)) {
      const pending: InternalState = {
        ...currentState,
        url: null,
        loading: true,
        failed: false,
        retries: currentState.retries + 1,
      };
      stateRef.current = pending;
      setStored(pending);

      void getAttachmentUrlWithFreshToken(normalized)
        .then((freshUrl) => {
          setStored((previous) =>
            previous.key === keyNow
              ? { ...previous, url: freshUrl, loading: false, failed: false }
              : previous
          );
        })
        .catch(() => {
          setStored((previous) =>
            previous.key === keyNow
              ? { ...previous, url: null, loading: false, failed: true }
              : previous
          );
        });
      return;
    }

    const failedState: InternalState = {
      ...currentState,
      url: null,
      loading: false,
      failed: true,
    };
    stateRef.current = failedState;
    setStored(failedState);
  }, [rawSrc]);

  return {
    src: current.url,
    loading: current.loading,
    failed: current.failed,
    onError,
  };
}
