import type { UserRole } from '../types/express.js';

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

export function getCapabilitiesForRole(role: UserRole): Capability[] {
  return [...(ROLE_PERMISSIONS[role] ?? [])];
}

export function hasCapability(role: UserRole, capability: Capability): boolean {
  return ROLE_PERMISSIONS[role]?.includes(capability) ?? false;
}
