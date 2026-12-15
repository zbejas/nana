import type { AIChatModelOption } from '../ai/types';
import type { ChatAttachmentKind } from '../../api/chat/types';

export const CHAT_ATTACHMENT_ACCEPT =
  '.txt,.md,.markdown,.pdf,image/png,image/jpeg,image/webp,image/gif';

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const IMAGE_EXTENSIONS: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
};
const GENERIC_TYPES = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

function extensionOf(name: string): string {
  const clean = name.split(/[?#]/)[0] ?? name;
  const index = clean.lastIndexOf('.');
  return index >= 0 ? clean.slice(index + 1).toLowerCase() : '';
}

function mimeForExtension(extension: string): string {
  return IMAGE_EXTENSIONS[extension] ?? 'application/octet-stream';
}

function mimeBase(value: string): string {
  return (value || '').split(';')[0]?.trim().toLowerCase() ?? '';
}

/** Client-side hint only; the server re-detects from magic bytes. */
export function classifyChatFile(file: File): ChatAttachmentKind | null {
  const type = mimeBase(file.type);
  const name = (file.name || '').toLowerCase();
  if (type.startsWith('image/')) {
    return IMAGE_TYPES.has(type) ? 'image' : null;
  }
  if (type === 'application/pdf') return 'pdf';
  if (type === 'text/plain' || type === 'text/markdown' || type === 'text/x-markdown') {
    return 'text';
  }
  // A paste or drag can omit the declared type or use the generic one. The
  // server still validates the bytes, so fall back to the extension.
  if (!GENERIC_TYPES.has(type)) return null;
  const extension = extensionOf(name);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(extension)) return 'image';
  if (extension === 'pdf') return 'pdf';
  if (['txt', 'md', 'markdown'].includes(extension)) return 'text';
  return null;
}

/**
 * Give a clipboard/dropped file a usable name when the browser omitted it
 * (common for raw screenshots). Real names are preserved untouched.
 */
export function normalizePastedFile(file: File, index = 0): File {
  const name = (file.name || '').trim();
  if (name) return file;
  const type = mimeBase(file.type);
  let extension = extensionOf(name);
  if (!extension) {
    const match = Object.entries(IMAGE_EXTENSIONS).find(([, mime]) => mime === type);
    extension = match?.[0]
      ?? (type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : type === 'application/pdf' ? 'pdf' : 'png');
  }
  const suffix = `${Date.now().toString(36)}-${index + 1}`;
  const prefix = type.startsWith('image/') ? 'pasted-image' : type === 'application/pdf' ? 'pasted-file' : 'pasted-text';
  return new File([file], `${prefix}-${suffix}.${extension}`, {
    type: file.type || mimeForExtension(extension),
  });
}

export interface ClipboardLike {
  items?: ArrayLike<{ kind?: string; getAsFile?: () => File | null }> | null;
  files?: ArrayLike<File> | null;
}

/** Extract named files from a paste event, including raw screenshot images. */
export function filesFromClipboard(data: ClipboardLike | null | undefined): File[] {
  if (!data) return [];
  const files: File[] = [];
  if (data.items) {
    for (let index = 0; index < data.items.length; index += 1) {
      const item = data.items[index];
      if (!item || item.kind !== 'file') continue;
      const file = item.getAsFile?.();
      if (file) files.push(normalizePastedFile(file, files.length));
    }
  }
  if (files.length === 0 && data.files) {
    for (let index = 0; index < data.files.length; index += 1) {
      const file = data.files[index];
      if (file) files.push(normalizePastedFile(file, files.length));
    }
  }
  return files;
}

export function formatChatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** A short warning when the current model cannot use a selected file. */
export function attachmentModelWarning(
  kind: ChatAttachmentKind,
  model: AIChatModelOption | null,
): string | null {
  if (!model) return null;
  if (kind === 'image' && !model.vision) {
    return `${model.label} cannot read images. Switch to a vision-capable model or remove the image.`;
  }
  return null;
}
