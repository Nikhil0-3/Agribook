import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, LogOut, Settings, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  clearStoredBiometricDevice,
  forgetCurrentBiometricDevice,
  getStoredBiometricDevice,
  listServerWebAuthnCredentials
} from '../../lib/webauthn';
import { extractNormalizedError, useAuthStore } from '../../stores/authStore';
import { enumLabel } from '../../lib/enums';
import { Avatar, Button, ConfirmDialog, notify } from '../ui';

export interface ProfileMenuButtonProps {
  settingsTo?: string;
}

export function ProfileMenuButton({ settingsTo }: ProfileMenuButtonProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const logout = useAuthStore((s) => s.logout);

  const [menuOpen, setMenuOpen] = useState(false);
  const [forgetConfirmOpen, setForgetConfirmOpen] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const localDevice = user ? getStoredBiometricDevice(user.id) : null;

  const { data: serverCredentials } = useQuery({
    queryKey: ['webauthn', 'credentials', user?.id],
    enabled: Boolean(user?.id && accessToken),
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => listServerWebAuthnCredentials(accessToken!)
  });

  useEffect(() => {
    if (user?.id && localDevice && serverCredentials && serverCredentials.length === 0) {
      clearStoredBiometricDevice(user.id);
    }
  }, [user?.id, localDevice, serverCredentials]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    window.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      window.removeEventListener('keydown', onEscape);
    };
  }, [menuOpen]);

  if (!user) return null;

  const hasRegisteredCredential = Boolean(localDevice) || (serverCredentials?.length ?? 0) > 0;

  const handleConfirmForget = async () => {
    if (!accessToken) return;
    setForgetting(true);
    try {
      await forgetCurrentBiometricDevice(accessToken, user.id);
      await queryClient.invalidateQueries({ queryKey: ['webauthn', 'credentials'] });
      setForgetConfirmOpen(false);
      setMenuOpen(false);
      notify.success(t('biometric.forgotToast'));
    } catch (err) {
      notify.error(extractNormalizedError(err).message);
    } finally {
      setForgetting(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        aria-label={t('nav.profileMenuLabel')}
        data-testid="profile-menu-trigger"
        className="min-h-[44px] px-2 rounded-full border border-sand-200 bg-sand-50 hover:bg-sand-100 inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
      >
        <Avatar name={user.name || user.phone || 'U'} size="sm" />
        <span className="hidden md:inline text-sm font-medium text-ink-900 max-w-[120px] truncate">
          {user.name}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-ink-500 shrink-0" aria-hidden="true" />
      </button>

      {menuOpen ? (
        <div
          role="menu"
          data-testid="profile-menu-popover"
          className="absolute right-0 mt-2 w-64 rounded-card border border-sand-200 bg-surface shadow-card p-3 z-50 space-y-2"
        >
          <div className="pb-2 border-b border-sand-200">
            <div className="text-sm font-semibold text-ink-900 truncate">{user.name}</div>
            <div className="text-xs text-ink-500 tabular-nums truncate">
              {user.phone} • <span>{enumLabel(t, 'role', user.role)}</span>
            </div>
          </div>

          {settingsTo ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                navigate(settingsTo);
              }}
              className="w-full min-h-[44px] px-2.5 rounded-[10px] text-sm font-medium text-ink-800 hover:bg-sand-100 flex items-center gap-2 transition-colors cursor-pointer text-left"
            >
              <Settings className="w-4 h-4 text-ink-500 shrink-0" aria-hidden="true" />
              <span>{t('nav.settings')}</span>
            </button>
          ) : null}

          {hasRegisteredCredential ? (
            <button
              type="button"
              role="menuitem"
              data-testid="profile-menu-forget-device"
              onClick={() => {
                setMenuOpen(false);
                setForgetConfirmOpen(true);
              }}
              className="w-full min-h-[44px] px-2.5 rounded-[10px] text-sm font-medium text-red-700 hover:bg-red-50 flex items-center gap-2 transition-colors cursor-pointer text-left"
            >
              <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('biometric.forgetBtn')}</span>
            </button>
          ) : null}

          <div className="pt-1 border-t border-sand-200">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              fullWidth
              leftIcon={<LogOut className="w-4 h-4" aria-hidden="true" />}
              onClick={() => {
                setMenuOpen(false);
                void logout();
              }}
              className="justify-start text-ink-700"
            >
              {t('nav.logout')}
            </Button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={forgetConfirmOpen}
        onClose={() => setForgetConfirmOpen(false)}
        onConfirm={() => void handleConfirmForget()}
        title={t('biometric.forgetTitle')}
        consequence={t('biometric.forgetConsequence')}
        confirmLabel={t('biometric.forgetBtn')}
        destructive
        loading={forgetting}
      />
    </div>
  );
}
