import type { DbExecutor } from '../db/executor.js';
import { DomainError } from '../errors.js';
import { getAccountPlan } from '../services/account-defaults.js';

export interface PlanLimits {
  readonly maxProjects: number | null;
  readonly customStatuses: boolean;
  readonly maxWebhooks: number;
  readonly maxApiKeys: number;
  readonly apiRatePerMinute: number;
}

export const PLANS = {
  free: {
    maxProjects: 3,
    customStatuses: false,
    maxWebhooks: 0,
    maxApiKeys: 1,
    apiRatePerMinute: 60,
  },
  pro: {
    maxProjects: null,
    customStatuses: true,
    maxWebhooks: 20,
    maxApiKeys: 10,
    apiRatePerMinute: 600,
  },
} as const satisfies Record<'free' | 'pro', PlanLimits>;

export type PlanName = keyof typeof PLANS;

export interface Entitlements {
  readonly plan: PlanName;
  readonly limits: PlanLimits;
}

export type CapabilityKey = {
  [K in keyof PlanLimits]: PlanLimits[K] extends boolean ? K : never;
}[keyof PlanLimits];

export type LimitKey = {
  [K in keyof PlanLimits]: PlanLimits[K] extends number | null ? K : never;
}[keyof PlanLimits];

export const getEntitlements = async (db: DbExecutor, userId: string): Promise<Entitlements> => {
  const plan = await getAccountPlan(db, userId);
  return {
    plan,
    limits: PLANS[plan],
  };
};

export const assertCapability = (ent: Entitlements, capability: CapabilityKey): void => {
  if (!ent.limits[capability]) {
    throw new DomainError('plan_required', `Upgrade to Pro to use ${capability}.`, 403, {
      entitlement: capability,
    });
  }
};

export const assertWithinLimit = (
  ent: Entitlements,
  limitKey: LimitKey,
  currentCount: number,
): void => {
  const limit = ent.limits[limitKey];
  if (limit !== null && currentCount >= limit) {
    throw new DomainError('plan_required', `Plan limit reached for ${limitKey}.`, 403, {
      entitlement: limitKey,
    });
  }
};
