import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setSession, setSessionLostHandler } from './api';
import { clearSession, loadSession, saveSession } from './storage';
import type { Session, User } from './types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (full_name: string, email: string, phone: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: User) => void;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSess] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const apply = useCallback(async (s: Session | null) => {
    setSession(s);
    setSess(s);
    if (s) {
      await saveSession(s);
    } else {
      await clearSession();
    }
  }, []);

  useEffect(() => {
    setSessionLostHandler(() => setSess(null));
    (async () => {
      const s = await loadSession();
      setSession(s);
      setSess(s);
      setLoading(false);
    })();
    return () => setSessionLostHandler(null);
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user: session?.user ?? null,
      loading,
      login: async (email, password) => {
        const r = await api<Session>('POST', '/auth/login', { email: email.trim(), password });
        await apply(r);
      },
      register: async (full_name, email, phone, password) => {
        const r = await api<Session>('POST', '/auth/register', {
          full_name: full_name.trim(),
          email: email.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          password,
        });
        await apply(r);
      },
      logout: async () => {
        const cur = session;
        if (cur) {
          try {
            await api('POST', '/auth/logout', { refresh_token: cur.refresh_token });
          } catch {
            // vẫn đăng xuất cục bộ
          }
        }
        await apply(null);
      },
      setUser: u => {
        if (session) {
          const next = { ...session, user: u };
          apply(next);
        }
      },
    }),
    [session, loading, apply],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
