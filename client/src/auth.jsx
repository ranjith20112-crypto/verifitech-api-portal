import { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

/** Encrypts the login with the server's one-time challenge so the request body is unreadable and cannot be replayed. */
async function sealLogin(username, password, newPassword) {
  const { key, nonce } = await api('/auth/challenge');
  const rsa = await crypto.subtle.importKey('spki', unb64(key), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ u: username, p: password, n: nonce, ...(newPassword != null && { np: newPassword }) }));
  const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, plain);
  const k = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, rsa, await crypto.subtle.exportKey('raw', aes));
  return { k: b64(k), iv: b64(iv), c: b64(c) };
}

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
    const r = await api('/auth/login', await sealLogin(username, password));
    setToken(r.token); saveUser(r.user);
    setTok(r.token); setUser(r.user);
  };
  /** Client changes their own password (current + new, encrypted like the login). */
  const changePassword = async (current, next) => {
    await api('/auth/change-password', await sealLogin(user?.username || '', current, next));
  };
  const logout = () => { setToken(null); saveUser(null); setTok(null); setUser(null); };

  const loggedIn = !!token && !!user;
  return (
    <AuthCtx.Provider value={{ loggedIn, user, isSuper: user?.role === 'superadmin', isSub: user?.sub === true, login, logout, changePassword }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
