import React, { useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  CloudSun,
  CreditCard,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ReceiptIndianRupee,
  Settings as SettingsIcon,
  Sprout,
  TrendingUp,
  User as UserIcon,
  Users,
  X
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { cn } from '../../lib/cn';
import { getVisibleNavItems, type NavIconKey } from '../../lib/nav';
import type { Capability } from '../../lib/permissions';
import { useSeasonFilter } from '../../lib/season';
import { useNotifications } from '../../api/notifications';
import { useAuthStore } from '../../stores/authStore';
import { NotificationsSheet } from '../domain/NotificationsSheet';
import { Avatar } from '../ui/Avatar';
import { IconButton } from '../ui/IconButton';
import { LanguageToggle } from '../ui/LanguageToggle';

export interface AppShellProps {
  children: React.ReactNode;
  onQuickAdd?: () => void;
  unreadNotifications?: number;
  previewCapabilities?: readonly Capability[];
}

const ICON_MAP: Record<NavIconKey, React.ReactNode> = {
  dashboard: <LayoutDashboard className="w-5 h-5 shrink-0" aria-hidden="true" />,
  cycles: <Sprout className="w-5 h-5 shrink-0" aria-hidden="true" />,
  plots: <MapPin className="w-5 h-5 shrink-0" aria-hidden="true" />,
  expenses: <ReceiptIndianRupee className="w-5 h-5 shrink-0" aria-hidden="true" />,
  attendance: <CalendarCheck className="w-5 h-5 shrink-0" aria-hidden="true" />,
  workers: <Users className="w-5 h-5 shrink-0" aria-hidden="true" />,
  payments: <CreditCard className="w-5 h-5 shrink-0" aria-hidden="true" />,
  market: <TrendingUp className="w-5 h-5 shrink-0" aria-hidden="true" />,
  weather: <CloudSun className="w-5 h-5 shrink-0" aria-hidden="true" />,
  ledger: <BookOpen className="w-5 h-5 shrink-0" aria-hidden="true" />,
  requests: <ClipboardCheck className="w-5 h-5 shrink-0" aria-hidden="true" />,
  profile: <UserIcon className="w-5 h-5 shrink-0" aria-hidden="true" />,
  settings: <SettingsIcon className="w-5 h-5 shrink-0" aria-hidden="true" />,
  reports: <FileBarChart2 className="w-5 h-5 shrink-0" aria-hidden="true" />
};

export function AppShell({
  children,
  onQuickAdd,
  unreadNotifications,
  previewCapabilities
}: AppShellProps) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const capabilities = useAuthStore((s) => s.capabilities);
  const pendingRequestsCount = useAuthStore((s) => s.pendingRequestsCount);
  const marketEnabled = useAuthStore((s) => s.marketEnabled);
  const logout = useAuthStore((s) => s.logout);

  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [collapsedTooltip, setCollapsedTooltip] = useState<{
    id: string;
    label: string;
    top: number;
    left: number;
  } | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { data: notifData } = useNotifications(Boolean(user && !previewCapabilities));
  const { season, setSeason, withSeason } = useSeasonFilter();

  useEffect(() => {
    setMobileNavOpen(false);
    setCollapsedTooltip(null);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!collapsed) {
      setCollapsedTooltip(null);
    }
  }, [collapsed]);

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

  const isPartnerRole = user?.role === 'partner' && !previewCapabilities;
  const activeCapabilities = capabilities.length > 0 ? capabilities : (previewCapabilities ?? []);
  const visibleItems = getVisibleNavItems(
    activeCapabilities,
    previewCapabilities ? undefined : user?.role,
    previewCapabilities ? true : marketEnabled
  );
  const mobileItems = visibleItems.filter((item) => item.mobilePrimary).slice(0, 5);
  const farmTitle = farm?.name ?? t('app.title');
  const brandTitle = isPartnerRole && user ? user.name : t('app.title');
  const brandSubtitle = isPartnerRole ? t('partnerApp.portalSubtitle') : farmTitle;
  const mobileHeaderTitle = isPartnerRole && user ? user.name : farmTitle;
  const badgeCount = unreadNotifications ?? notifData?.unread_count ?? 0;

  return (
    <div className="min-h-screen bg-sand-50 text-ink-900 flex flex-col lg:flex-row overflow-x-hidden">
      {/* Desktop Sidebar (>= 1024px) - never rendered in DOM below 1024px */}
      {isDesktop ? (
        <aside
          data-testid="desktop-sidebar"
          className={cn(
            'hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen shrink-0 border-r border-sand-200 bg-surface print:hidden',
            collapsed ? 'lg:w-16' : 'lg:w-[240px]'
          )}
        >
          {/* Logo row (64px tall, mark centred when collapsed, no toggle beside it) */}
          <div
            className={cn(
              'h-16 border-b border-sand-200 flex items-center shrink-0',
              collapsed ? 'justify-center px-2' : 'justify-start px-4'
            )}
          >
            {!collapsed ? (
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/brand/logo-mark.png"
                  alt={t('app.title')}
                  className="w-7 h-7 shrink-0 object-contain"
                />
                <div className="min-w-0">
                  <div className="text-base font-bold tracking-[-0.01em] text-brand-800 truncate">
                    {brandTitle}
                  </div>
                  <div className="text-caption text-ink-500 truncate">{brandSubtitle}</div>
                </div>
              </div>
            ) : (
              <img
                src="/brand/logo-mark.png"
                alt={t('app.title')}
                className="w-7 h-7 shrink-0 object-contain"
              />
            )}
          </div>

          {/* Dedicated 32px collapse toggle row with 8px gap below logo row */}
          <div className="mt-2 flex justify-center shrink-0">
            <button
              type="button"
              data-testid="sidebar-collapse-toggle"
              aria-label={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
              onClick={() => setCollapsed((prev) => !prev)}
              className="w-8 h-8 rounded-[10px] text-ink-600 hover:bg-sand-100 hover:text-ink-900 flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav
            className={cn(
              'mt-2 flex-1 flex flex-col gap-2 overflow-y-auto py-1',
              collapsed ? 'items-center px-3' : 'px-3'
            )}
            aria-label="Primary"
          >
            {visibleItems.map((item) => {
              const itemLabel = t(item.labelKey);
              const tipId = collapsed ? `sidebar-tip-${item.id}` : undefined;
              const isTipVisible = Boolean(collapsed && collapsedTooltip?.id === item.id);
              const showTooltip = (el: HTMLElement) => {
                if (!collapsed) return;
                const rect = el.getBoundingClientRect();
                const railRight = el.closest('aside')?.getBoundingClientRect().right ?? rect.right;
                setCollapsedTooltip({
                  id: item.id,
                  label: itemLabel,
                  top: rect.top + rect.height / 2,
                  left: railRight + 8
                });
              };
              const hideTooltip = () => {
                setCollapsedTooltip((prev) => (prev?.id === item.id ? null : prev));
              };

              return (
                <NavLink
                  key={item.id}
                  to={withSeason(item.to)}
                  end={item.to === '/' || item.to === '/partner'}
                  aria-label={collapsed ? itemLabel : undefined}
                  aria-describedby={isTipVisible ? tipId : undefined}
                  onMouseEnter={(e) => showTooltip(e.currentTarget)}
                  onMouseLeave={hideTooltip}
                  onFocus={(e) => showTooltip(e.currentTarget)}
                  onBlur={hideTooltip}
                  className={({ isActive }) =>
                    cn(
                      'relative rounded-[12px] flex items-center text-sm font-medium border transition-colors shrink-0',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                      collapsed
                        ? 'w-10 h-10 justify-center'
                        : 'h-10 min-h-[40px] px-2.5 gap-3 w-full',
                      isActive
                        ? 'bg-brand-50 text-brand-800 border-brand-100 font-semibold'
                        : 'text-ink-700 border-transparent hover:bg-sand-100 hover:text-ink-900'
                    )
                  }
                >
                  <span className="w-5 h-5 flex items-center justify-center shrink-0">
                    {ICON_MAP[item.icon]}
                  </span>
                  {!collapsed ? <span className="truncate flex-1">{itemLabel}</span> : null}
                  {!collapsed && item.showPendingBadge && pendingRequestsCount > 0 ? (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-chip bg-clay text-surface text-[11px] font-semibold flex items-center justify-center tabular-nums">
                      {pendingRequestsCount}
                    </span>
                  ) : null}
                  {collapsed && item.showPendingBadge && pendingRequestsCount > 0 ? (
                    <span
                      aria-hidden="true"
                      data-testid="sidebar-collapsed-pending-dot"
                      className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-clay ring-2 ring-surface"
                    />
                  ) : null}
                </NavLink>
              );
            })}
          </nav>

          {collapsed && collapsedTooltip ? (
            <div
              id={`sidebar-tip-${collapsedTooltip.id}`}
              role="tooltip"
              style={{ top: collapsedTooltip.top, left: collapsedTooltip.left }}
              className="fixed z-50 -translate-y-1/2 pointer-events-none rounded-[10px] bg-ink-900 text-surface px-2.5 py-1.5 text-xs font-semibold shadow-card whitespace-nowrap"
            >
              {collapsedTooltip.label}
            </div>
          ) : null}

          <div
            className={cn(
              'p-3 border-t border-sand-200 flex items-center gap-2 shrink-0',
              collapsed ? 'justify-center' : 'justify-between'
            )}
          >
            {user ? (
              <div className={cn('flex items-center gap-2 min-w-0', collapsed && 'justify-center')}>
                <Avatar name={user.name || user.phone} size="sm" />
                {!collapsed ? (
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink-900 truncate">{user.name}</div>
                    <div className="text-caption text-ink-500 capitalize truncate">{user.role}</div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {!collapsed && user ? (
              <IconButton
                aria-label={t('nav.logout')}
                variant="ghost"
                size="sm"
                onClick={() => void logout()}
                icon={<LogOut className="w-4 h-4 text-ink-500" aria-hidden="true" />}
              />
            ) : null}
          </div>
        </aside>
      ) : null}

      {/* Mobile Navigation Drawer (< 1024px) */}
      {!isDesktop && mobileNavOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('nav.openMenu')}
          className="lg:hidden fixed inset-0 z-50 flex bg-ink-900/50 print:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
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
                  <div className="text-base font-bold text-brand-800 truncate">{brandTitle}</div>
                  <div className="text-caption text-ink-500 truncate">{brandSubtitle}</div>
                </div>
              </div>
              <IconButton
                aria-label={t('ui.close')}
                variant="ghost"
                onClick={() => setMobileNavOpen(false)}
                icon={<X className="w-5 h-5 text-ink-700" aria-hidden="true" />}
              />
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Mobile Drawer Navigation">
              {visibleItems.map((item) => (
                <NavLink
                  key={item.id}
                  to={withSeason(item.to)}
                  end={item.to === '/' || item.to === '/partner'}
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
                  {ICON_MAP[item.icon]}
                  <span className="flex-1 break-words">{t(item.labelKey)}</span>
                  {item.showPendingBadge && pendingRequestsCount > 0 ? (
                    <span className="min-w-[20px] h-5 px-1.5 rounded-chip bg-clay text-surface text-[11px] font-semibold flex items-center justify-center tabular-nums">
                      {pendingRequestsCount}
                    </span>
                  ) : null}
                </NavLink>
              ))}
            </nav>

            {user ? (
              <div className="p-3 border-t border-sand-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar name={user.name || user.phone} size="sm" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-ink-900 truncate">{user.name}</div>
                    <div className="text-caption text-ink-500 capitalize truncate">{user.role}</div>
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

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (solid surface for smooth scrolling on budget phones) */}
        <header className="sticky top-0 z-20 h-16 border-b border-sand-200 bg-surface px-3 sm:px-4 md:px-6 flex items-center justify-between gap-1.5 sm:gap-2 print:hidden">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            {!isDesktop ? (
              <IconButton
                aria-label={t('nav.openMenu')}
                variant="ghost"
                className="lg:hidden shrink-0"
                onClick={() => setMobileNavOpen(true)}
                icon={<Menu className="w-5 h-5 text-ink-900" aria-hidden="true" />}
              />
            ) : null}
            <img
              src="/brand/logo-mark.png"
              alt={t('app.title')}
              className="w-6 h-6 shrink-0 object-contain lg:hidden"
            />
            <span className="hidden sm:inline font-bold text-brand-800 truncate lg:hidden">
              {mobileHeaderTitle}
            </span>
            {!isPartnerRole ? (
              <>
                <label htmlFor="season-select" className="sr-only">
                  {t('nav.seasonLabel')}
                </label>
                <select
                  id="season-select"
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  className="min-h-[44px] min-w-0 w-full max-w-[140px] sm:w-auto sm:max-w-[180px] md:max-w-none rounded-[12px] border border-sand-200 bg-sand-50 px-2 sm:px-2.5 text-xs sm:text-sm font-medium text-ink-900 focus:outline-none focus:ring-2 focus:ring-brand-600"
                >
                  <option value="all">{t('seasons.all')}</option>
                  <option value="kharif2026">{t('nav.seasons.kharif2026')}</option>
                  <option value="rabi2026">{t('nav.seasons.rabi2026')}</option>
                  <option value="annual">{t('nav.seasons.annual')}</option>
                </select>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle />
            <div className="relative">
              <IconButton
                aria-label={t('nav.notifications')}
                variant="ghost"
                onClick={() => setNotifOpen(true)}
                icon={<Bell className="w-5 h-5 text-ink-700" aria-hidden="true" />}
              />
              {badgeCount > 0 ? (
                <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-chip bg-red-600 text-surface text-[11px] font-semibold flex items-center justify-center tabular-nums pointer-events-none">
                  {badgeCount}
                </span>
              ) : null}
            </div>
            {user ? (
              <div className="hidden sm:block lg:hidden">
                <IconButton
                  aria-label={t('nav.logout')}
                  variant="ghost"
                  onClick={() => void logout()}
                  icon={<LogOut className="w-5 h-5 text-ink-700" aria-hidden="true" />}
                />
              </div>
            ) : null}
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 md:px-6 py-4 md:py-6 pb-24 lg:pb-8 space-y-6">
          {children}
        </main>
      </div>

      {/* Floating Primary Action Button (Mobile) */}
      {!isPartnerRole && onQuickAdd ? (
        <button
          type="button"
          onClick={onQuickAdd}
          aria-label={t('nav.quickAdd')}
          className="lg:hidden fixed right-4 bottom-20 z-30 w-13 h-13 min-w-[52px] min-h-[52px] rounded-chip bg-brand-700 hover:bg-brand-800 active:bg-brand-900 text-surface shadow-cta flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 print:hidden"
        >
          <Plus className="w-6 h-6" aria-hidden="true" />
        </button>
      ) : null}

      {/* Mobile Bottom Tab Bar (< 1024px, max 5 items) */}
      {mobileItems.length > 0 ? (
        <nav
          aria-label="Mobile Navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-20 border-t border-sand-200 bg-surface grid print:hidden"
          style={{ gridTemplateColumns: `repeat(${mobileItems.length}, minmax(0, 1fr))` }}
        >
          {mobileItems.map((item) => (
            <NavLink
              key={item.id}
              to={withSeason(item.to)}
              end={item.to === '/' || item.to === '/partner'}
              className={({ isActive }) =>
                cn(
                  'relative min-h-[60px] px-1 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                  isActive ? 'text-brand-800 font-semibold' : 'text-ink-500'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'px-3 py-1 rounded-chip transition-colors',
                      isActive ? 'bg-brand-50 text-brand-800' : 'text-ink-500'
                    )}
                  >
                    {ICON_MAP[item.icon]}
                  </span>
                  <span className="truncate max-w-full">{t(item.labelKey)}</span>
                  {item.showPendingBadge && pendingRequestsCount > 0 ? (
                    <span className="absolute top-1 right-2 min-w-[16px] h-4 px-1 rounded-chip bg-clay text-surface text-[10px] font-semibold flex items-center justify-center tabular-nums">
                      {pendingRequestsCount}
                    </span>
                  ) : null}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      ) : null}

      <NotificationsSheet open={notifOpen} onClose={() => setNotifOpen(false)} />
    </div>
  );
}
