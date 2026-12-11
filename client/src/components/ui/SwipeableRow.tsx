import React, { useRef, useState } from 'react';
import { Edit3, Trash2 } from 'lucide-react';
import { cn } from '../../lib/cn';

export interface SwipeableRowProps {
  children: React.ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  editLabel?: string;
  deleteLabel?: string;
  disabled?: boolean;
  className?: string;
}

const ACTION_WIDTH = 128;
const OPEN_THRESHOLD = 48;

export function SwipeableRow({
  children,
  onEdit,
  onDelete,
  editLabel = 'Edit',
  deleteLabel = 'Delete',
  disabled = false,
  className
}: SwipeableRowProps) {
  const hasActions = !disabled && Boolean(onEdit || onDelete);
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const startOffsetRef = useRef(0);
  const horizontalLockedRef = useRef(false);

  const actionPanelWidth = onEdit && onDelete ? ACTION_WIDTH : ACTION_WIDTH / 2;

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasActions || e.touches.length !== 1) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    startOffsetRef.current = offsetX;
    horizontalLockedRef.current = false;
    setDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!hasActions || startXRef.current === null || startYRef.current === null) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;

    if (!horizontalLockedRef.current) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
        startXRef.current = null;
        setDragging(false);
        return;
      }
      if (Math.abs(dx) > 10) {
        horizontalLockedRef.current = true;
      }
    }

    if (horizontalLockedRef.current) {
      const next = Math.max(-actionPanelWidth, Math.min(0, startOffsetRef.current + dx));
      setOffsetX(next);
    }
  };

  const handleTouchEnd = () => {
    if (!hasActions) return;
    setDragging(false);
    startXRef.current = null;
    startYRef.current = null;
    if (offsetX < -OPEN_THRESHOLD) {
      setOffsetX(-actionPanelWidth);
    } else {
      setOffsetX(0);
    }
  };

  if (!hasActions) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div className={cn('relative overflow-hidden', className)}>
      {/* Revealed action tray on left-swipe */}
      <div
        className="absolute inset-y-0 right-0 flex items-stretch"
        style={{ width: actionPanelWidth }}
        aria-hidden={offsetX === 0}
      >
        {onEdit ? (
          <button
            type="button"
            tabIndex={offsetX === 0 ? -1 : 0}
            onClick={() => {
              setOffsetX(0);
              onEdit();
            }}
            className="flex-1 min-h-[44px] bg-brand-700 text-surface flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-surface"
          >
            <Edit3 className="w-4 h-4" aria-hidden="true" />
            <span>{editLabel}</span>
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            tabIndex={offsetX === 0 ? -1 : 0}
            onClick={() => {
              setOffsetX(0);
              onDelete();
            }}
            className="flex-1 min-h-[44px] bg-red-600 text-surface flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-surface"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>{deleteLabel}</span>
          </button>
        ) : null}
      </div>

      {/* Foreground row content */}
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: dragging ? 'none' : 'transform 180ms ease-out'
        }}
        className="relative bg-surface z-10 touch-pan-y"
      >
        {children}
      </div>
    </div>
  );
}
