import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const AuthCtx = createContext(null);
const USER_KEY = 'kyc_user';
const loadUser = () => { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } };
const saveUser = (u) => { try { u ? localStorage.setItem(USER_KEY, JSON.stringify(u)) : localStorage.removeItem(USER_KEY); } catch { /* ignore */ } };

export function AuthProvider({ children }) {
  const [token, setTok] = useState(getToken());
  const [user, setUser] = useState(loadUser());

  useEffect(() => {
    const onLogout = () => { saveUser(null); setUser(null); setTok(null); };
    window.addEventListener('kyc:logout', onLogout);
    return () => window.removeEventListener('kyc:logout', onLogout);
  }, []);

  const login = async (username, password) => {
    const r = await api('/auth/login', { username, password });
    setToken(r.token); saveUser(r.user);
    setTok(r.token); setUser(r.user);
  };
  const logout = () => { setToken(null); saveUser(null); setTok(null); setUser(null); };

  const loggedIn = !!token && !!user;
  return (
    <AuthCtx.Provider value={{ loggedIn, user, isSuper: user?.role === 'superadmin', login, logout }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
