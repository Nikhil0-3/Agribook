import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { IconButton } from './IconButton';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export function Sheet({ open, onClose, title, children, footer, className }: SheetProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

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
          <h3 className="text-display-sm text-ink-900">{title}</h3>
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
