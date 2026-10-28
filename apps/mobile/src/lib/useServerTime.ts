import { useEffect, useState } from 'react';

import { serverNow } from './clock';

/** Server time, re-rendering every `intervalMs` while `active`. */
export function useServerTime(active: boolean, intervalMs = 100): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(serverNow()), intervalMs);
    return () => clearInterval(id);
  }, [active, intervalMs]);
  return now;
}
