import { useEffect, useState } from 'react';

/** Reloj que solo hace tic mientras `active` (evita renders innecesarios). */
export function useNow(active: boolean, ms = 500) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return now;
}
