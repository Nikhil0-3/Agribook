import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LogOut, Pin, PinOff } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { cn } from '../../lib/cn';
import { Avatar } from '../ui/Avatar';
import { IconButton } from '../ui/IconButton';

export const SIDEBAR_HOVER_OPEN_DELAY_MS = 150;
export const SIDEBAR_HOVER_CLOSE_DELAY_MS = 250;

export interface DesktopSidebarItem {
  id: string;
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
  badgeCount?: number;
}

export interface DesktopSidebarProps {
  pinned: boolean;
  onTogglePin: () => void;
  brandTitle: string;
  brandSubtitle: string;
  brandAlt: string;
  navLabel: string;
  pinLabel: string;
  unpinLabel: string;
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
  pinned,
  onTogglePin,
  brandTitle,
  brandSubtitle,
  brandAlt,
  navLabel,
  pinLabel,
  unpinLabel,
  items,
  user,
  logoutLabel,
  onLogout,
  onPrefetchItem,
  testId = 'desktop-sidebar'
}: DesktopSidebarProps) {
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [focusExpanded, setFocusExpanded] = useState(false);

  const asideRef = useRef<HTMLElement>(null);
  const expandTimerRef = useRef<number | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const isPointerInsideRef = useRef(false);
  const lastTouchAtRef = useRef(0);
  const lastPointerDownAtRef = useRef(0);

  const clearExpandTimer = useCallback(() => {
    if (expandTimerRef.current !== null) {
      window.clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
  }, []);

  const clearCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearExpandTimer();
      clearCollapseTimer();
    };
  }, [clearExpandTimer, clearCollapseTimer]);

  const isExpanded = pinned || hoverExpanded || focusExpanded;
  const collapsed = !isExpanded;

  const isTouchEnvironment = (pointerType?: string): boolean => {
    if (pointerType === 'touch') return true;
    if (Date.now() - lastTouchAtRef.current < 1000) return true;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(hover: none)').matches) return true;
    }
    return false;
  };

  const handleMouseEnter = (e: React.PointerEvent<HTMLElement>) => {
    if (isTouchEnvironment(e.pointerType)) return;
    isPointerInsideRef.current = true;
    clearCollapseTimer();
    if (pinned || hoverExpanded) return;
    clearExpandTimer();
    expandTimerRef.current = window.setTimeout(() => {
      expandTimerRef.current = null;
      setHoverExpanded(true);
    }, SIDEBAR_HOVER_OPEN_DELAY_MS);
  };

  const handleMouseLeave = (e: React.PointerEvent<HTMLElement>) => {
    if (isTouchEnvironment(e.pointerType)) return;
    isPointerInsideRef.current = false;
    clearExpandTimer();
    if (pinned || !hoverExpanded) return;
    clearCollapseTimer();
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null;
      setHoverExpanded(false);
    }, SIDEBAR_HOVER_CLOSE_DELAY_MS);
  };

  const handleFocusCapture = (e: React.FocusEvent<HTMLElement>) => {
    if (pinned) return;
    const recentPointerDown = Date.now() - lastPointerDownAtRef.current < 400;
    const isFocusVisible =
      e.target instanceof HTMLElement && e.target.matches(':focus-visible');
    if (isFocusVisible || !recentPointerDown) {
      clearCollapseTimer();
      setFocusExpanded(true);
    }
  };

  const handleBlurCapture = (e: React.FocusEvent<HTMLElement>) => {
    const nextFocused = e.relatedTarget as Node | null;
    if (!nextFocused || !asideRef.current?.contains(nextFocused)) {
      setFocusExpanded(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && !pinned) {
      clearExpandTimer();
      clearCollapseTimer();
      setHoverExpanded(false);
      setFocusExpanded(false);
    }
  };

  const handlePinClick = () => {
    clearExpandTimer();
    clearCollapseTimer();
    if (pinned) {
      // When unpinning while pointer is still inside, remain smoothly open until mouseleave
      setHoverExpanded(isPointerInsideRef.current);
      setFocusExpanded(false);
    }
    onTogglePin();
  };

  return (
    <div
      data-testid={`${testId}-spacer`}
      className={cn(
        'hidden lg:block lg:sticky lg:top-0 lg:h-screen shrink-0 relative z-30 print:hidden',
        pinned ? 'lg:w-[240px]' : 'lg:w-16'
      )}
    >
      <aside
        ref={asideRef}
        data-testid={testId}
        data-expanded={isExpanded ? 'true' : 'false'}
        data-pinned={pinned ? 'true' : 'false'}
        onTouchStart={() => {
          lastTouchAtRef.current = Date.now();
        }}
        onPointerDownCapture={() => {
          lastPointerDownAtRef.current = Date.now();
        }}
        onPointerEnter={handleMouseEnter}
        onPointerLeave={handleMouseLeave}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
        onKeyDown={handleKeyDown}
        className={cn(
          'absolute inset-y-0 left-0 h-full border-r border-sand-200 bg-surface flex flex-col transition-[width,box-shadow] duration-150 ease-out overflow-hidden',
          isExpanded ? 'w-[240px]' : 'w-16',
          !pinned && isExpanded ? 'shadow-soft' : ''
        )}
      >
        {/* Top 64px header row */}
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
              <button
                type="button"
                data-testid="sidebar-pin-toggle"
                aria-label={pinned ? unpinLabel : pinLabel}
                aria-pressed={pinned}
                onClick={handlePinClick}
                className={cn(
                  'w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1',
                  pinned
                    ? 'bg-brand-50 text-brand-800 border border-brand-200 hover:bg-brand-100'
                    : 'text-ink-500 hover:bg-sand-100 hover:text-ink-900'
                )}
              >
                {pinned ? (
                  <PinOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Pin className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </>
          ) : (
            <img
              src="/brand/logo-mark.png"
              alt={brandAlt}
              className="w-7 h-7 shrink-0 object-contain"
            />
          )}
        </div>

        <nav
          className={cn(
            'mt-2 flex-1 flex flex-col gap-2 overflow-y-auto py-1',
            collapsed ? 'items-center px-3' : 'px-3'
          )}
          aria-label={navLabel}
        >
          {items.map((item) => {
            const badgeCount = item.badgeCount ?? 0;
            const accessibleLabel =
              badgeCount > 0 ? `${item.label} (${badgeCount})` : item.label;

            return (
              <NavLink
                key={item.id}
                to={item.to}
                end={item.end}
                aria-label={accessibleLabel}
                onMouseEnter={() => {
                  onPrefetchItem?.(item.to);
                }}
                onFocus={() => {
                  onPrefetchItem?.(item.to);
                }}
                className={({ isActive }) =>
                  cn(
                    'relative rounded-[12px] flex items-center text-sm font-medium border transition-colors shrink-0',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1',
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
                {!collapsed ? (
                  <span className="truncate flex-1">{item.label}</span>
                ) : (
                  <span className="sr-only">{item.label}</span>
                )}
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
    </div>
  );
}
