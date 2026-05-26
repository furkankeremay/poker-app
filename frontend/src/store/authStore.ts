import { create } from 'zustand';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  chipBalance: number;
  avatar: string;
  isAdmin?: boolean;
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  setAuth: (user: AuthUser, token: string) => void;
  logout: () => void;
}

function readLocal<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  user: readLocal<AuthUser>('poker_user'),
  token: typeof window !== 'undefined' ? localStorage.getItem('poker_token') : null,
  setAuth: (user, token) => {
    localStorage.setItem('poker_token', token);
    localStorage.setItem('poker_user', JSON.stringify(user));
    set({ user, token });
  },
  logout: () => {
    localStorage.removeItem('poker_token');
    localStorage.removeItem('poker_user');
    set({ user: null, token: null });
  },
}));
