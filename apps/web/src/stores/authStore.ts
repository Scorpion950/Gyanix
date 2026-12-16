import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';

interface AuthState {
  session: Session | null;
  isLoading: boolean;
  authError: string | null;
  authRetryTick: number;
  recoveryUserId: string | null;
  setSession: (session: Session | null) => void;
  setLoading: (loading: boolean) => void;
  setAuthError: (error: string | null) => void;
  retryAuth: () => void;
  setRecoveryUser: (userId: string) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  session: null,
  isLoading: true,
  authError: null,
  authRetryTick: 0,
  recoveryUserId: null,
  setSession: (session) =>
    set((state) => ({
      session,
      authError: session ? null : state.authError,
      recoveryUserId: session?.user.id === state.recoveryUserId ? state.recoveryUserId : null,
    })),
  setLoading: (isLoading) => set({ isLoading }),
  setAuthError: (authError) => set({ authError }),
  retryAuth: () => set((state) => ({ isLoading: true, authError: null, authRetryTick: state.authRetryTick + 1 })),
  setRecoveryUser: (recoveryUserId) => set({ recoveryUserId }),
}));
