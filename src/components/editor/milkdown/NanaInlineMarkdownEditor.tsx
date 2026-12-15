import { useEffect, useRef, useState } from 'react';
import { cn } from '../../ui';
import { NanaMarkdownEditor } from './NanaMarkdownEditor';

export interface NanaInlineMarkdownEditorProps {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  readOnly?: boolean;
  minHeight?: number | string;
  ariaLabel?: string;
  className?: string;
  showToolbar?: boolean;
  enableSlash?: boolean;
  resizable?: boolean;
  resizeStorageKey?: string;
}

const MIN_RESIZE_HEIGHT = 140;
const MAX_RESIZE_HEIGHT_RATIO = 0.85;
const RESIZE_KEYBOARD_STEP = 24;

function maxResizeHeight(viewportHeight: number): number {
  return Math.max(MIN_RESIZE_HEIGHT, Math.floor(viewportHeight * MAX_RESIZE_HEIGHT_RATIO));
}

function readStoredHeight(key: string | undefined): number | null {
  if (!key || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < MIN_RESIZE_HEIGHT) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredHeight(key: string | undefined, height: number | null): void {
  if (!key || typeof window === 'undefined') return;
  try {
    if (height === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(height));
  } catch {
    // Storage can be unavailable in private or locked-down contexts.
  }
}

/**
 * Compact WYSIWYG for task descriptions and comment composers. Same Markdown
 * contract as the document editor, no source pane.
 */
export function NanaInlineMarkdownEditor({
  value,
  onChange,
  placeholder = 'Add a description…',
  readOnly = false,
  minHeight = 88,
  ariaLabel = 'Description',
  className,
  showToolbar = true,
  enableSlash = true,
  resizable = false,
  resizeStorageKey,
}: NanaInlineMarkdownEditorProps) {
  const canResize = resizable && !readOnly;
  const activeStorageKey = canResize ? resizeStorageKey : undefined;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const storageKeyRef = useRef(activeStorageKey);
  storageKeyRef.current = activeStorageKey;

  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window === 'undefined' ? 900 : window.innerHeight,
  );
  const [manualHeight, setManualHeight] = useState<number | null>(() => readStoredHeight(activeStorageKey));
  const [measuredHeight, setMeasuredHeight] = useState<number>(() => {
    if (typeof minHeight === 'number') return minHeight;
    return MIN_RESIZE_HEIGHT;
  });

  // Drag state. Listeners are installed once per resize-capable mount; the
  // pending height is updated through a ref and applied on a frame.
  const isDraggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const startYRef = useRef(0);
  const startHeightRef = useRef(MIN_RESIZE_HEIGHT);
  const rafRef = useRef<number | null>(null);
  const pendingHeightRef = useRef<number | null>(null);
  const latestHeightRef = useRef<number | null>(null);

  const maxHeight = maxResizeHeight(viewportHeight);
  const effectiveHeight = manualHeight === null
    ? null
    : Math.max(MIN_RESIZE_HEIGHT, Math.min(maxHeight, manualHeight));

  useEffect(() => {
    if (!canResize) {
      setManualHeight(null);
      return;
    }
    setManualHeight(readStoredHeight(activeStorageKey));
  }, [canResize, activeStorageKey]);

  useEffect(() => {
    if (!canResize || typeof window === 'undefined') return;
    const update = () => setViewportHeight(window.innerHeight);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [canResize]);

  useEffect(() => {
    const element = wrapperRef.current;
    if (!canResize || !element || typeof ResizeObserver === 'undefined') return;
    const measure = () => setMeasuredHeight(Math.round(element.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [canResize]);

  useEffect(() => {
    if (!canResize) return;

    const clamp = (value: number) => {
      const limit = maxResizeHeight(window.innerHeight);
      return Math.max(MIN_RESIZE_HEIGHT, Math.min(limit, Math.round(value)));
    };

    const finishDrag = () => {
      if (!isDraggingRef.current) return;

      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      const nextHeight = pendingHeightRef.current ?? latestHeightRef.current;
      pendingHeightRef.current = null;
      latestHeightRef.current = null;

      isDraggingRef.current = false;
      const pointerId = activePointerIdRef.current;
      activePointerIdRef.current = null;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';

      const handle = handleRef.current;
      if (handle && pointerId !== null) {
        try {
          if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
        } catch {
          // The browser may have released capture already.
        }
      }

      if (nextHeight !== null) {
        const clamped = clamp(nextHeight);
        setManualHeight(clamped);
        writeStoredHeight(storageKeyRef.current, clamped);
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!isDraggingRef.current) return;
      if (activePointerIdRef.current !== null && event.pointerId !== activePointerIdRef.current) return;

      const nextHeight = clamp(startHeightRef.current + (event.clientY - startYRef.current));
      pendingHeightRef.current = nextHeight;

      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          const pending = pendingHeightRef.current;
          if (pending !== null) {
            latestHeightRef.current = pending;
            setManualHeight(pending);
            pendingHeightRef.current = null;
          }
          rafRef.current = null;
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') finishDrag();
    };

    document.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('blur', finishDrag);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      window.removeEventListener('blur', finishDrag);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (isDraggingRef.current) finishDrag();
    };
  }, [canResize]);

  const handleResizePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!canResize) return;
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    activePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a convenience; window listeners still finish it.
    }
    isDraggingRef.current = true;
    pendingHeightRef.current = null;
    latestHeightRef.current = null;
    startYRef.current = event.clientY;
    startHeightRef.current = effectiveHeight
      ?? wrapperRef.current?.getBoundingClientRect().height
      ?? measuredHeight;
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
  };

  const handleResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!canResize) return;
    const current = Math.round(effectiveHeight ?? measuredHeight);
    let nextHeight: number | null = null;

    if (event.key === 'ArrowUp') nextHeight = current - RESIZE_KEYBOARD_STEP;
    else if (event.key === 'ArrowDown') nextHeight = current + RESIZE_KEYBOARD_STEP;
    else if (event.key === 'Home') nextHeight = MIN_RESIZE_HEIGHT;
    else if (event.key === 'End') nextHeight = maxHeight;

    if (nextHeight === null) return;
    event.preventDefault();
    event.stopPropagation();
    const clamped = Math.max(MIN_RESIZE_HEIGHT, Math.min(maxHeight, nextHeight));
    setManualHeight(clamped);
    writeStoredHeight(activeStorageKey, clamped);
  };

  const handleResizeDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!canResize) return;
    event.preventDefault();
    event.stopPropagation();
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingHeightRef.current = null;
    latestHeightRef.current = null;
    setManualHeight(null);
    writeStoredHeight(activeStorageKey, null);
  };

  const minHeightStyle = typeof minHeight === 'number' ? `${minHeight}px` : minHeight;
  const wrapperStyle = effectiveHeight !== null
    ? { height: `${effectiveHeight}px` }
    : minHeightStyle
      ? { minHeight: minHeightStyle }
      : undefined;
  const ariaNow = Math.round(effectiveHeight ?? measuredHeight);

  return (
    <div
      ref={wrapperRef}
      className={cn(
        'nana-inline-editor relative flex flex-col overflow-hidden rounded-control border bg-surface-sunken transition-[background-color,border-color,box-shadow] duration-150',
        readOnly
          ? 'border-transparent bg-transparent'
          : 'border-line focus-within:border-signal/60 focus-within:bg-surface focus-within:ring-4 focus-within:ring-signal/10',
        canResize && 'nana-inline-editor--resizable',
        effectiveHeight !== null && 'nana-inline-editor--sized',
        className,
      )}
      style={wrapperStyle}
    >
      <NanaMarkdownEditor
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        placeholder={placeholder}
        ariaLabel={ariaLabel}
        compact
        showToolbar={showToolbar && !readOnly}
        enableSlash={enableSlash && !readOnly}
        className="nana-milkdown--inline"
      />
      {canResize && (
        <div
          ref={handleRef}
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize text field"
          aria-valuemin={MIN_RESIZE_HEIGHT}
          aria-valuemax={maxHeight}
          aria-valuenow={ariaNow}
          tabIndex={0}
          title="Drag to resize. Double-click to reset."
          className="nana-inline-editor__resize-handle"
          onPointerDown={handleResizePointerDown}
          onKeyDown={handleResizeKeyDown}
          onDoubleClick={handleResizeDoubleClick}
        >
          <svg
            viewBox="0 0 10 10"
            className="nana-inline-editor__resize-grip"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M9 3 3 9M9 6 6 9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        </div>
      )}
    </div>
  );
}
