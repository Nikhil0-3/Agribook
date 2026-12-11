import React, { useEffect, useState } from 'react';
import { LogOut, Menu } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { cn } from '../../lib/cn';
import { Avatar } from '../ui/Avatar';
import { IconButton } from '../ui/IconButton';

export interface DesktopSidebarItem {
  id: string;
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
  badgeCount?: number;
}

export interface DesktopSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onExpand: () => void;
  brandTitle: string;
  brandSubtitle: string;
  brandAlt: string;
  navLabel: string;
  toggleExpandLabel: string;
  toggleCollapseLabel: string;
  items: DesktopSidebarItem[];
  user?: {
    name?: string | null;
    phone?: string | null;
    subtitle?: string | null;
  } | null;
  logoutLabel: string;
  onLogout: () => void;
  onPrefetchItem?: (to: string) => void;
  testId?: string;
}

export function DesktopSidebar({
  collapsed,
  onToggleCollapse,
  onExpand,
  brandTitle,
  brandSubtitle,
  brandAlt,
  navLabel,
  toggleExpandLabel,
  toggleCollapseLabel,
  items,
  user,
  logoutLabel,
  onLogout,
  onPrefetchItem,
  testId = 'desktop-sidebar'
}: DesktopSidebarProps) {
  const [tooltip, setTooltip] = useState<{
    id: string;
    label: string;
    top: number;
    left: number;
  } | null>(null);

  useEffect(() => {
    if (!collapsed) {
      setTooltip(null);
    }
  }, [collapsed]);

  const showTooltip = (id: string, label: string, el: HTMLElement) => {
    if (!collapsed) return;
    const rect = el.getBoundingClientRect();
    const railRight = el.closest('aside')?.getBoundingClientRect().right ?? rect.right;
    setTooltip({
      id,
      label,
      top: rect.top + rect.height / 2,
      left: railRight + 8
    });
  };

  const hideTooltip = (id: string) => {
    setTooltip((prev) => (prev?.id === id ? null : prev));
  };

  const toggleButton = (
    <button
      type="button"
      data-testid="sidebar-collapse-toggle"
      aria-label={collapsed ? toggleExpandLabel : toggleCollapseLabel}
      aria-expanded={!collapsed}
      aria-describedby={collapsed && tooltip?.id === '__toggle__' ? 'sidebar-tip-__toggle__' : undefined}
      onClick={onToggleCollapse}
      onMouseEnter={(e) => showTooltip('__toggle__', toggleExpandLabel, e.currentTarget)}
      onMouseLeave={() => hideTooltip('__toggle__')}
      onFocus={(e) => showTooltip('__toggle__', toggleExpandLabel, e.currentTarget)}
      onBlur={() => hideTooltip('__toggle__')}
      className={cn(
        'rounded-[12px] text-ink-700 hover:bg-sand-100 hover:text-ink-900 flex items-center justify-center shrink-0 transition-colors cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
        collapsed ? 'w-10 h-10' : 'w-9 h-9'
      )}
    >
      <Menu className="w-5 h-5" aria-hidden="true" />
    </button>
  );

  return (
    <aside
      data-testid={testId}
      className={cn(
        'hidden lg:flex lg:flex-col lg:sticky lg:top-0 lg:h-screen shrink-0 border-r border-sand-200 bg-surface print:hidden',
        collapsed ? 'lg:w-16' : 'lg:w-[240px]'
      )}
    >
      {/* Top 64px header row: mark + title + hamburger inline when expanded; mark centered when collapsed */}
      <div
        className={cn(
          'h-16 border-b border-sand-200 flex items-center shrink-0',
          collapsed ? 'justify-center px-2' : 'justify-between px-3 gap-2'
        )}
      >
        {!collapsed ? (
          <>
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <img
                src="/brand/logo-mark.png"
                alt={brandAlt}
                className="w-7 h-7 shrink-0 object-contain"
              />
              <div className="min-w-0">
                <div className="text-base font-bold tracking-[-0.01em] text-brand-800 truncate">
                  {brandTitle}
                </div>
                <div className="text-caption text-ink-500 truncate">{brandSubtitle}</div>
              </div>
            </div>
            {toggleButton}
          </>
        ) : (
          <img
            src="/brand/logo-mark.png"
            alt={brandAlt}
            className="w-7 h-7 shrink-0 object-contain"
          />
        )}
      </div>

      {/* When collapsed, show the three-line hamburger button cleanly at the top of the rail column */}
      {collapsed ? (
        <div className="mt-2 flex justify-center px-3 shrink-0">{toggleButton}</div>
      ) : null}

      <nav
        className={cn(
          'mt-2 flex-1 flex flex-col gap-2 overflow-y-auto py-1',
          collapsed ? 'items-center px-3' : 'px-3'
        )}
        aria-label={navLabel}
      >
        {items.map((item) => {
          const tipId = collapsed ? `sidebar-tip-${item.id}` : undefined;
          const isTipVisible = Boolean(collapsed && tooltip?.id === item.id);
          const badgeCount = item.badgeCount ?? 0;

          return (
            <NavLink
              key={item.id}
              to={item.to}
              end={item.end}
              aria-label={collapsed ? item.label : undefined}
              aria-describedby={isTipVisible ? tipId : undefined}
              onClick={() => {
                if (collapsed) {
                  onExpand();
                }
              }}
              onMouseEnter={(e) => {
                showTooltip(item.id, item.label, e.currentTarget);
                onPrefetchItem?.(item.to);
              }}
              onMouseLeave={() => hideTooltip(item.id)}
              onFocus={(e) => {
                showTooltip(item.id, item.label, e.currentTarget);
                onPrefetchItem?.(item.to);
              }}
              onBlur={() => hideTooltip(item.id)}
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
                {item.icon}
              </span>
              {!collapsed ? <span className="truncate flex-1">{item.label}</span> : null}
              {!collapsed && badgeCount > 0 ? (
                <span className="min-w-[20px] h-5 px-1.5 rounded-chip bg-clay text-surface text-[11px] font-semibold flex items-center justify-center tabular-nums">
                  {badgeCount}
                </span>
              ) : null}
              {collapsed && badgeCount > 0 ? (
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

      {collapsed && tooltip ? (
        <div
          id={`sidebar-tip-${tooltip.id}`}
          role="tooltip"
          style={{ top: tooltip.top, left: tooltip.left }}
          className="fixed z-50 -translate-y-1/2 pointer-events-none rounded-[10px] bg-ink-900 text-surface px-2.5 py-1.5 text-xs font-semibold shadow-card whitespace-nowrap"
        >
          {tooltip.label}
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
            <Avatar name={user.name || user.phone || 'U'} size="sm" />
            {!collapsed ? (
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink-900 truncate">{user.name}</div>
                {user.subtitle ? (
                  <div className="text-caption text-ink-500 capitalize truncate">
                    {user.subtitle}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {!collapsed && user ? (
          <IconButton
            aria-label={logoutLabel}
            variant="ghost"
            size="sm"
            onClick={onLogout}
            icon={<LogOut className="w-4 h-4 text-ink-500" aria-hidden="true" />}
          />
        ) : null}
      </div>
    </aside>
  );
}
