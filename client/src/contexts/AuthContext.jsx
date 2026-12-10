import React, { useEffect } from 'react';
import { useAuthStore } from '../stores/authStore';

export const AuthProvider = ({ children }) => {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return children;
};

export const useAuth = () => {
  const user = useAuthStore((s) => s.user);
  const farm = useAuthStore((s) => s.farm);
  const capabilities = useAuthStore((s) => s.capabilities);
  const token = useAuthStore((s) => s.accessToken);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const loading = useAuthStore((s) => s.loading);
  const reconnecting = useAuthStore((s) => s.reconnecting);
  const isAdmin = useAuthStore((s) => s.isAdmin);
  const isPartner = useAuthStore((s) => s.isPartner);
  const isWorker = useAuthStore((s) => s.isWorker);
  const isSuperAdmin = useAuthStore((s) => s.isSuperAdmin);
  const login = useAuthStore((s) => s.login);
  const logout = useAuthStore((s) => s.logout);
  const refreshSession = useAuthStore((s) => s.refreshSession);

  return {
    user,
    farm,
    capabilities,
    token,
    refreshToken,
    loading,
    reconnecting,
    isAdmin,
    isPartner,
    isWorker,
    isSuperAdmin,
    login,
    logout,
    refreshSession
  };
};
