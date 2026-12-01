export type UserRole = 'superadmin' | 'owner' | 'partner' | 'worker' | 'manager';

export const ALL_CAPABILITIES = [
  'cycle.read',
  'cycle.write',
  'cycle.close',
  'expense.read',
  'expense.write',
  'expense.void',
  'attendance.read',
  'attendance.write',
  'attendance.approve',
  'worker.read',
  'worker.write',
  'payment.write',
  'sale.read',
  'sale.write',
  'partnership.read',
  'partnership.write',
  'partnership.settle',
  'report.read',
  'user.manage',
  'farm.manage',
  'settings.manage',
  'audit.read'
] as const;

export type Capability = (typeof ALL_CAPABILITIES)[number];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Capability[]> = {
  superadmin: [...ALL_CAPABILITIES],
  owner: [...ALL_CAPABILITIES],
  manager: [
    'cycle.read',
    'cycle.write',
    'expense.read',
    'expense.write',
    'attendance.read',
    'attendance.write',
    'attendance.approve',
    'worker.read',
    'worker.write',
    'payment.write',
    'sale.read',
    'sale.write',
    'report.read'
  ],
  partner: [
    'cycle.read',
    'expense.read',
    'attendance.read',
    'worker.read',
    'sale.read',
    'partnership.read'
  ],
  worker: ['attendance.read']
};

export interface AppRouteConfig {
  path: string;
  capability: Capability;
}

export const ROUTE_CAPABILITY_ORDER: readonly AppRouteConfig[] = [
  { path: '/', capability: 'report.read' },
  { path: '/crops', capability: 'cycle.read' },
  { path: '/attendance', capability: 'attendance.read' },
  { path: '/expenses', capability: 'expense.read' },
  { path: '/plots', capability: 'cycle.read' },
  { path: '/workers', capability: 'worker.read' },
  { path: '/payments', capability: 'worker.read' },
  { path: '/market', capability: 'sale.read' },
  { path: '/weather', capability: 'cycle.read' }
];

export function hasCapability(
  capabilities: readonly Capability[],
  required: Capability
): boolean {
  return capabilities.includes(required);
}

export function getFirstAccessibleRoute(
  capabilities: readonly Capability[],
  role?: UserRole | null
): string {
  if (role === 'superadmin') {
    return '/admin';
  }
  if (role === 'partner') {
    return '/partner';
  }
  if (role === 'worker') {
    return '/worker';
  }
  const match = ROUTE_CAPABILITY_ORDER.find((route) => capabilities.includes(route.capability));
  return match ? match.path : '/unauthorized';
}
