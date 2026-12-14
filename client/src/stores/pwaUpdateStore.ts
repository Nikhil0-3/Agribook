import { create } from 'zustand';

interface PwaUpdateState {
  updateAvailable: boolean;
  applyUpdateFn: (() => Promise<void> | void) | null;
  setUpdateAvailable: (applyFn: () => Promise<void> | void) => void;
  dismissUpdate: () => void;
  applyUpdate: () => Promise<void>;
}

export const usePwaUpdateStore = create<PwaUpdateState>((set, get) => ({
  updateAvailable: false,
  applyUpdateFn: null,
  setUpdateAvailable: (applyFn) => set({ updateAvailable: true, applyUpdateFn: applyFn }),
  dismissUpdate: () => set({ updateAvailable: false }),
  applyUpdate: async () => {
    const fn = get().applyUpdateFn;
    set({ updateAvailable: false });
    if (fn) {
      await fn();
    }
  }
}));
