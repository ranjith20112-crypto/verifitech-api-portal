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

/** Test-mode examples the client can click to fill the form: [{ label, value, tone: 'found'|'similar'|'none', onPick }] */
export function TestSamples({ items }) {
  return (
    <div className="cost-line test test-samples">
      <span><span className="test-chip">TEST</span> Free · sample data. Click an example to fill the form:</span>
      <span className="ts-list">
        {items.map((it) => (
          <button key={it.label + it.value} type="button" className={`ts-btn ${it.tone || ''}`} onClick={it.onPick} title={`Fill: ${it.value}`}>
            <strong>{it.label}</strong> <code>{it.value}</code>
          </button>
        ))}
      </span>
    </div>
  );
}
