import { createContext, useContext } from 'react';
import { useAuth } from './auth.jsx';
import { useWallet } from './hooks.js';

// Test or Live is decided per client by the super admin. Clients only see which one they are in.
const Ctx = createContext({ testMode: false, ready: false, wallet: null });

export function TestModeProvider({ children }) {
  const { loggedIn, isSuper } = useAuth();
  const wallet = useWallet(loggedIn && !isSuper);
  const ready = !!wallet;
  return <Ctx.Provider value={{ testMode: ready && wallet.liveEnabled === false, ready, wallet }}>{children}</Ctx.Provider>;
}
export const useTestMode = () => useContext(Ctx);

export function TestNote({ what }) {
  return (
    <div className="test-note">
      <span className="test-chip">TEST</span>
      Sample data. {what} Nothing was charged.
    </div>
  );
}
