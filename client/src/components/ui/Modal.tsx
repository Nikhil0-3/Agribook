import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { IconButton } from './IconButton';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl'
};

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  children,
  footer,
  className
}: ModalProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink-900/50"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'w-full rounded-card border border-sand-200 bg-surface shadow-soft overflow-hidden',
          SIZE_MAP[size],
          className
        )}
      >
        <div className="px-5 py-4 border-b border-sand-200 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-display-sm text-ink-900">{title}</h3>
            {description ? <p className="text-sm text-ink-500 mt-0.5">{description}</p> : null}
          </div>
          <IconButton
            aria-label={t('ui.close')}
            variant="ghost"
            onClick={onClose}
            icon={<X className="w-5 h-5" aria-hidden="true" />}
          />
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto">{children}</div>

        {footer ? (
          <div className="px-5 py-3 border-t border-sand-200 bg-sand-50 flex justify-end gap-2">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
