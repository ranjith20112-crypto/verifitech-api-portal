import { createContext, useContext, useState } from 'react';

// Portal test mode (per browser): sample data, no apisathi call, no wallet charge.
const Ctx = createContext({ testMode: false, setTestMode: () => {} });
const KEY = 'kyc_test_mode';

export function TestModeProvider({ children }) {
  const [testMode, set] = useState(() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } });
  const setTestMode = (v) => { set(v); try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ } };
  return <Ctx.Provider value={{ testMode, setTestMode }}>{children}</Ctx.Provider>;
}
export const useTestMode = () => useContext(Ctx);

export function TestNote({ what }) {
  return (
    <div className="test-note">
      <span className="test-chip">TEST</span>
      Sample data. {what} No money was taken from your wallet.
    </div>
  );
}
