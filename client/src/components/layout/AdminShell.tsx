import React from 'react';
import { BarChart3, Building2, Database, FileSearch, LogOut } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { useAuthStore } from '../../stores/authStore';
import { Avatar } from '../ui/Avatar';
import { IconButton } from '../ui/IconButton';
import { LanguageToggle } from '../ui/LanguageToggle';

export interface AdminShellProps {
  children: React.ReactNode;
}

const ADMIN_NAV = [
  { id: 'farms', to: '/admin', labelKey: 'adminApp.nav.farms', icon: Building2, end: true },
  { id: 'masters', to: '/admin/masters', labelKey: 'adminApp.nav.masters', icon: Database, end: false },
  { id: 'audit', to: '/admin/audit', labelKey: 'adminApp.nav.audit', icon: FileSearch, end: false },
  { id: 'stats', to: '/admin/stats', labelKey: 'adminApp.nav.stats', icon: BarChart3, end: false }
] as const;

export function AdminShell({ children }: AdminShellProps) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  return (
    <div className="min-h-screen bg-sand-50 text-ink-900 flex text-sm">
      {/* Dense Desktop-First Left Rail (no bottom bar) */}
      <aside className="w-56 shrink-0 border-r border-sand-200 bg-surface flex flex-col sticky top-0 h-screen print:hidden">
        <div className="h-14 px-4 border-b border-sand-200 flex items-center gap-2.5">
          <img
            src="/brand/logo-mark.png"
            alt={t('app.title')}
            className="w-6 h-6 shrink-0 object-contain"
          />
          <div className="min-w-0">
            <div className="font-bold tracking-[-0.01em] text-brand-800 truncate">
              {t('app.title')}
            </div>
            <div className="text-[11px] text-ink-500 truncate">{t('adminApp.consoleLabel')}</div>
          </div>
        </div>

        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto" aria-label="Super Admin">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.id}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'min-h-[42px] px-3 rounded-[12px] border flex items-center gap-2.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-brand-50 text-brand-800 border-brand-100 font-semibold'
                      : 'text-ink-700 border-transparent hover:bg-sand-100 hover:text-ink-900'
                  )
                }
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t(item.labelKey)}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-sand-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Avatar name={user?.name || 'Admin'} size="sm" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-ink-900 truncate">{user?.name}</div>
              <div className="text-[11px] text-ink-500 truncate">{user?.phone}</div>
            </div>
          </div>
          <IconButton
            aria-label={t('nav.logout')}
            variant="ghost"
            size="sm"
            onClick={() => void logout()}
            icon={<LogOut className="w-4 h-4 text-ink-500" aria-hidden="true" />}
          />
        </div>
      </aside>

      {/* Main Dense Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 border-b border-sand-200 bg-surface px-6 flex items-center justify-between gap-3 print:hidden">
          <div className="text-sm font-semibold text-ink-700">{t('adminApp.consoleTitle')}</div>
          <LanguageToggle />
        </header>

        <main className="flex-1 w-full max-w-[1400px] mx-auto px-6 py-5 space-y-5">
          {children}
        </main>
      </div>
    </div>
  );
}
