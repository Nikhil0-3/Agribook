import { z } from 'zod';

export const PLAN_ORDER = ['free', 'starter', 'pro', 'enterprise'] as const;
export type PlanId = (typeof PLAN_ORDER)[number];
export const planIdSchema = z.enum(PLAN_ORDER);

export type PlanLimitKey =
  | 'farms'
  | 'users'
  | 'plots'
  | 'active_cycles'
  | 'photos'
  | 'exports'
  | 'push';

export interface PlanLimits {
  farms: number | null;
  users: number | null;
  plots: number | null;
  active_cycles: number | null;
  photos: number | null;
  exports: boolean;
  push: boolean;
}

export interface PlanDefinition {
  id: PlanId;
  name: string;
  next_plan: PlanId | null;
  limits: PlanLimits;
  unlocks: readonly string[];
}

export const PLANS: Readonly<Record<PlanId, PlanDefinition>> = {
  free: {
    id: 'free',
    name: 'Free',
    next_plan: 'starter',
    limits: {
      farms: 1,
      users: 2,
      plots: 2,
      active_cycles: 2,
      photos: 50,
      exports: false,
      push: false
    },
    unlocks: [
      'Up to 5 team users and 5 plots',
      'Up to 5 active crop cycles',
      'Up to 500 uploaded bill & crop photos',
      'ZIP, CSV & Excel data exports',
      'Daily evening Web Push reminders'
    ]
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    next_plan: 'pro',
    limits: {
      farms: 1,
      users: 5,
      plots: 5,
      active_cycles: 5,
      photos: 500,
      exports: true,
      push: true
    },
    unlocks: [
      'Up to 3 farms under one owner',
      'Up to 20 team users and 20 plots',
      'Up to 20 active crop cycles',
      'Up to 5,000 uploaded bill & crop photos'
    ]
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    next_plan: 'enterprise',
    limits: {
      farms: 3,
      users: 20,
      plots: 20,
      active_cycles: 20,
      photos: 5000,
      exports: true,
      push: true
    },
    unlocks: [
      'Unlimited farms',
      'Unlimited team users, plots & active cycles',
      'Unlimited photo storage',
      'Dedicated onboarding & priority support'
    ]
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    next_plan: null,
    limits: {
      farms: null,
      users: null,
      plots: null,
      active_cycles: null,
      photos: null,
      exports: true,
      push: true
    },
    unlocks: []
  }
} as const;

export function normalizePlanId(plan?: string | null): PlanId {
  const clean = (plan ?? '').trim().toLowerCase();
  if (clean === 'starter' || clean === 'pro' || clean === 'enterprise') {
    return clean;
  }
  return 'free';
}

export function getPlanDefinition(plan?: string | null): PlanDefinition {
  return PLANS[normalizePlanId(plan)];
}

export function isPaidPlan(plan?: string | null): boolean {
  return normalizePlanId(plan) !== 'free';
}
