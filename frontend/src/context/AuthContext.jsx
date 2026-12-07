import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi, tokenStore } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => (tokenStore.get() ? tokenStore.getUser() : null));
  const [checking, setChecking] = useState(() => Boolean(tokenStore.get()));
  const [sessionExpired, setSessionExpired] = useState(false);

  // Verify token & fresh role/active status against GET /api/users/me on boot
  useEffect(() => {
    let active = true;
    const token = tokenStore.get();
    if (!token) {
      setChecking(false);
      return undefined;
    }

    authApi
      .me()
      .then((res) => {
        if (!active) return;
        const freshUser = res?.user || res;
        tokenStore.updateUser(freshUser);
        setUser(freshUser);
        setChecking(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err.status === 401 || err.status === 403 || err.status === 404) {
          tokenStore.clear();
          setUser(null);
          if (err.status === 401) setSessionExpired(true);
        }
        setChecking(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setSessionExpired(true);
    };
    window.addEventListener('readtrack:unauthorized', onExpired);
    return () => window.removeEventListener('readtrack:unauthorized', onExpired);
  }, []);

  const login = useCallback(async ({ email, password }, remember = true) => {
    setSessionExpired(false);
    const data = await authApi.login({ email, password });
    tokenStore.set(data.token, data.user, remember);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async ({ username, email, password }) => {
    setSessionExpired(false);
    return authApi.register({ username, email, password });
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await authApi.me();
    const freshUser = res?.user || res;
    tokenStore.updateUser(freshUser);
    setUser(freshUser);
    return freshUser;
  }, []);

  const updateSession = useCallback((nextUser, nextToken) => {
    if (nextToken) {
      const remember = Boolean(localStorage.getItem('readtrack.jwt'));
      tokenStore.set(nextToken, nextUser || user, remember);
    } else if (nextUser) {
      tokenStore.updateUser(nextUser);
    }
    if (nextUser) {
      setUser(nextUser);
    }
  }, [user]);

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setSessionExpired(false);
  }, []);

  const role = user?.role || 'user';
  const isAdmin = role === 'admin' || role === 'super_admin';
  const isSuperAdmin = role === 'super_admin';

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        isAuthed: Boolean(user),
        isAdmin,
        isSuperAdmin,
        checking,
        sessionExpired,
        login,
        register,
        refreshProfile,
        updateSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
