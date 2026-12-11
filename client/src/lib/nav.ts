import type { Capability, UserRole } from './permissions';

export type NavIconKey =
  | 'dashboard'
  | 'cycles'
  | 'plots'
  | 'expenses'
  | 'attendance'
  | 'workers'
  | 'partners'
  | 'payments'
  | 'market'
  | 'weather'
  | 'ledger'
  | 'requests'
  | 'profile'
  | 'settings'
  | 'audit'
  | 'reports';

export interface NavItemConfig {
  id: string;
  to: string;
  labelKey: string;
  icon: NavIconKey;
  capability: Capability;
  mobilePrimary?: boolean;
  showPendingBadge?: boolean;
}

export const NAV_CONFIG: readonly NavItemConfig[] = [
  {
    id: 'dashboard',
    to: '/',
    labelKey: 'nav.dashboard',
    icon: 'dashboard',
    capability: 'report.read',
    mobilePrimary: true
  },
  {
    id: 'crops',
    to: '/crops',
    labelKey: 'nav.crops',
    icon: 'cycles',
    capability: 'cycle.read',
    mobilePrimary: true
  },
  {
    id: 'expenses',
    to: '/expenses',
    labelKey: 'nav.expenses',
    icon: 'expenses',
    capability: 'expense.read',
    mobilePrimary: true
  },
  {
    id: 'plots',
    to: '/plots',
    labelKey: 'nav.plots',
    icon: 'plots',
    capability: 'cycle.read',
    mobilePrimary: false
  },
  {
    id: 'workers',
    to: '/workers',
    labelKey: 'nav.workers',
    icon: 'workers',
    capability: 'worker.read',
    mobilePrimary: true
  },
  {
    id: 'partners',
    to: '/partners',
    labelKey: 'nav.partners',
    icon: 'partners',
    capability: 'partnership.write',
    mobilePrimary: false
  },
  {
    id: 'attendance',
    to: '/attendance',
    labelKey: 'nav.attendance',
    icon: 'attendance',
    capability: 'attendance.read',
    mobilePrimary: true
  },
  {
    id: 'payments',
    to: '/payments',
    labelKey: 'nav.payments',
    icon: 'payments',
    capability: 'worker.read',
    mobilePrimary: false
  },
  {
    id: 'market',
    to: '/market',
    labelKey: 'nav.market',
    icon: 'market',
    capability: 'sale.read',
    mobilePrimary: false
  },
  {
    id: 'weather',
    to: '/weather',
    labelKey: 'nav.weather',
    icon: 'weather',
    capability: 'cycle.read',
    mobilePrimary: false
  },
  {
    id: 'reports',
    to: '/reports',
    labelKey: 'nav.reports',
    icon: 'reports',
    capability: 'report.read',
    mobilePrimary: false
  },
  {
    id: 'requests',
    to: '/requests',
    labelKey: 'nav.requests',
    icon: 'requests',
    capability: 'partnership.write',
    mobilePrimary: false,
    showPendingBadge: true
  },
  {
    id: 'settings',
    to: '/settings',
    labelKey: 'nav.settings',
    icon: 'settings',
    capability: 'settings.manage',
    mobilePrimary: false
  },
  {
    id: 'audit',
    to: '/audit',
    labelKey: 'nav.audit',
    icon: 'audit',
    capability: 'audit.read',
    mobilePrimary: false
  }
];

export const PARTNER_NAV_CONFIG: readonly NavItemConfig[] = [
  {
    id: 'my-cycles',
    to: '/partner',
    labelKey: 'partnerApp.nav.myCycles',
    icon: 'cycles',
    capability: 'cycle.read',
    mobilePrimary: true
  },
  {
    id: 'statement',
    to: '/partner/statement',
    labelKey: 'partnerApp.nav.statement',
    icon: 'ledger',
    capability: 'partnership.read',
    mobilePrimary: true
  },
  {
    id: 'partner-reports',
    to: '/reports',
    labelKey: 'nav.reports',
    icon: 'reports',
    capability: 'partnership.read',
    mobilePrimary: false
  },
  {
    id: 'requests',
    to: '/requests',
    labelKey: 'partnerApp.nav.requests',
    icon: 'requests',
    capability: 'cycle.read',
    mobilePrimary: true,
    showPendingBadge: true
  },
  {
    id: 'profile',
    to: '/partner/profile',
    labelKey: 'partnerApp.nav.profile',
    icon: 'profile',
    capability: 'cycle.read',
    mobilePrimary: true
  }
];

export function getVisibleNavItems(
  capabilities: readonly Capability[],
  role?: UserRole | null,
  marketEnabled = true
): NavItemConfig[] {
  if (role === 'partner') {
    return PARTNER_NAV_CONFIG.filter((item) => capabilities.includes(item.capability));
  }
  return NAV_CONFIG.filter((item) => {
    if (item.id === 'market' && !marketEnabled) return false;
    return capabilities.includes(item.capability);
  });
}
