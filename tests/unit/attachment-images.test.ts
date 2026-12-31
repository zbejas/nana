import { describe, expect, test } from 'bun:test';
import {
  isProtectedAttachmentUrl,
  normalizeImageSource,
  shouldRetryProtectedImage,
} from '../../src/lib/attachment-images';
import { applyAttachmentFileToken } from '../../src/lib/documents/attachments';

describe('attachment image sources', () => {
  test('rewrites legacy file URLs and clears blank values', () => {
    expect(normalizeImageSource('  /pb/api/files/tasks/task-1/shot.png  ')).toBe(
      '/api/v1/files/tasks/task-1/shot.png'
    );
    expect(normalizeImageSource('https://example.com/image.png')).toBe(
      'https://example.com/image.png'
    );
    expect(normalizeImageSource('')).toBeNull();
    expect(normalizeImageSource(undefined)).toBeNull();
  });

  test('recognizes protected file collections only', () => {
    expect(isProtectedAttachmentUrl('/api/v1/files/tasks/task-1/shot.png')).toBe(true);
    expect(isProtectedAttachmentUrl('/api/v1/files/tasks/task-1/shot.png?thumb=300x0')).toBe(true);
    expect(isProtectedAttachmentUrl('/api/v1/files/documents/doc-1/image.png')).toBe(true);
    expect(isProtectedAttachmentUrl('/api/v1/files/trash_documents/task-1/image.png')).toBe(true);
    expect(isProtectedAttachmentUrl('/api/v1/files/chat_attachments/chat-1/image.png')).toBe(true);
    expect(isProtectedAttachmentUrl('/pb/api/files/tasks/task-1/shot.png')).toBe(true);

    expect(isProtectedAttachmentUrl('/api/v1/files/users/user-1/avatar.png')).toBe(false);
    expect(isProtectedAttachmentUrl('/api/v1/public/documents/token/files/image.png')).toBe(false);
    expect(isProtectedAttachmentUrl('https://example.com/api/v1/files/tasks/task-1/shot.png')).toBe(false);
    expect(isProtectedAttachmentUrl('data:image/png;base64,AAAA')).toBe(false);
    expect(isProtectedAttachmentUrl('blob:https://nana.example/123')).toBe(false);
    expect(isProtectedAttachmentUrl('')).toBe(false);
  });

  test('allows one fresh-token retry for protected images', () => {
    const protectedUrl = '/api/v1/files/tasks/task-1/shot.png';
    expect(shouldRetryProtectedImage(protectedUrl, 0)).toBe(true);
    expect(shouldRetryProtectedImage(protectedUrl, 1)).toBe(false);
    expect(shouldRetryProtectedImage('https://example.com/image.png', 0)).toBe(false);
  });
});

describe('attachment file token URLs', () => {
  test('adds and replaces the token query parameter', () => {
    expect(
      applyAttachmentFileToken('/api/v1/files/tasks/task-1/shot.png?thumb=300x0', 'fresh')
    ).toBe('/api/v1/files/tasks/task-1/shot.png?thumb=300x0&token=fresh');

    expect(
      applyAttachmentFileToken('/api/v1/files/tasks/task-1/shot.png?token=old&thumb=300x0', 'fresh')
    ).toBe('/api/v1/files/tasks/task-1/shot.png?token=fresh&thumb=300x0');
  });

  test('keeps absolute URLs absolute and is a no-op without a token', () => {
    expect(
      applyAttachmentFileToken('https://nana.example/api/v1/files/tasks/task-1/shot.png?token=old', 'fresh')
    ).toBe('https://nana.example/api/v1/files/tasks/task-1/shot.png?token=fresh');

    const url = '/api/v1/files/tasks/task-1/shot.png?token=old';
    expect(applyAttachmentFileToken(url, '')).toBe(url);
  });
});
