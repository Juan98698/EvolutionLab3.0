import { useCallback, useEffect, useRef, useState } from 'react';
import type { IntakeData } from '../../lib/nutritionIntake';
import { readLocalIntake, refreshLocalIntake, saveIntakeLocally, syncPendingIntake, type LocalIntake } from '../../lib/nutritionIntakeStore';

export function useNutritionIntake(owner: string, date: string) {
  const key = `${owner}:${date}`;
  const [view, setView] = useState<{ key: string; records: LocalIntake[]; error: boolean }>({ key: '', records: [], error: false });
  const reload = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    const controller = new AbortController();
    let readId = 0;
    const read = async (error = false) => {
      const id = ++readId;
      const records = await readLocalIntake(owner, date).catch(() => []);
      if (!controller.signal.aborted && id === readId) setView({ key, records, error });
    };
    const refresh = async () => {
      await read();
      if (!navigator.onLine || controller.signal.aborted) return;
      const results = await Promise.allSettled([syncPendingIntake(owner), refreshLocalIntake(owner, date, controller.signal)]);
      await read(results.some(result => result.status === 'rejected'));
    };

    reload.current = refresh;
    const onVisible = () => { if (!document.hidden) void refresh(); };
    void refresh();
    window.addEventListener('online', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      window.removeEventListener('online', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [owner, date, key]);

  const save = useCallback(async (targetDate: string, slot: string, data: IntakeData | null) => {
    await saveIntakeLocally(owner, targetDate, slot, data);
    void reload.current();
  }, [owner]);

  const visible = view.key === key ? view : undefined;
  return { records: visible?.records ?? [], error: visible?.error ?? false, loading: !visible, save,
    retry: () => { void reload.current(); } };
}
