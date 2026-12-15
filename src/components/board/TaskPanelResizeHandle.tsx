import { useEffect, useRef } from 'react';
import {
  DEFAULT_TASK_PANEL_WIDTH,
  MAX_TASK_PANEL_WIDTH,
  MIN_TASK_PANEL_WIDTH,
  setTaskPanelWidth,
} from '../../lib/settings';

interface TaskPanelResizeHandleProps {
  /** Current panel width, clamped by the panel for the current viewport. */
  width: number;
  /** Maximum width allowed at the current viewport size. */
  maxWidth: number;
}

const KEYBOARD_STEP = 16;

/**
 * The task inspector grows from its left edge. Dragging left widens it;
 * dragging right narrows it. The width is persisted with the task panel
 * preference, and double-clicking resets it to the default width.
 */
export function TaskPanelResizeHandle({ width, maxWidth }: TaskPanelResizeHandleProps) {
  const handleRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const startWidthRef = useRef(width);
  const rafIdRef = useRef<number | null>(null);
  const pendingWidthRef = useRef<number | null>(null);
  const maxWidthRef = useRef(maxWidth);
  maxWidthRef.current = maxWidth;

  useEffect(() => {
    const clamp = (value: number) => {
      const limit = Math.max(MIN_TASK_PANEL_WIDTH, Math.min(MAX_TASK_PANEL_WIDTH, maxWidthRef.current));
      return Math.max(MIN_TASK_PANEL_WIDTH, Math.min(limit, value));
    };

    const finishDrag = () => {
      if (!isDraggingRef.current) return;

      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }

      if (pendingWidthRef.current !== null) {
        setTaskPanelWidth(pendingWidthRef.current);
        pendingWidthRef.current = null;
      }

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
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!isDraggingRef.current) return;
      if (activePointerIdRef.current !== null && event.pointerId !== activePointerIdRef.current) return;

      const nextWidth = startWidthRef.current + (startXRef.current - event.clientX);
      pendingWidthRef.current = clamp(nextWidth);

      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(() => {
          if (pendingWidthRef.current !== null) {
            setTaskPanelWidth(pendingWidthRef.current);
            pendingWidthRef.current = null;
          }
          rafIdRef.current = null;
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') finishDrag();
    };

    // Pointer capture keeps the drag alive outside the window; pointerup,
    // pointercancel, focus loss, and a hidden tab all end it so the panel and
    // body cursor cannot get stuck. Re-renders read the viewport limit through
    // a ref, so the listeners are installed once.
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
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (isDraggingRef.current) finishDrag();
    };
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    activePointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a convenience; window listeners still finish it.
    }
    isDraggingRef.current = true;
    startXRef.current = event.clientX;
    startWidthRef.current = width;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const limit = Math.max(MIN_TASK_PANEL_WIDTH, Math.min(MAX_TASK_PANEL_WIDTH, maxWidth));
    let nextWidth: number | null = null;

    if (event.key === 'ArrowLeft') nextWidth = width + KEYBOARD_STEP;
    else if (event.key === 'ArrowRight') nextWidth = width - KEYBOARD_STEP;
    else if (event.key === 'Home') nextWidth = MIN_TASK_PANEL_WIDTH;
    else if (event.key === 'End') nextWidth = limit;

    if (nextWidth === null) return;
    event.preventDefault();
    setTaskPanelWidth(Math.max(MIN_TASK_PANEL_WIDTH, Math.min(limit, nextWidth)));
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const limit = Math.max(MIN_TASK_PANEL_WIDTH, Math.min(MAX_TASK_PANEL_WIDTH, maxWidth));
    setTaskPanelWidth(Math.max(MIN_TASK_PANEL_WIDTH, Math.min(limit, DEFAULT_TASK_PANEL_WIDTH)));
  };

  return (
    <div
      ref={handleRef}
      role="separator"
      aria-label="Resize task panel"
      aria-controls="nana-task-panel"
      aria-orientation="vertical"
      aria-valuemin={MIN_TASK_PANEL_WIDTH}
      aria-valuemax={Math.max(MIN_TASK_PANEL_WIDTH, Math.min(MAX_TASK_PANEL_WIDTH, maxWidth))}
      aria-valuenow={Math.round(Math.max(MIN_TASK_PANEL_WIDTH, Math.min(MAX_TASK_PANEL_WIDTH, maxWidth, width)))}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      className="task-panel__resize-handle"
      onPointerDown={handlePointerDown}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
    />
  );
}
