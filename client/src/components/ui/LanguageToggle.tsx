import React from 'react';
import { Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { normalizeAppLanguage, setAppLanguage, type AppLanguage } from '../../lib/i18n';
import { cn } from '../../lib/cn';

export interface LanguageToggleProps {
  className?: string;
}

const LANGUAGE_OPTIONS: Array<{ value: AppLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'mr', label: 'मराठी' },
  { value: 'hi', label: 'हिंदी' }
];

export function LanguageToggle({ className }: LanguageToggleProps) {
  const { t, i18n } = useTranslation();
  const current = normalizeAppLanguage(i18n.language);

  return (
    <label
      className={cn(
        'inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 rounded-chip border border-sand-200 bg-sand-100 text-xs sm:text-sm font-medium text-ink-900 hover:bg-sand-200/70 transition-colors cursor-pointer shrink-0',
        'focus-within:outline-none focus-within:ring-2 focus-within:ring-brand-600 focus-within:ring-offset-2 focus-within:ring-offset-sand-50',
        className
      )}
    >
      <Globe className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
      <select
        aria-label={t('ui.toggleLanguageLabel')}
        value={current}
        onChange={(e) => void setAppLanguage(e.target.value as AppLanguage)}
        className="bg-transparent text-xs sm:text-sm font-medium text-ink-900 focus:outline-none cursor-pointer pr-1 min-h-[40px]"
      >
        {LANGUAGE_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}
