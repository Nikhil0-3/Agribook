import axios from 'axios';
import i18n from 'i18next';
import { create } from 'zustand';
import { ROLE_PERMISSIONS, type Capability, type UserRole } from '../lib/permissions';
import { getStoredBiometricDevice } from '../lib/webauthn';
import { attachRequestTracker } from './networkStatusStore';

const REFRESH_STORAGE_KEY = 'krishios_refresh_token';
const LANG_STORAGE_KEY = 'krishios_lang';
const NUMERALS_STORAGE_KEY = 'agribook_use_english_numerals';
const IMPERSONATION_STORAGE_KEY = 'krishios_impersonation';
const STAY_SIGNED_IN_KEY = 'agribook_stay_signed_in';

export interface ImpersonationSessionInfo {
  superadminToken: string;
  superadminRefreshToken: string | null;
  superadminUser: AuthUser;
  superadminCapabilities: Capability[];
  farmName: string;
  targetUserName: string;
  expiresAt?: string;
  reason?: string;
}

export interface LastResetSummary {
  action: 'RESET_PIN' | 'RESET_PASSWORD';
  actor_id: string | null;
  actor_name: string | null;
  actor_role: string;
  at: string;
}

export interface AuthUser {
  id: string;
  phone: string;
  role: UserRole;
  name: string;
  language: string;
  use_english_numerals?: boolean;
  farm_id: string | null;
  must_change_pin?: boolean;
  last_reset?: LastResetSummary | null;
  village?: string;
  wage_type?: 'daily' | 'hourly' | 'piece';
  daily_rate_paise?: number;
  hourly_rate_paise?: number;
  piece_rate_paise?: number;
}

export interface AuthFarm {
  id: string;
  name: string;
  slug?: string;
  language?: string;
  area_unit?: string;
  [key: string]: unknown;
}

export interface SessionPayload {
  token: string;
  refresh_token: string;
  needs_pin: boolean;
  user: AuthUser;
  farm: AuthFarm | null;
  capabilities: Capability[];
  pending_requests_count?: number;
  market_enabled?: boolean;
  assistant_enabled?: boolean;
  assistant_llm_enabled?: boolean;
}

export interface ApiErrorShape {
  code: string;
  message: string;
  fields: Record<string, string>;
}

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly fields: Record<string, string>;
  public readonly status?: number;

  constructor(
    code: string,
    message: string,
    fields: Record<string, string> = {},
    status?: number
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.fields = fields;
    this.status = status;
  }
}

export function extractNormalizedError(error: unknown): ApiClientError {
  if (error instanceof ApiClientError) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const data = error.response?.data as
      | { error?: { code?: string; message?: string; fields?: Record<string, string> } }
      | undefined;
    if (data?.error) {
      return new ApiClientError(
        data.error.code ?? 'REQUEST_FAILED',
        data.error.message ?? error.message,
        data.error.fields ?? {},
        status
      );
    }
    return new ApiClientError(
      'NETWORK_ERROR',
      error.message || 'Network request failed',
      {},
      status
    );
  }
  if (error instanceof Error) {
    return new ApiClientError('UNKNOWN_ERROR', error.message, {});
  }
  return new ApiClientError('UNKNOWN_ERROR', 'Unexpected error occurred', {});
}

let sessionResetHandler: (() => void) | null = null;

export function registerSessionResetHandler(handler: () => void): void {
  sessionResetHandler = handler;
}

const AUTH_REQUEST_TIMEOUT_MS = 90_000;
const REFRESH_RETRY_BACKOFF_MS = [2000, 5000, 10000] as const;

const rawAuthHttp = axios.create({
  baseURL: '/api/v1',
  timeout: AUTH_REQUEST_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' }
});

attachRequestTracker(rawAuthHttp);

let sessionEpoch = 0;

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isDefinitive401(error: unknown): boolean {
  if (axios.isAxiosError(error)) {
    return error.response?.status === 401;
  }
  if (error instanceof ApiClientError) {
    return error.status === 401;
  }
  return false;
}

export function warmupServerHealth(): void {
  if (typeof window === 'undefined') return;
  void rawAuthHttp.get('/health', { timeout: AUTH_REQUEST_TIMEOUT_MS }).catch(() => undefined);
}

function readStaySignedInPreference(): boolean {
  if (typeof window === 'undefined') return true;
  return window.localStorage.getItem(STAY_SIGNED_IN_KEY) !== 'false';
}

function readStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.localStorage.getItem(REFRESH_STORAGE_KEY) ??
    window.sessionStorage.getItem(REFRESH_STORAGE_KEY)
  );
}

function writeStoredRefreshToken(token: string | null, staySignedIn = readStaySignedInPreference()): void {
  if (typeof window === 'undefined') return;
  if (!token) {
    window.localStorage.removeItem(REFRESH_STORAGE_KEY);
    window.sessionStorage.removeItem(REFRESH_STORAGE_KEY);
    return;
  }
  window.localStorage.setItem(STAY_SIGNED_IN_KEY, staySignedIn ? 'true' : 'false');
  if (staySignedIn) {
    window.localStorage.setItem(REFRESH_STORAGE_KEY, token);
    window.sessionStorage.removeItem(REFRESH_STORAGE_KEY);
  } else {
    window.sessionStorage.setItem(REFRESH_STORAGE_KEY, token);
    window.localStorage.removeItem(REFRESH_STORAGE_KEY);
  }
}

let inFlightRefresh: Promise<string | null> | null = null;

export interface AuthState {
  user: AuthUser | null;
  farm: AuthFarm | null;
  capabilities: Capability[];
  accessToken: string | null;
  refreshToken: string | null;
  needsPin: boolean;
  pendingRequestsCount: number;
  marketEnabled: boolean;
  assistantEnabled: boolean;
  assistantLlmEnabled: boolean;
  impersonation: ImpersonationSessionInfo | null;
  farmSuspendedMessage: string | null;
  loading: boolean;
  reconnecting: boolean;
  isAdmin: boolean;
  isPartner: boolean;
  isWorker: boolean;
  isSuperAdmin: boolean;
  login: (phone: string, pin: string, farmSlug?: string, staySignedIn?: boolean) => Promise<SessionPayload>;
  loginWithPassword: (phone: string, password: string, staySignedIn?: boolean) => Promise<SessionPayload>;
  acceptPartnerInvite: (payload: {
    phone: string;
    inviteCode: string;
    pin: string;
    farmSlug?: string;
    staySignedIn?: boolean;
  }) => Promise<SessionPayload>;
  applyBiometricSession: (session: SessionPayload, staySignedIn?: boolean) => void;
  clearBiometricLockToken: () => void;
  requestOtp: (
    phone: string,
    farmSlug?: string
  ) => Promise<{ sent: boolean; expires_in_seconds: number; code?: string }>;
  loginWithOtp: (phone: string, code: string, farmSlug?: string) => Promise<SessionPayload>;
  setInitialPin: (pin: string) => Promise<void>;
  startImpersonation: (payload: {
    token: string;
    expires_at?: string;
    reason?: string;
    user: AuthUser;
    farm: AuthFarm | null;
    capabilities: Capability[];
  }) => void;
  exitImpersonation: () => void;
  forceClearLocalSession: () => void;
  setFarmSuspendedMessage: (msg: string | null) => void;
  refreshAuthContext: () => Promise<void>;
  refreshSession: () => Promise<string | null>;
  logout: () => Promise<void>;
  hydrate: () => Promise<void>;
}

function syncUserLanguage(user: AuthUser): void {
  const preferred =
    user.language === 'mr' || user.language === 'hi' || user.language === 'en'
      ? user.language
      : 'en';
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LANG_STORAGE_KEY, preferred);
    window.localStorage.setItem(
      NUMERALS_STORAGE_KEY,
      user.use_english_numerals ? 'true' : 'false'
    );
  }
  if (i18n.language !== preferred) {
    void i18n.changeLanguage(preferred);
  }
}

function applySession(
  set: (partial: Partial<AuthState>) => void,
  session: SessionPayload,
  staySignedIn = readStaySignedInPreference()
): void {
  writeStoredRefreshToken(session.refresh_token, staySignedIn);
  syncUserLanguage(session.user);
  const capabilities =
    session.capabilities?.length > 0
      ? session.capabilities
      : [...(ROLE_PERMISSIONS[session.user.role] ?? [])];

  set({
    user: session.user,
    farm: session.farm ?? null,
    capabilities,
    accessToken: session.token,
    refreshToken: session.refresh_token,
    needsPin: session.needs_pin,
    pendingRequestsCount: session.pending_requests_count ?? 0,
    marketEnabled: session.market_enabled ?? false,
    assistantEnabled:
      session.assistant_enabled ??
      (session.user.role === 'owner' || session.user.role === 'partner'),
    assistantLlmEnabled: session.assistant_llm_enabled ?? false,
    farmSuspendedMessage: null,
    loading: false,
    reconnecting: false,
    isAdmin: session.user.role === 'owner' || session.user.role === 'superadmin',
    isPartner: session.user.role === 'partner',
    isWorker: session.user.role === 'worker',
    isSuperAdmin: session.user.role === 'superadmin'
  });
}

function clearSession(set: (partial: Partial<AuthState>) => void): void {
  sessionEpoch += 1;
  writeStoredRefreshToken(null);
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
    try {
      window.localStorage.removeItem('agribook_assistant_cache_v1');
    } catch {
      // Ignore storage quota errors
    }
  }
  sessionResetHandler?.();
  set({
    user: null,
    farm: null,
    capabilities: [],
    accessToken: null,
    refreshToken: null,
    needsPin: false,
    pendingRequestsCount: 0,
    marketEnabled: false,
    assistantEnabled: false,
    assistantLlmEnabled: false,
    impersonation: null,
    farmSuspendedMessage: null,
    loading: false,
    reconnecting: false,
    isAdmin: false,
    isPartner: false,
    isWorker: false,
    isSuperAdmin: false
  });
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  farm: null,
  capabilities: [],
  accessToken: null,
  refreshToken: readStoredRefreshToken(),
  needsPin: false,
  pendingRequestsCount: 0,
  marketEnabled: false,
  assistantEnabled: false,
  assistantLlmEnabled: false,
  impersonation: null,
  farmSuspendedMessage: null,
  loading: Boolean(readStoredRefreshToken()),
  reconnecting: false,
  isAdmin: false,
  isPartner: false,
  isWorker: false,
  isSuperAdmin: false,

  login: async (phone: string, pin: string, farmSlug?: string, staySignedIn = true) => {
    try {
      const res = await rawAuthHttp.post<{ data: SessionPayload }>('/auth/login', {
        phone: phone.trim(),
        pin: pin.trim(),
        remember_me: staySignedIn,
        ...(farmSlug ? { farmSlug: farmSlug.trim() } : {})
      });
      applySession(set, res.data.data, staySignedIn);
      return res.data.data;
    } catch (err) {
      throw extractNormalizedError(err);
    }
  },

  loginWithPassword: async (phone: string, password: string, staySignedIn = true) => {
    try {
      const res = await rawAuthHttp.post<{ data: SessionPayload }>('/auth/login', {
        phone: phone.trim(),
        password,
        remember_me: staySignedIn
      });
      applySession(set, res.data.data, staySignedIn);
      return res.data.data;
    } catch (err) {
      throw extractNormalizedError(err);
    }
  },

  acceptPartnerInvite: async ({ phone, inviteCode, pin, farmSlug, staySignedIn = true }) => {
    try {
      const res = await rawAuthHttp.post<{ data: SessionPayload }>('/auth/accept-invite', {
        phone: phone.trim(),
        invite_code: inviteCode.trim(),
        pin: pin.trim(),
        remember_me: staySignedIn,
        ...(farmSlug ? { farmSlug: farmSlug.trim() } : {})
      });
      applySession(set, res.data.data, staySignedIn);
      return res.data.data;
    } catch (err) {
      throw extractNormalizedError(err);
    }
  },

  applyBiometricSession: (session: SessionPayload, staySignedIn?: boolean) => {
    const storedDevice = getStoredBiometricDevice(session.user.id);
    const effectiveStaySignedIn =
      staySignedIn ?? storedDevice?.staySignedIn ?? readStaySignedInPreference();
    applySession(set, session, effectiveStaySignedIn);
  },

  clearBiometricLockToken: () => {
    writeStoredRefreshToken(null);
    set({ refreshToken: null });
  },

  requestOtp: async (phone: string, farmSlug?: string) => {
    try {
      const res = await rawAuthHttp.post<{
        data: { sent: boolean; expires_in_seconds: number; code?: string };
      }>('/auth/otp/request', {
        phone: phone.trim(),
        ...(farmSlug ? { farmSlug: farmSlug.trim() } : {})
      });
      return res.data.data;
    } catch (err) {
      throw extractNormalizedError(err);
    }
  },

  loginWithOtp: async (phone: string, code: string, farmSlug?: string) => {
    try {
      const res = await rawAuthHttp.post<{ data: SessionPayload }>('/auth/otp/verify', {
        phone: phone.trim(),
        code: code.trim(),
        ...(farmSlug ? { farmSlug: farmSlug.trim() } : {})
      });
      applySession(set, res.data.data);
      return res.data.data;
    } catch (err) {
      throw extractNormalizedError(err);
    }
  },

  setInitialPin: async (pin: string) => {
    const token = get().accessToken;
    if (!token) {
      throw new ApiClientError('UNAUTHENTICATED', 'Authentication required');
    }
    try {
      await rawAuthHttp.post(
        '/auth/set-pin',
        { pin: pin.trim() },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const currentUser = get().user;
      set({
        needsPin: false,
        ...(currentUser ? { user: { ...currentUser, must_change_pin: false } } : {})
      });
    } catch (err) {
      throw extractNormalizedError(err);
    }
  },

  setFarmSuspendedMessage: (msg: string | null) => {
    set({ farmSuspendedMessage: msg });
  },

  startImpersonation: (payload) => {
    const state = get();
    if (!state.accessToken || !state.user) return;
    const saved: ImpersonationSessionInfo = state.impersonation ?? {
      superadminToken: state.accessToken,
      superadminRefreshToken: state.refreshToken,
      superadminUser: state.user,
      superadminCapabilities: state.capabilities,
      farmName: payload.farm?.name ?? payload.user.name,
      targetUserName: payload.user.name
    };
    const nextInfo: ImpersonationSessionInfo = {
      ...saved,
      farmName: payload.farm?.name ?? payload.user.name,
      targetUserName: payload.user.name,
      expiresAt: payload.expires_at ?? saved.expiresAt,
      reason: payload.reason ?? saved.reason
    };
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(IMPERSONATION_STORAGE_KEY, JSON.stringify(nextInfo));
    }
    const caps =
      payload.capabilities?.length > 0
        ? payload.capabilities
        : [...(ROLE_PERMISSIONS[payload.user.role] ?? [])];
    set({
      impersonation: nextInfo,
      user: payload.user,
      farm: payload.farm ?? null,
      capabilities: caps,
      accessToken: payload.token,
      needsPin: false,
      farmSuspendedMessage: null,
      isAdmin: payload.user.role === 'owner' || payload.user.role === 'superadmin',
      isPartner: payload.user.role === 'partner',
      isWorker: payload.user.role === 'worker',
      isSuperAdmin: false
    });
  },

  exitImpersonation: () => {
    const imp = get().impersonation;
    if (!imp) return;
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
    }
    sessionResetHandler?.();
    set({
      impersonation: null,
      user: imp.superadminUser,
      farm: null,
      capabilities: imp.superadminCapabilities,
      accessToken: imp.superadminToken,
      refreshToken: imp.superadminRefreshToken,
      farmSuspendedMessage: null,
      isAdmin: true,
      isPartner: false,
      isWorker: false,
      isSuperAdmin: true
    });
  },

  forceClearLocalSession: () => {
    clearSession(set);
  },

  refreshAuthContext: async () => {
    const token = get().accessToken;
    if (!token) return;
    try {
      const res = await rawAuthHttp.get<{
        data: {
          user: AuthUser;
          farm: AuthFarm | null;
          capabilities: Capability[];
          pending_requests_count?: number;
          market_enabled?: boolean;
          assistant_enabled?: boolean;
          assistant_llm_enabled?: boolean;
        };
      }>('/auth/me', { headers: { Authorization: `Bearer ${token}` } });
      syncUserLanguage(res.data.data.user);
      set({
        user: res.data.data.user,
        farm: res.data.data.farm ?? null,
        capabilities: res.data.data.capabilities,
        pendingRequestsCount: res.data.data.pending_requests_count ?? 0,
        marketEnabled: res.data.data.market_enabled ?? false,
        assistantEnabled:
          res.data.data.assistant_enabled ??
          (res.data.data.user.role === 'owner' || res.data.data.user.role === 'partner'),
        assistantLlmEnabled: res.data.data.assistant_llm_enabled ?? false
      });
    } catch {
      // Ignore background refresh errors
    }
  },

  refreshSession: async () => {
    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    const currentRefresh = get().refreshToken ?? readStoredRefreshToken();
    if (!currentRefresh) {
      clearSession(set);
      return null;
    }

    const activeEpoch = sessionEpoch;

    inFlightRefresh = (async () => {
      const attemptRefreshOnce = async () => {
        const tokenToUse = get().refreshToken ?? readStoredRefreshToken();
        if (!tokenToUse || activeEpoch !== sessionEpoch) {
          return null;
        }
        const res = await rawAuthHttp.post<{ data: SessionPayload }>(
          '/auth/refresh',
          { refresh_token: tokenToUse },
          { timeout: AUTH_REQUEST_TIMEOUT_MS }
        );
        if (activeEpoch !== sessionEpoch) {
          return null;
        }
        applySession(set, res.data.data);
        return res.data.data.token;
      };

      try {
        return await attemptRefreshOnce();
      } catch (firstErr) {
        if (isDefinitive401(firstErr)) {
          clearSession(set);
          return null;
        }

        // Network error, timeout, or 5xx must not clear the session; retry with backoff
        set({ reconnecting: true, loading: false });

        for (let i = 0; i < REFRESH_RETRY_BACKOFF_MS.length; i++) {
          await sleepMs(REFRESH_RETRY_BACKOFF_MS[i]!);
          if (activeEpoch !== sessionEpoch || !(get().refreshToken ?? readStoredRefreshToken())) {
            return null;
          }
          try {
            return await attemptRefreshOnce();
          } catch (retryErr) {
            if (isDefinitive401(retryErr)) {
              clearSession(set);
              return null;
            }
          }
        }

        // Preserve refresh token and stay in Reconnecting state so the user is not logged out
        set({ reconnecting: true, loading: false });
        return null;
      } finally {
        inFlightRefresh = null;
      }
    })();

    return inFlightRefresh;
  },

  logout: async () => {
    const token = get().accessToken;
    clearSession(set);
    if (token) {
      await rawAuthHttp
        .post('/auth/logout', {}, { headers: { Authorization: `Bearer ${token}` } })
        .catch(() => undefined);
    }
  },

  hydrate: async () => {
    const stored = readStoredRefreshToken();
    if (!stored) {
      set({ loading: false, reconnecting: false });
      return;
    }
    set({ refreshToken: stored });
    await get().refreshSession();
  }
}));
