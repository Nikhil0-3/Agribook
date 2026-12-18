import React, { useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { cn } from '../../lib/cn';
import { IconButton } from './IconButton';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  titleIcon?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Sheet({ open, onClose, title, titleIcon, children, footer, className }: SheetProps) {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);

  useFocusTrap({ active: open, containerRef: panelRef, onClose, lockScroll: true });

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end md:items-stretch md:justify-end bg-ink-900/50"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full max-h-[88vh] md:max-h-full md:w-[440px] bg-surface border-t md:border-t-0 md:border-l border-sand-200',
          'rounded-t-[20px] md:rounded-none shadow-card flex flex-col overflow-hidden',
          className
        )}
      >
        <div aria-hidden="true" className="md:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1 rounded-chip bg-sand-200" />
        </div>
        <div className="px-4 py-3 md:px-5 md:py-4 border-b border-sand-200 flex items-center justify-between gap-3">
          <h3 className="text-display-sm text-ink-900 flex items-center gap-2 min-w-0">
            {titleIcon}
            <span className="truncate">{title}</span>
          </h3>
          <IconButton
            aria-label={t('ui.close')}
            variant="ghost"
            onClick={onClose}
            icon={<X className="w-5 h-5" aria-hidden="true" />}
          />
        </div>

        <div className="p-4 md:p-5 overflow-y-auto flex-1">{children}</div>

        {footer ? (
          <div className="px-4 py-3 md:px-5 border-t border-sand-200 bg-sand-50 flex justify-end gap-2">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
