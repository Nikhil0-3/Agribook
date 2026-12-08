import React from 'react';
import { CalendarDays, Home, IndianRupee } from 'lucide-react';
import { Link, NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { useAuthStore } from '../../stores/authStore';
import { Avatar } from '../ui/Avatar';
import { LanguageToggle } from '../ui/LanguageToggle';

export interface WorkerShellProps {
  children: React.ReactNode;
}

const WORKER_TABS = [
  { id: 'home', to: '/worker', labelKey: 'workerApp.nav.home', icon: Home, end: true },
  { id: 'days', to: '/worker/days', labelKey: 'workerApp.nav.days', icon: CalendarDays, end: false },
  { id: 'money', to: '/worker/money', labelKey: 'workerApp.nav.money', icon: IndianRupee, end: false }
] as const;

export function WorkerShell({ children }: WorkerShellProps) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);

  return (
    <div className="min-h-screen bg-sand-50 text-ink-900 text-[16px] leading-relaxed flex flex-col">
      {/* Single-column top bar (no sidebar) */}
      <header className="sticky top-0 z-20 h-16 border-b border-sand-200 bg-surface/95 backdrop-blur print:hidden">
        <div className="max-w-lg mx-auto h-full px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/brand/logo-mark.png"
              alt={t('app.title')}
              className="w-6 h-6 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <div className="text-lg font-bold text-brand-800 truncate">
                {user?.name ?? t('workerApp.title')}
              </div>
              {farm?.name ? (
                <div className="text-caption text-ink-500 truncate">{farm.name}</div>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            <Link
              to="/worker/profile"
              aria-label={t('workerApp.nav.profile')}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <Avatar name={user?.name || user?.phone || 'W'} size="sm" />
            </Link>
          </div>
        </div>
      </header>

      {/* Single-column body */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-5 pb-24 space-y-5 text-[16px]">
        {children}
      </main>

      {/* Bottom Bar with 3 items: Home, Days, Money */}
      <nav
        aria-label="Worker Navigation"
        className="fixed bottom-0 inset-x-0 z-20 border-t border-sand-200 bg-surface print:hidden"
      >
        <div className="max-w-lg mx-auto grid grid-cols-3">
          {WORKER_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.id}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) =>
                  cn(
                    'min-h-[58px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[13px] font-medium transition-colors',
                    isActive
                      ? 'text-brand-800 font-semibold bg-brand-50/70'
                      : 'text-ink-500 hover:text-ink-900'
                  )
                }
              >
                <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t(tab.labelKey)}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
