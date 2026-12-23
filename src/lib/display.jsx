import { createContext, useContext, useEffect, useMemo, useState } from 'react';

import { loadTight, saveTight } from './displayStore.js';

const DisplayContext = createContext({ tight: false, setTight: () => {} });
export const useDisplay = () => useContext(DisplayContext);

export function DisplayProvider({ uid, children }) {
  const [tight, setTightState] = useState(() => loadTight(uid));
  useEffect(() => setTightState(loadTight(uid)), [uid]);
  useEffect(() => {
    document.documentElement.dataset.display = tight ? 'tight' : 'normal';
    return () => { delete document.documentElement.dataset.display; };
  }, [tight]);
  const value = useMemo(() => ({
    tight,
    setTight(next) {
      setTightState(next);
      saveTight(uid, next);
    },
  }), [tight, uid]);
  return <DisplayContext.Provider value={value}>{children}</DisplayContext.Provider>;
}
