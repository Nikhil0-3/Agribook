import React from 'react';
import { Toaster as SonnerToaster, toast } from 'sonner';

export interface ToasterProps {
  position?: 'top-right' | 'bottom-right' | 'top-center' | 'bottom-center';
}

export function Toaster({ position = 'bottom-right' }: ToasterProps) {
  return (
    <SonnerToaster
      position={position}
      toastOptions={{
        className: 'rounded border border-sand-200 bg-surface text-ink-900 shadow-soft font-sans'
      }}
    />
  );
}

export const notify = {
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.error(message),
  info: (message: string) => toast.info(message),
  warning: (message: string) => toast.warning(message)
};
