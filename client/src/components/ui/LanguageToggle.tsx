import React from 'react';
import { Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { setAppLanguage } from '../../lib/i18n';
import { cn } from '../../lib/cn';

export interface LanguageToggleProps {
  className?: string;
}

export function LanguageToggle({ className }: LanguageToggleProps) {
  const { t, i18n } = useTranslation();
  const current = i18n.language === 'mr' ? 'mr' : 'en';
  const nextLang = current === 'en' ? 'mr' : 'en';

  return (
    <button
      type="button"
      aria-label={t('ui.toggleLanguageLabel')}
      onClick={() => void setAppLanguage(nextLang)}
      className={cn(
        'inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3.5 rounded-chip border border-sand-200 bg-sand-100 text-xs sm:text-sm font-medium text-ink-900 hover:bg-sand-200/70 transition-colors cursor-pointer shrink-0',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-sand-50',
        className
      )}
    >
      <Globe className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
      <span>{current === 'en' ? t('ui.switchToMarathi') : t('ui.switchToEnglish')}</span>
    </button>
  );
}
