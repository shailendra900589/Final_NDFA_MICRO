import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [sessionInfo, setSessionInfo] = useState(null);
  const [company, setCompany] = useState({ name: '', address: '', webcontact: '' });
  const [menu, setMenu] = useState([]);
  const [serverTimeDash, setServerTimeDash] = useState('');
  const [serverTimeDashboard, setServerTimeDashboard] = useState('');

  const refreshShell = useCallback(async () => {
    try {
      const me = await apiFetch('/api/auth/session?includeMenu=true');
      if (me.company) setCompany(me.company);
      if (!me.authenticated || !me.user) {
        setUser(null);
        setSessionInfo(null);
        setMenu([]);
        return false;
      }

      setUser(me.user);
      setSessionInfo(me.session);
      if (me.serverTime) setServerTimeDash(me.serverTime);

      setMenu(me.menu || []);
      if (me.serverTimeDashboard) setServerTimeDashboard(me.serverTimeDashboard);
      return true;
    } catch {
      setUser(null);
      setSessionInfo(null);
      setMenu([]);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshShell();
  }, [refreshShell]);

  useEffect(() => {
    if (!user || (String(user.roleId) === '1' && user.username?.toLowerCase() === 'superadmin')) return;
    let active = true;
    let pending = false;
    async function syncMenu() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const res = await apiFetch('/api/auth/session?includeMenu=true');
        if (!active) return;
        if (!res.authenticated || res.user?.username !== user.username || res.user?.roleId !== user.roleId) {
          setMenu([]);
          setUser(null);
          return;
        }
        setMenu(old => JSON.stringify(old) === JSON.stringify(res.menu) ? old : res.menu || []);
      } catch {
        if (active) setMenu([]);
      } finally { pending = false; }
    }
    const timer = setInterval(syncMenu, 30000);
    window.addEventListener('focus', syncMenu);
    return () => { active=false; clearInterval(timer); window.removeEventListener('focus', syncMenu); };
  }, [user]);

  const login = useCallback(async ({ username, password, btnClickedId = 'Button1' }) => {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password, btnClickedId }),
    });

    await refreshShell();
    return res;
  }, [refreshShell]);

  const superlogin = useCallback(async ({ username, password }) => {
    const res = await apiFetch('/api/auth/superlogin', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    await refreshShell();
    return res;
  }, [refreshShell]);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setSessionInfo(null);
      setMenu([]);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        user,
        sessionInfo,
        company,
        menu,
        serverTimeDash,
        serverTimeDashboard,
        login,
        superlogin,
        logout,
        refreshShell,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
