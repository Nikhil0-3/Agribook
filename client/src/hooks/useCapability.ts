import { hasCapability, type Capability } from '../lib/permissions';
import { useAuthStore } from '../stores/authStore';

export function useCapability(capability: Capability): boolean {
  const capabilities = useAuthStore((s) => s.capabilities);
  return hasCapability(capabilities, capability);
}
