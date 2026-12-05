import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';

interface AuthState {
  session: Session | null;
  isLoading: boolean;
  recoveryUserId: string | null;
  setSession: (session: Session | null) => void;
  setLoading: (loading: boolean) => void;
  setRecoveryUser: (userId: string) => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  session: null,
  isLoading: true,
  recoveryUserId: null,
  setSession: (session) =>
    set((state) => ({
      session,
      recoveryUserId: session?.user.id === state.recoveryUserId ? state.recoveryUserId : null,
    })),
  setLoading: (isLoading) => set({ isLoading }),
  setRecoveryUser: (recoveryUserId) => set({ recoveryUserId }),
}));
