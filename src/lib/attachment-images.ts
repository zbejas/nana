import { rewriteLegacyFileUrl } from './legacy-urls';

/**
 * Protected collections served through `/api/v1/files/:collection/:recordId/:filename`.
 * The `users` collection is intentionally absent: avatar files are not protected.
 */
const PROTECTED_FILE_COLLECTIONS = new Set([
  'documents',
  'tasks',
  'trash_documents',
  'chat_attachments',
]);

/** Rewrite legacy file URLs and discard blank image sources. */
export function normalizeImageSource(src: string | null | undefined): string | null {
  if (typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  return rewriteLegacyFileUrl(trimmed) ?? null;
}

function isSameOrigin(url: string): boolean {
  if (!/^https?:\/\//i.test(url) && !url.startsWith('//')) {
    return true;
  }
  if (typeof window === 'undefined' || !window.location?.origin) {
    return false;
  }
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

/** True for protected `/api/v1/files/<collection>/...` images on this origin. */
export function isProtectedAttachmentUrl(src: string | null | undefined): boolean {
  const normalized = normalizeImageSource(src);
  if (!normalized || /^(?:data|blob):/i.test(normalized)) return false;
  if (!isSameOrigin(normalized)) return false;

  let pathname: string;
  try {
    pathname = new URL(normalized, 'http://nana.local').pathname;
  } catch {
    return false;
  }

  const match = /^\/api\/v1\/files\/([^/]+)\//.exec(pathname);
  return Boolean(match && PROTECTED_FILE_COLLECTIONS.has(match[1]!));
}

/** Retry a protected image at most once with a freshly minted file token. */
export function shouldRetryProtectedImage(
  src: string | null | undefined,
  retries: number
): boolean {
  return retries < 1 && isProtectedAttachmentUrl(src);
}
