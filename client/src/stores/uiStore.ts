import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';

const UI_PREFS_STORAGE_KEY = 'agribook_ui_prefs_v1';
export const SIDEBAR_PIN_STORAGE_KEY = 'agribook_sidebar_pinned_v1';
export const ASSISTANT_OPENED_STORAGE_KEY = 'agribook_assistant_opened_v1';

export function readStoredAssistantHasOpened(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ASSISTANT_OPENED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function persistAssistantHasOpened(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ASSISTANT_OPENED_STORAGE_KEY, 'true');
  } catch {
    // Ignore storage quota issues
  }
}

interface StoredUiPrefs {
  theme: ThemeMode;
  largeText: boolean;
}

export function readStoredSidebarPinned(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_PIN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function persistSidebarPinned(pinned: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIDEBAR_PIN_STORAGE_KEY, pinned ? 'true' : 'false');
  } catch {
    // Ignore storage quota issues
  }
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
const initialSidebarPinned = readStoredSidebarPinned();
const initialAssistantHasOpened = readStoredAssistantHasOpened();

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
  sidebarPinned: boolean;
  sidebarCollapsed: boolean;
  theme: ThemeMode;
  largeText: boolean;
  planLimitAlert: PlanLimitAlertState | null;
  setSidebarPinned: (pinned: boolean) => void;
  toggleSidebarPin: () => void;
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
  assistantOpen: boolean;
  assistantHasOpened: boolean;
  openAssistant: () => void;
  closeAssistant: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  sidebarPinned: initialSidebarPinned,
  sidebarCollapsed: !initialSidebarPinned,
  theme: initialPrefs.theme,
  largeText: initialPrefs.largeText,
  planLimitAlert: null,
  assistantOpen: false,
  assistantHasOpened: initialAssistantHasOpened,
  setSidebarPinned: (pinned) => {
    persistSidebarPinned(pinned);
    set({ sidebarPinned: pinned, sidebarCollapsed: !pinned });
  },
  toggleSidebarPin: () =>
    set((state) => {
      const nextPinned = !state.sidebarPinned;
      persistSidebarPinned(nextPinned);
      return { sidebarPinned: nextPinned, sidebarCollapsed: !nextPinned };
    }),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  toggleSidebarCollapsed: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  expandSidebar: () => set({ sidebarCollapsed: false }),
  collapseSidebar: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarPinned })),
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
  clearPlanLimitAlert: () => set({ planLimitAlert: null }),
  openAssistant: () => {
    persistAssistantHasOpened();
    set({ assistantOpen: true, assistantHasOpened: true });
  },
  closeAssistant: () => set({ assistantOpen: false })
}));
