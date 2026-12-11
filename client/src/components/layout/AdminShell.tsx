import React, { useEffect, useRef, useState } from 'react';
import { BarChart3, Building2, Database, FileSearch, LogOut, Menu, X } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { cn } from '../../lib/cn';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { Avatar } from '../ui/Avatar';
import { ProfileMenuButton } from '../domain/ProfileMenuButton';
import { IconButton } from '../ui/IconButton';
import { LanguageToggle } from '../ui/LanguageToggle';
import { DesktopSidebar } from './DesktopSidebar';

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
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const location = useLocation();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleCollapsed = useUiStore((s) => s.toggleSidebarCollapsed);
  const expandSidebar = useUiStore((s) => s.expandSidebar);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);

  useFocusTrap({
    active: !isDesktop && mobileNavOpen,
    containerRef: mobileDrawerRef,
    onClose: () => setMobileNavOpen(false),
    lockScroll: true
  });

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (isDesktop) {
      setMobileNavOpen(false);
    }
  }, [isDesktop]);

  useEffect(() => {
    if (!mobileNavOpen || isDesktop) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileNavOpen, isDesktop]);

  const sidebarItems = ADMIN_NAV.map((item) => {
    const Icon = item.icon;
    return {
      id: item.id,
      to: item.to,
      label: t(item.labelKey),
      icon: <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />,
      end: item.end
    };
  });

  return (
    <div className="min-h-screen bg-sand-50 text-ink-900 flex flex-col lg:flex-row overflow-x-hidden text-sm">
      {isDesktop ? (
        <DesktopSidebar
          collapsed={collapsed}
          onToggleCollapse={toggleCollapsed}
          onExpand={expandSidebar}
          brandTitle={t('app.title')}
          brandSubtitle={t('adminApp.consoleLabel')}
          brandAlt={t('app.title')}
          navLabel="Super Admin"
          toggleExpandLabel={t('nav.expandSidebar')}
          toggleCollapseLabel={t('nav.collapseSidebar')}
          items={sidebarItems}
          user={
            user
              ? {
                  name: user.name || 'Admin',
                  phone: user.phone,
                  subtitle: user.phone
                }
              : null
          }
          logoutLabel={t('nav.logout')}
          onLogout={() => void logout()}
        />
      ) : null}

      {!isDesktop && mobileNavOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('nav.openMenu')}
          className="lg:hidden fixed inset-0 z-50 flex bg-ink-900/50 print:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            ref={mobileDrawerRef}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            className="w-72 max-w-[85vw] h-full bg-surface border-r border-sand-200 shadow-soft flex flex-col"
          >
            <div className="h-16 px-4 border-b border-sand-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/brand/logo-mark.png"
                  alt={t('app.title')}
                  className="w-6 h-6 shrink-0 object-contain"
                />
                <div className="min-w-0">
                  <div className="text-base font-bold text-brand-800 truncate">{t('app.title')}</div>
                  <div className="text-caption text-ink-500 truncate">{t('adminApp.consoleLabel')}</div>
                </div>
              </div>
              <IconButton
                aria-label={t('ui.close')}
                variant="ghost"
                onClick={() => setMobileNavOpen(false)}
                icon={<X className="w-5 h-5 text-ink-700" aria-hidden="true" />}
              />
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Super Admin Mobile Navigation">
              {sidebarItems.map((item) => (
                <NavLink
                  key={item.id}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileNavOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'min-h-[44px] px-3 rounded-[12px] flex items-center gap-3 text-sm font-medium border transition-colors',
                      isActive
                        ? 'bg-brand-50 text-brand-800 border-brand-100 font-semibold'
                        : 'text-ink-700 border-transparent hover:bg-sand-100 hover:text-ink-900'
                    )
                  }
                >
                  {item.icon}
                  <span className="flex-1 break-words">{item.label}</span>
                </NavLink>
              ))}
            </nav>

            {user ? (
              <div className="p-3 border-t border-sand-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar name={user.name || 'Admin'} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-ink-900 truncate">{user.name}</div>
                    <div className="text-[11px] text-ink-500 truncate">{user.phone}</div>
                  </div>
                </div>
                <IconButton
                  aria-label={t('nav.logout')}
                  variant="ghost"
                  onClick={() => {
                    setMobileNavOpen(false);
                    void logout();
                  }}
                  icon={<LogOut className="w-5 h-5 text-ink-700" aria-hidden="true" />}
                />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Main Dense Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 border-b border-sand-200 bg-surface px-4 lg:px-6 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            {!isDesktop ? (
              <IconButton
                aria-label={t('nav.openMenu')}
                variant="ghost"
                className="lg:hidden shrink-0"
                onClick={() => setMobileNavOpen(true)}
                icon={<Menu className="w-5 h-5 text-ink-900" aria-hidden="true" />}
              />
            ) : null}
            <div className="text-sm font-semibold text-ink-700 truncate">
              {t('adminApp.consoleTitle')}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            <ProfileMenuButton />
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 lg:px-6 py-5 space-y-5">
          {children}
        </main>
      </div>
    </div>
  );
}
