import { useEffect, useState } from 'react';
import { listFoodCatalogCorrections, type FoodCatalogCorrection } from '../lib/foodCatalogCorrections';

export function useFoodCatalogCorrections(enabled: boolean) {
  const [corrections, setCorrections] = useState<ReadonlyMap<string, FoodCatalogCorrection>>(() => new Map());

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    function refresh() {
      if (pending || document.hidden || navigator.onLine === false) return;
      pending = true;
      void listFoodCatalogCorrections()
        .then(rows => { if (active) setCorrections(new Map(rows.map(row => [row.clave, row]))); })
        .catch(() => { /* Keep the last readable catalog until the connection recovers. */ })
        .finally(() => { pending = false; });
    }
    refresh();
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);

  return corrections;
}
