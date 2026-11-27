import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearToken, getToken, setToken, unwrap } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [member, setMember] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(getToken()));

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setMember(null);
      setLoading(false);
      return null;
    }
    try {
      const data = unwrap(await api('/auth/me'));
      setUser(data.user);
      setMember(data.member);
      return data.user;
    } catch {
      clearToken();
      setUser(null);
      setMember(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    const handleUnauthorized = () => {
      clearToken();
      setUser(null);
      setMember(null);
      setLoading(false);
    };
    window.addEventListener('lms:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('lms:unauthorized', handleUnauthorized);
  }, [refresh]);

  const login = useCallback(
    async (identifier, password) => {
      const data = unwrap(await api('/auth/login', { method: 'POST', body: { identifier, password } }));
      setToken(data.token);
      setLoading(true);
      await refresh();
      return data.user;
    },
    [refresh]
  );

  const register = useCallback(
    async (payload) => {
      const data = unwrap(await api('/auth/register', { method: 'POST', body: payload }));
      setToken(data.token);
      setLoading(true);
      await refresh();
      return data.user;
    },
    [refresh]
  );

  const logout = useCallback(async () => {
    try {
      if (getToken()) await api('/auth/logout', { method: 'POST' });
    } catch {
      // Sign out locally even if the API call fails.
    }
    clearToken();
    setUser(null);
    setMember(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      member,
      loading,
      isAuthenticated: Boolean(user),
      isStaff: Boolean(user && ['admin', 'librarian'].includes(user.role)),
      isAdmin: user?.role === 'admin',
      isMember: user?.role === 'member',
      login,
      register,
      logout,
      refresh
    }),
    [user, member, loading, login, register, logout, refresh]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
