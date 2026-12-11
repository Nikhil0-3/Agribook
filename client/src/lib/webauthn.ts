import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration
} from '@simplewebauthn/browser';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';
import axios from 'axios';
import { getDateLocale } from './format';
import type { SessionPayload } from '../stores/authStore';
import { attachRequestTracker } from '../stores/networkStatusStore';

const BIOMETRIC_DEVICES_KEY = 'agribook_biometric_devices';
const LEGACY_BIOMETRIC_DEVICE_KEY = 'agribook_biometric_device';
const BIOMETRIC_DONT_ASK_KEY = 'agribook_biometric_dont_ask';
const AUTH_REQUEST_TIMEOUT_MS = 90_000;

export interface StoredBiometricDevice {
  credentialId: string;
  userId: string;
  phone: string;
  userName: string;
  registeredAt: string;
  staySignedIn?: boolean;
}

const PREFETCH_TTL_MS = 4 * 60 * 1000;
let prefetchedOptionsCache: {
  credentialId: string;
  options: PublicKeyCredentialRequestOptionsJSON;
  fetchedAt: number;
} | null = null;
let inFlightPrefetch: {
  credentialId: string;
  promise: Promise<PublicKeyCredentialRequestOptionsJSON | null>;
} | null = null;

const webAuthnHttp = axios.create({
  baseURL: '/api/v1',
  timeout: AUTH_REQUEST_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' }
});

attachRequestTracker(webAuthnHttp);

export function isBiometricPromptSuppressed(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(BIOMETRIC_DONT_ASK_KEY) === 'true';
}

export function suppressBiometricPrompt(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(BIOMETRIC_DONT_ASK_KEY, 'true');
}

export function clearBiometricPromptSuppression(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(BIOMETRIC_DONT_ASK_KEY);
}

export async function isBiometricUnlockSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || !browserSupportsWebAuthn()) {
    return false;
  }
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

export function isBasicWebAuthnSupported(): boolean {
  return typeof window !== 'undefined' && browserSupportsWebAuthn();
}

export function decodeJwtUserId(token?: string | null): string | null {
  if (!token || typeof window === 'undefined') return null;
  const parts = token.split('.');
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const parsed = JSON.parse(window.atob(padded)) as { id?: unknown };
    return typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : null;
  } catch {
    return null;
  }
}

function readDevicesMap(): Record<string, StoredBiometricDevice> {
  if (typeof window === 'undefined') return {};
  const map: Record<string, StoredBiometricDevice> = {};

  const rawMap = window.localStorage.getItem(BIOMETRIC_DEVICES_KEY);
  if (rawMap) {
    try {
      const parsed = JSON.parse(rawMap) as Record<string, Partial<StoredBiometricDevice>>;
      for (const [uid, entry] of Object.entries(parsed ?? {})) {
        if (entry && entry.credentialId && entry.userId) {
          map[uid] = {
            credentialId: entry.credentialId,
            userId: entry.userId,
            phone: entry.phone ?? '',
            userName: entry.userName ?? '',
            registeredAt: entry.registeredAt ?? '',
            staySignedIn: entry.staySignedIn !== false
          };
        }
      }
    } catch {
      // Ignore corrupt map
    }
  }

  // Migrate legacy single-device key cleanly if present
  const rawLegacy = window.localStorage.getItem(LEGACY_BIOMETRIC_DEVICE_KEY);
  if (rawLegacy) {
    try {
      const legacy = JSON.parse(rawLegacy) as Partial<StoredBiometricDevice>;
      if (legacy.credentialId && legacy.userId && !map[legacy.userId]) {
        map[legacy.userId] = {
          credentialId: legacy.credentialId,
          userId: legacy.userId,
          phone: legacy.phone ?? '',
          userName: legacy.userName ?? '',
          registeredAt: legacy.registeredAt ?? '',
          staySignedIn: legacy.staySignedIn !== false
        };
        window.localStorage.setItem(BIOMETRIC_DEVICES_KEY, JSON.stringify(map));
      }
    } catch {
      // Ignore corrupt legacy entry
    }
    window.localStorage.removeItem(LEGACY_BIOMETRIC_DEVICE_KEY);
  }

  return map;
}

export function getStoredBiometricDevice(userId?: string | null): StoredBiometricDevice | null {
  const map = readDevicesMap();
  if (userId) {
    return map[userId] ?? null;
  }
  const entries = Object.values(map);
  return entries.length > 0 ? (entries[entries.length - 1] ?? null) : null;
}

export function getStoredBiometricDeviceForRefreshToken(
  refreshToken?: string | null
): StoredBiometricDevice | null {
  if (!refreshToken) return null;
  const userId = decodeJwtUserId(refreshToken);
  if (!userId) return null;
  return getStoredBiometricDevice(userId);
}

export function saveStoredBiometricDevice(device: StoredBiometricDevice): void {
  if (typeof window === 'undefined') return;
  const map = readDevicesMap();
  delete map[device.userId];
  map[device.userId] = {
    ...device,
    staySignedIn: device.staySignedIn !== false
  };
  window.localStorage.setItem(BIOMETRIC_DEVICES_KEY, JSON.stringify(map));
}

export function formatBiometricShortDate(isoDate?: string, language = 'en'): string {
  if (!isoDate) return '';
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return '';
  const locale = language === 'mr' ? getDateLocale('mr') : 'en-US';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(dt);
}

export function isCredentialNotFoundOrRevokedError(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return false;
  const status = err.response?.status;
  const code = (err.response?.data as { error?: { code?: string } } | undefined)?.error?.code;
  return (
    status === 404 ||
    code === 'WEBAUTHN_CREDENTIAL_NOT_FOUND' ||
    code === 'NOT_FOUND' ||
    (status === 401 && code === 'UNAUTHENTICATED')
  );
}

export function clearPrefetchedBiometricLoginOptions(): void {
  prefetchedOptionsCache = null;
  inFlightPrefetch = null;
}

export function prefetchBiometricLoginOptions(
  credentialId?: string | null
): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  const id = credentialId?.trim();
  if (!id || typeof window === 'undefined') return Promise.resolve(null);
  if (
    prefetchedOptionsCache &&
    prefetchedOptionsCache.credentialId === id &&
    Date.now() - prefetchedOptionsCache.fetchedAt < PREFETCH_TTL_MS
  ) {
    return Promise.resolve(prefetchedOptionsCache.options);
  }
  if (inFlightPrefetch && inFlightPrefetch.credentialId === id) {
    return inFlightPrefetch.promise;
  }

  const promise = webAuthnHttp
    .post<{ data: PublicKeyCredentialRequestOptionsJSON }>('/auth/webauthn/login/options', {
      credential_id: id,
      allowCredentials: [{ id, type: 'public-key' }]
    })
    .then((res) => {
      prefetchedOptionsCache = {
        credentialId: id,
        options: res.data.data,
        fetchedAt: Date.now()
      };
      return res.data.data;
    })
    .catch(() => null)
    .finally(() => {
      if (inFlightPrefetch?.credentialId === id) {
        inFlightPrefetch = null;
      }
    });

  inFlightPrefetch = { credentialId: id, promise };
  return promise;
}

export function clearStoredBiometricDevice(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  if (!userId) {
    window.localStorage.removeItem(BIOMETRIC_DEVICES_KEY);
    window.localStorage.removeItem(LEGACY_BIOMETRIC_DEVICE_KEY);
    return;
  }
  const map = readDevicesMap();
  delete map[userId];
  if (Object.keys(map).length === 0) {
    window.localStorage.removeItem(BIOMETRIC_DEVICES_KEY);
  } else {
    window.localStorage.setItem(BIOMETRIC_DEVICES_KEY, JSON.stringify(map));
  }
  window.localStorage.removeItem(LEGACY_BIOMETRIC_DEVICE_KEY);
}

function getDefaultDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'This device';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android device';
  if (/iPhone|iPad/i.test(ua)) return 'iOS device';
  if (/Windows/i.test(ua)) return 'Windows device';
  if (/Mac OS X/i.test(ua)) return 'Mac device';
  return 'This device';
}

export async function reportWebAuthnFailure(params: {
  credentialId?: string | null;
  errorName?: string;
  reason: string;
  stage?: 'registration' | 'authentication';
}): Promise<void> {
  await webAuthnHttp
    .post('/auth/webauthn/failure-log', {
      ...(params.credentialId ? { credential_id: params.credentialId } : {}),
      ...(params.errorName ? { error_name: params.errorName } : {}),
      reason: params.reason.slice(0, 500),
      stage: params.stage ?? 'authentication'
    })
    .catch(() => undefined);
}

export async function registerBiometricCredential(params: {
  accessToken: string;
  userId: string;
  phone: string;
  userName: string;
  staySignedIn?: boolean;
}): Promise<StoredBiometricDevice> {
  const optRes = await webAuthnHttp.post<{ data: PublicKeyCredentialCreationOptionsJSON }>(
    '/auth/webauthn/register/options',
    {},
    { headers: { Authorization: `Bearer ${params.accessToken}` } }
  );

  const registrationResponse = await startRegistration({
    optionsJSON: optRes.data.data
  });

  const verifyRes = await webAuthnHttp.post<{
    data: { id: string; credential_id: string; device_label: string; created_at: string };
  }>(
    '/auth/webauthn/register/verify',
    {
      response: registrationResponse,
      device_label: getDefaultDeviceLabel()
    },
    { headers: { Authorization: `Bearer ${params.accessToken}` } }
  );

  const record: StoredBiometricDevice = {
    credentialId: registrationResponse.id,
    userId: params.userId,
    phone: params.phone,
    userName: params.userName,
    registeredAt: verifyRes.data.data?.created_at || new Date().toISOString(),
    staySignedIn: params.staySignedIn !== false
  };
  saveStoredBiometricDevice(record);
  clearBiometricPromptSuppression();
  return record;
}

export async function unlockWithBiometricCredential(params: {
  credentialId: string;
  staySignedIn?: boolean;
}): Promise<SessionPayload> {
  const id = params.credentialId.trim();
  let optionsJSON: PublicKeyCredentialRequestOptionsJSON | null = null;

  if (
    prefetchedOptionsCache &&
    prefetchedOptionsCache.credentialId === id &&
    Date.now() - prefetchedOptionsCache.fetchedAt < PREFETCH_TTL_MS
  ) {
    optionsJSON = prefetchedOptionsCache.options;
  } else if (inFlightPrefetch && inFlightPrefetch.credentialId === id) {
    optionsJSON = await inFlightPrefetch.promise;
  }

  clearPrefetchedBiometricLoginOptions();

  if (!optionsJSON) {
    const optRes = await webAuthnHttp.post<{ data: PublicKeyCredentialRequestOptionsJSON }>(
      '/auth/webauthn/login/options',
      {
        credential_id: id,
        allowCredentials: [{ id, type: 'public-key' }]
      }
    );
    optionsJSON = optRes.data.data;
  }

  const assertionResponse = await startAuthentication({
    optionsJSON
  });

  const verifyRes = await webAuthnHttp.post<{ data: SessionPayload }>(
    '/auth/webauthn/login/verify',
    {
      response: assertionResponse,
      remember_me: params.staySignedIn !== false
    }
  );

  return verifyRes.data.data;
}

export async function listServerWebAuthnCredentials(accessToken: string) {
  const res = await webAuthnHttp.get<{
    data: Array<{
      id: string;
      credential_id: string;
      device_label: string;
      last_used_at: string | null;
      created_at: string;
    }>;
  }>('/auth/webauthn/credentials', {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  return res.data.data;
}

export async function forgetCurrentBiometricDevice(
  accessToken: string,
  userId?: string | null
): Promise<void> {
  const localDevice = getStoredBiometricDevice(userId);
  let removedRemote = false;

  if (localDevice?.credentialId) {
    try {
      await webAuthnHttp.delete(
        `/auth/webauthn/credentials/${encodeURIComponent(localDevice.credentialId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      removedRemote = true;
    } catch {
      // Fallback: remove any remote credential if local credentialId did not match
    }
  }

  if (!removedRemote) {
    const creds = await listServerWebAuthnCredentials(accessToken).catch(() => []);
    for (const cred of creds) {
      await webAuthnHttp
        .delete(`/auth/webauthn/credentials/${encodeURIComponent(cred.id)}`, {
          headers: { Authorization: `Bearer ${accessToken}` }
        })
        .catch(() => undefined);
    }
  }

  clearStoredBiometricDevice(userId);
}

export async function confirmSettlementWithBiometrics(
  accessToken: string,
  partnershipId: string
) {
  const optRes = await webAuthnHttp.post<{ data: PublicKeyCredentialRequestOptionsJSON }>(
    `/partnerships/${partnershipId}/settlement/confirm/options`,
    {},
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  const assertionResponse = await startAuthentication({
    optionsJSON: optRes.data.data
  });
  return assertionResponse;
}
