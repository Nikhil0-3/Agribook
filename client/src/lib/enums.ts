import type { TFunction } from 'i18next';

export type EnumGroup =
  | 'role'
  | 'cycleStatus'
  | 'cycleMode'
  | 'partnershipStatus'
  | 'settlementStatus'
  | 'requestStatus'
  | 'paymentStatus'
  | 'paymentMode'
  | 'paymentType'
  | 'advanceKind'
  | 'jobStatus'
  | 'scopeType'
  | 'wageType'
  | 'saleUnit'
  | 'grade'
  | 'requestEntity'
  | 'requestAction'
  | 'areaUnit'
  | 'loginMethod'
  | 'errorSource'
  | 'verifyStatus'
  | 'accountState';

export function enumLabel(
  t: TFunction,
  group: EnumGroup,
  value: string | null | undefined,
  fallback = '—'
): string {
  const clean = (value ?? '').trim();
  if (!clean) return fallback;
  const key = `enums.${group}.${clean}`;
  return t(key, { defaultValue: clean });
}
