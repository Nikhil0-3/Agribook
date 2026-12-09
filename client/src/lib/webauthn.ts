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
import type { SessionPayload } from '../stores/authStore';

const BIOMETRIC_DEVICE_KEY = 'agribook_biometric_device';

export interface StoredBiometricDevice {
  credentialId: string;
  userId: string;
  phone: string;
  userName: string;
  registeredAt: string;
}

const webAuthnHttp = axios.create({
  baseURL: '/api/v1',
  headers: { 'Content-Type': 'application/json' }
});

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

export function getStoredBiometricDevice(): StoredBiometricDevice | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(BIOMETRIC_DEVICE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredBiometricDevice>;
    if (!parsed.credentialId || !parsed.userId) return null;
    return {
      credentialId: parsed.credentialId,
      userId: parsed.userId,
      phone: parsed.phone ?? '',
      userName: parsed.userName ?? '',
      registeredAt: parsed.registeredAt ?? ''
    };
  } catch {
    return null;
  }
}

export function saveStoredBiometricDevice(device: StoredBiometricDevice): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(BIOMETRIC_DEVICE_KEY, JSON.stringify(device));
}

export function clearStoredBiometricDevice(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(BIOMETRIC_DEVICE_KEY);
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

export async function registerBiometricCredential(params: {
  accessToken: string;
  userId: string;
  phone: string;
  userName: string;
}): Promise<StoredBiometricDevice> {
  const optRes = await webAuthnHttp.post<{ data: PublicKeyCredentialCreationOptionsJSON }>(
    '/auth/webauthn/register/options',
    {},
    { headers: { Authorization: `Bearer ${params.accessToken}` } }
  );

  const registrationResponse = await startRegistration({
    optionsJSON: optRes.data.data
  });

  await webAuthnHttp.post(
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
    registeredAt: new Date().toISOString()
  };
  saveStoredBiometricDevice(record);
  return record;
}

export async function unlockWithBiometricCredential(params: {
  refreshToken: string;
  credentialId?: string;
}): Promise<SessionPayload> {
  const optRes = await webAuthnHttp.post<{ data: PublicKeyCredentialRequestOptionsJSON }>(
    '/auth/webauthn/login/options',
    {
      refresh_token: params.refreshToken,
      ...(params.credentialId ? { credential_id: params.credentialId } : {})
    }
  );

  const assertionResponse = await startAuthentication({
    optionsJSON: optRes.data.data
  });

  const verifyRes = await webAuthnHttp.post<{ data: SessionPayload }>(
    '/auth/webauthn/login/verify',
    {
      refresh_token: params.refreshToken,
      response: assertionResponse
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

export async function forgetCurrentBiometricDevice(accessToken: string): Promise<void> {
  const localDevice = getStoredBiometricDevice();
  let removedRemote = false;

  if (localDevice?.credentialId) {
    try {
      await webAuthnHttp.delete(
        `/auth/webauthn/credentials/${encodeURIComponent(localDevice.credentialId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      removedRemote = true;
    } catch {
      // Fallback: if local credentialId isn't matched remotely, query active credentials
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

  clearStoredBiometricDevice();
}
