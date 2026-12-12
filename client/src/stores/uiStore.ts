import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';

const UI_PREFS_STORAGE_KEY = 'agribook_ui_prefs_v1';

interface StoredUiPrefs {
  theme: ThemeMode;
  largeText: boolean;
}

function readStoredUiPrefs(): StoredUiPrefs {
  if (typeof window === 'undefined') {
    return { theme: 'light', largeText: false };
  }
  try {
    const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return { theme: 'light', largeText: false };
    const parsed = JSON.parse(raw) as Partial<StoredUiPrefs>;
    return {
      theme: parsed.theme === 'dark' ? 'dark' : 'light',
      largeText: Boolean(parsed.largeText)
    };
  } catch {
    return { theme: 'light', largeText: false };
  }
}

function applyUiPrefsToDocument(prefs: StoredUiPrefs): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', prefs.theme === 'dark');
  root.classList.toggle('text-scale-lg', prefs.largeText);
}

function persistUiPrefs(prefs: StoredUiPrefs): void {
  applyUiPrefsToDocument(prefs);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues
  }
}

export function syncDocumentUiPreferences(): void {
  applyUiPrefsToDocument(readStoredUiPrefs());
}

const initialPrefs = readStoredUiPrefs();

export interface PlanLimitAlertState {
  message: string;
  limitName: string;
  used: string;
  limit: string;
  plan: string;
  nextPlan: string;
  whatsappUrl: string;
}

interface UiState {
  sidebarCollapsed: boolean;
  theme: ThemeMode;
  largeText: boolean;
  planLimitAlert: PlanLimitAlertState | null;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  expandSidebar: () => void;
  collapseSidebar: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLargeText: (enabled: boolean) => void;
  toggleLargeText: () => void;
  showPlanLimitAlert: (alert: PlanLimitAlertState) => void;
  clearPlanLimitAlert: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: true,
  theme: initialPrefs.theme,
  largeText: initialPrefs.largeText,
  planLimitAlert: null,
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  toggleSidebarCollapsed: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  expandSidebar: () => set({ sidebarCollapsed: false }),
  collapseSidebar: () => set({ sidebarCollapsed: true }),
  setTheme: (theme) =>
    set((state) => {
      persistUiPrefs({ theme, largeText: state.largeText });
      return { theme };
    }),
  toggleTheme: () =>
    set((state) => {
      const nextTheme: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      persistUiPrefs({ theme: nextTheme, largeText: state.largeText });
      return { theme: nextTheme };
    }),
  setLargeText: (largeText) =>
    set((state) => {
      persistUiPrefs({ theme: state.theme, largeText });
      return { largeText };
    }),
  toggleLargeText: () =>
    set((state) => {
      const nextLarge = !state.largeText;
      persistUiPrefs({ theme: state.theme, largeText: nextLarge });
      return { largeText: nextLarge };
    }),
  showPlanLimitAlert: (planLimitAlert) => set({ planLimitAlert }),
  clearPlanLimitAlert: () => set({ planLimitAlert: null })
}));
