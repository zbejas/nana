import { useEffect, useId, useRef, useState } from 'react';
import {
  AdjustmentsHorizontalIcon,
  ChevronDownIcon,
  PaperClipIcon,
  PlusIcon,
  XMarkIcon,
} from '@heroicons/react/20/solid';
import type { BoardColumn } from '../../lib/boards';
import type { TaskDraft, TaskPriority } from '../../lib/tasks';
import { toIsoDay } from '../../lib/board-preferences';
import { filesFromClipboard } from '../../lib/chat/attachments';
import { AttachmentImage, Button, Field, Input, Select, Textarea, cn } from '../ui';
import { PRIORITIES } from './board-config';

const ACCEPTED_TYPES = 'image/*,application/pdf,text/plain,text/markdown';
const MAX_FILES = 20;
const MAX_FILE_BYTES = 50 * 1024 * 1024;

interface TaskComposerProps {
  status: string;
  columns: BoardColumn[];
  autoFocus?: boolean;
  onCancel: () => void;
  onSubmit: (draft: TaskDraft) => Promise<void>;
}

function ComposerFileChip({
  file,
  onRemove,
}: {
  file: File;
  onRemove: () => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const isImage = file.type.startsWith('image/');

  useEffect(() => {
    if (!isImage) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, isImage]);

  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-control border border-line bg-surface-sunken py-1 pl-1 pr-1.5 text-[11px] text-ink-secondary">
      <AttachmentImage
        src={previewUrl}
        alt=""
        className="h-7 w-7 shrink-0 rounded-[4px] object-cover"
        aria-hidden="true"
        fallback={
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] bg-surface text-ink-muted">
            <PaperClipIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        }
      />
      <span className="max-w-[10rem] truncate">{file.name || 'Pasted image'}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${file.name || 'file'}`}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-ink-muted transition-colors hover:bg-surface hover:text-ink"
      >
        <XMarkIcon className="h-3 w-3" aria-hidden="true" />
      </button>
    </span>
  );
}

/**
 * Lane composer: title first, with an optional details drawer. It sits at the
 * top of a lane so the primary action never scrolls out of view.
 */
export function TaskComposer({
  status,
  columns,
  autoFocus = true,
  onCancel,
  onSubmit,
}: TaskComposerProps) {
  const id = useId();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority | ''>('');
  const [dueDate, setDueDate] = useState('');
  const [labels, setLabels] = useState('');
  const [taskStatus, setTaskStatus] = useState(status);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTaskStatus(status);
  }, [status]);

  useEffect(() => {
    if (!autoFocus) return;
    const frame = window.requestAnimationFrame(() => {
      titleRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [autoFocus]);

  const addFiles = (incoming: FileList | File[] | null) => {
    if (!incoming) return;
    const list = Array.from(incoming);
    if (list.length === 0) return;
    let nextError: string | null = null;
    const next = [...files];

    for (const file of list) {
      if (next.length >= MAX_FILES) {
        nextError = `A task can hold up to ${MAX_FILES} files.`;
        break;
      }
      if (file.size <= 0) {
        nextError = `${file.name || 'That file'} is empty.`;
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        nextError = `${file.name || 'That file'} is larger than 50 MB.`;
        continue;
      }
      next.push(file);
    }

    setFiles(next);
    if (nextError) setError(nextError);
    else if (error?.includes('file') || error?.includes('empty') || error?.includes('MB')) setError(null);
  };

  const submit = async () => {
    if (!title.trim() || saving) {
      setError('Give the task a title first.');
      titleRef.current?.focus();
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        title: title.trim(),
        description,
        status: taskStatus,
        priority,
        due_date: dueDate ? toIsoDay(new Date(`${dueDate}T00:00:00`)) : '',
        labels: labels
          .split(',')
          .map((label) => label.trim())
          .filter(Boolean),
        ...(files.length > 0 ? { files } : {}),
      });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not add the task.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault();
          if (detailsOpen) setDetailsOpen(false);
          else onCancel();
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          void submit();
        }
      }}
      onPaste={(event) => {
        const pasted = filesFromClipboard(event.clipboardData);
        if (pasted.length === 0) return;
        event.preventDefault();
        addFiles(pasted);
      }}
      onDragOver={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        setDraggingFiles(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDraggingFiles(false);
        }
      }}
      onDrop={(event) => {
        const dropped = Array.from(event.dataTransfer.files ?? []);
        if (dropped.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        setDraggingFiles(false);
        addFiles(dropped);
      }}
      aria-label="New task"
      data-lane-composer={status}
      className={cn(
        'mb-2 rounded-[7px] border bg-surface p-2.5 shadow-none transition-colors',
        draggingFiles ? 'border-signal' : 'border-line-strong',
      )}
    >
      <Input
        ref={titleRef}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
          if (error && event.target.value.trim()) setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !detailsOpen) {
            event.preventDefault();
            void submit();
          }
        }}
        placeholder="What needs to happen?"
        aria-label="Task title"
        autoComplete="off"
        invalid={Boolean(error) && !title.trim()}
        className="h-9 px-2.5 text-[13px]"
      />

      {detailsOpen && (
        <div className="mt-2.5 space-y-2.5">
          <Textarea
            rows={4}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Context, acceptance criteria, links…"
            aria-label="Task details"
            className="min-h-24 resize-y px-2.5 py-2 text-[12px]"
          />

          <div className="grid grid-cols-2 gap-2">
            <Field label="Column" htmlFor={`${id}-status`}>
              <Select
                id={`${id}-status`}
                value={taskStatus}
                onChange={(event) => setTaskStatus(event.target.value)}
                className="h-8 px-2 text-[12px]"
              >
                {columns.map((column) => (
                  <option key={column.slug} value={column.slug}>
                    {column.name}
                  </option>
                ))}
                <option value="planned">Planned</option>
              </Select>
            </Field>
            <Field label="Priority" htmlFor={`${id}-priority`}>
              <Select
                id={`${id}-priority`}
                value={priority}
                onChange={(event) => setPriority(event.target.value as TaskPriority | '')}
                className="h-8 px-2 text-[12px]"
              >
                <option value="">None</option>
                {PRIORITIES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Due" htmlFor={`${id}-due`} optional>
              <Input
                id={`${id}-due`}
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="h-8 px-2 text-[12px]"
              />
            </Field>
            <Field label="Labels" htmlFor={`${id}-labels`} optional>
              <Input
                id={`${id}-labels`}
                value={labels}
                onChange={(event) => setLabels(event.target.value)}
                placeholder="research, writing"
                className="h-8 px-2 text-[12px]"
              />
            </Field>
          </div>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        multiple
        accept={ACCEPTED_TYPES}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          addFiles(event.target.files);
          event.target.value = '';
        }}
      />

      {files.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Attached files">
          {files.map((file, index) => (
            <ComposerFileChip
              key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
              file={file}
              onRemove={() => setFiles((current) => current.filter((_, item) => item !== index))}
            />
          ))}
        </div>
      )}

      {error && (
        <p className="mt-2 text-[11.5px] leading-relaxed text-danger" role="alert">
          {error}
        </p>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setDetailsOpen((open) => !open)}
          aria-expanded={detailsOpen}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-control px-1.5 text-[11.5px] font-medium text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
        >
          <AdjustmentsHorizontalIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {detailsOpen ? 'Hide details' : 'Details'}
          <ChevronDownIcon
            className={cn('h-3 w-3 shrink-0 transition-transform', detailsOpen && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label="Attach an image or file"
          title="Attach an image or file (or paste / drop one)"
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-control px-1.5 text-[11.5px] font-medium text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
        >
          <PaperClipIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Attach</span>
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 whitespace-nowrap px-2"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            className="h-8 whitespace-nowrap px-2.5"
            icon={<PlusIcon />}
            loading={saving}
          >
            Add task
          </Button>
        </div>
      </div>
    </form>
  );
}
