import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { LockClosedIcon, PaperClipIcon, PaperAirplaneIcon, StopIcon } from '@heroicons/react/24/outline';
import { ChatAttachmentTray } from './ChatAttachmentTray';
import { ChatContextUsage } from './ChatContextUsage';
import { CHAT_ATTACHMENT_ACCEPT, filesFromClipboard } from '../../lib/chat/attachments';
import type { AIChatModelOption } from '../../lib/ai/types';
import type { ChatUsage } from '../../api/chat/types';
import type { ChatMode, PendingChatAttachment } from '../../lib/chat/types';

export const CHAT_MESSAGE_LIMIT = 12_000;
const WARN_AT = CHAT_MESSAGE_LIMIT - 1_500;
/** Matches the composer textarea's `max-h-48`. */
const MAX_COMPOSER_HEIGHT = 192;
/** Let the dock's width animation finish before re-measuring the textarea. */
const WIDTH_SETTLE_MS = 120;

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  mode: ChatMode;
  streaming: boolean;
  stopping: boolean;
  /** True when the conversation cannot accept a new message right now. */
  disabled?: boolean;
  /** Short explanation shown above a disabled composer. */
  disabledReason?: string | null;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  /** Model selector or other compact control in the composer toolbar. */
  modelControl?: ReactNode;
  contextUsage?: ChatUsage | null;
  contextModel?: AIChatModelOption | null;
  attachments?: PendingChatAttachment[];
  attachmentsEnabled?: boolean;
  uploadingAttachments?: boolean;
  attachmentError?: string | null;
  attachmentWarning?: string | null;
  onAddFiles?: (files: FileList | File[] | null) => void;
  onRemoveAttachment?: (localId: string) => void;
}

export function ChatComposer({
  value,
  onChange,
  onSend,
  onStop,
  mode,
  streaming,
  stopping,
  disabled = false,
  disabledReason = null,
  textareaRef,
  modelControl,
  contextUsage = null,
  contextModel = null,
  attachments = [],
  attachmentsEnabled = false,
  uploadingAttachments = false,
  attachmentError = null,
  attachmentWarning = null,
  onAddFiles,
  onRemoveAttachment,
}: ChatComposerProps) {
  const localRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const ref = textareaRef ?? localRef;
  const id = useId();
  const [draggingFiles, setDraggingFiles] = useState(false);
  const tooLong = value.length > CHAT_MESSAGE_LIMIT;
  const nearLimit = value.length >= WARN_AT;
  const hasReadyAttachments = attachments.some(
    (attachment) => attachment.status === 'ready' && attachment.ref,
  );
  const canSend = (value.trim().length > 0 || hasReadyAttachments)
    && !tooLong
    && !streaming
    && !uploadingAttachments
    && !attachmentWarning
    && !disabled;

  const resize = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // The dock stays mounted at width 0 while it is closed. Measuring there
    // wraps the placeholder one character per line and pins the textarea to
    // its maximum height, so the composer opened huge until the next
    // keystroke. Only measure once the textarea has wrapping room.
    const styles = window.getComputedStyle(el);
    const contentWidth = el.clientWidth
      - Number.parseFloat(styles.paddingLeft)
      - Number.parseFloat(styles.paddingRight);
    if (contentWidth <= 0) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_COMPOSER_HEIGHT)}px`;
  }, [ref]);

  useLayoutEffect(() => {
    resize();
  }, [resize, value]);

  // Text wraps differently at a different width, so re-measure when the dock
  // is resized or opened, the history panel toggles, or the window changes.
  // The dock animates its width while opening, so measure once the width has
  // settled rather than on every frame. Measuring from a timer also keeps the
  // height change out of the observer callback, which would report a resize
  // loop.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let lastWidth = -1;
    let timer = 0;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      if (width === lastWidth) return;
      lastWidth = width;
      window.clearTimeout(timer);
      timer = window.setTimeout(resize, WIDTH_SETTLE_MS);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [resize, ref]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) onSend();
  };

  const canAddFiles = attachmentsEnabled && !disabled && !streaming && !uploadingAttachments;

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!canAddFiles) return;
    const files = filesFromClipboard(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    onAddFiles?.(files);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAddFiles || !Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDraggingFiles(true);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!canAddFiles) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    setDraggingFiles(false);
    onAddFiles?.(files);
  };

  return (
    <div className="w-full">
      {disabled && disabledReason && (
        <p
          className="mb-1.5 flex items-start gap-1.5 px-1 text-[11.5px] leading-relaxed text-ink-muted"
          role="status"
        >
          <LockClosedIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{disabledReason}</span>
        </p>
      )}
      <div
        className={`rounded-panel border p-1.5 transition-colors ${
          disabled
            ? 'border-line bg-surface-sunken/60'
            : draggingFiles
              ? 'border-signal bg-surface ring-4 ring-signal/10'
              : 'border-line bg-surface focus-within:border-signal/50 focus-within:ring-4 focus-within:ring-signal/10'
        }`}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDraggingFiles(false);
          }
        }}
        onDrop={handleDrop}
      >
        {attachmentsEnabled && (
          <ChatAttachmentTray
            attachments={attachments}
            error={attachmentError}
            warning={attachmentWarning}
            onRemove={(localId) => onRemoveAttachment?.(localId)}
          />
        )}

        <label htmlFor={id} className="sr-only">
          Message Nana
        </label>
        <textarea
          id={id}
          ref={ref}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          disabled={disabled}
          placeholder={disabled
            ? 'Chat is paused'
            : mode === 'edit'
              ? 'Ask anything, or tell Nana what to change…'
              : 'Ask about your notes…'}
          rows={1}
          className="max-h-48 w-full resize-none overflow-y-auto scrollbar-autohide bg-transparent px-3 pb-1 pt-2.5 text-[14px] leading-relaxed text-ink placeholder:text-ink-muted focus:outline-none disabled:cursor-not-allowed"
          style={{ minHeight: '2.75rem' }}
        />

        <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {attachmentsEnabled && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept={CHAT_ATTACHMENT_ACCEPT}
                  className="sr-only"
                  onChange={(event) => {
                    onAddFiles?.(event.target.files);
                    event.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={disabled || streaming || uploadingAttachments}
                  aria-label="Attach files"
                  title="Attach files or paste an image"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-line bg-surface text-ink-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:w-8"
                >
                  <PaperClipIcon className="h-[1.05rem] w-[1.05rem]" aria-hidden="true" />
                </button>
              </>
            )}
            {modelControl}
            {nearLimit ? (
              <span
                className={`select-none text-[11px] tabular-nums ${tooLong ? 'text-danger' : 'text-warning'}`}
                aria-live="polite"
              >
                {value.length.toLocaleString()} / {CHAT_MESSAGE_LIMIT.toLocaleString()} characters
              </span>
            ) : (
              <span className="hidden select-none text-[11.5px] text-ink-muted sm:block">
                {disabled
                  ? 'Read-only'
                  : attachmentsEnabled
                    ? 'Enter to send · Shift+Enter for a new line · Paste images'
                    : 'Enter to send · Shift+Enter for a new line'}
              </span>
            )}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1">
            <ChatContextUsage usage={contextUsage} model={contextModel} />
            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                disabled={stopping}
                aria-label="Stop response"
                title="Stop response"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control border border-line bg-surface-raised text-ink transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
              >
                <StopIcon className="h-[1.1rem] w-[1.1rem]" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSend}
                disabled={!canSend}
                aria-label="Send message"
                title={disabled ? disabledReason ?? 'Chat is paused' : 'Send message'}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-signal-bright text-on-signal transition-colors hover:bg-signal-bright-strong disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
              >
                <PaperAirplaneIcon className="h-[1.1rem] w-[1.1rem]" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
