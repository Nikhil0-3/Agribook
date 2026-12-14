import React, { useId } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { AuthImage } from './AuthImage';
import { Button } from './Button';

export interface FileUploadProps {
  label?: string;
  buttonLabel?: string;
  hint?: string;
  error?: string;
  accept?: string;
  capture?: 'environment' | 'user';
  previewUrl?: string | null;
  onFileSelect: (file: File | null) => void;
  onClear?: () => void;
  className?: string;
}

export function FileUpload({
  label,
  buttonLabel,
  hint,
  error,
  accept = 'image/*',
  capture = 'environment',
  previewUrl,
  onFileSelect,
  onClear,
  className
}: FileUploadProps) {
  const { t } = useTranslation();
  const id = useId();

  return (
    <div className={cn('space-y-1.5', className)}>
      {label ? (
        <label htmlFor={id} className="block text-sm font-medium text-ink-900">
          {label}
        </label>
      ) : null}

      <div className="rounded border border-dashed border-ink-300 bg-sand-50 p-3 space-y-2">
        {previewUrl ? (
          <div className="flex items-center gap-3">
            <AuthImage
              src={previewUrl}
              alt={label ?? t('ui.uploadPhoto')}
              className="w-16 h-16 rounded object-cover border border-sand-200 shrink-0"
            />
            {onClear ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={onClear}
                leftIcon={<Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />}
              >
                {t('ui.removePhoto')}
              </Button>
            ) : null}
          </div>
        ) : (
          <label
            htmlFor={id}
            className="min-h-[44px] flex items-center justify-center gap-2 rounded border border-sand-200 bg-surface px-3 py-2 text-sm font-medium text-ink-900 hover:bg-sand-100 cursor-pointer transition-colors"
          >
            <Camera className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
            <span>{buttonLabel ?? t('ui.uploadPhoto')}</span>
          </label>
        )}

        <input
          id={id}
          type="file"
          accept={accept}
          capture={capture}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            onFileSelect(file);
          }}
        />

        <p className="text-xs text-ink-500">{hint ?? t('ui.uploadHint')}</p>
      </div>

      {error ? (
        <p role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
