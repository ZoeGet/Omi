import { useEffect, useReducer, useState } from 'react';
import type { Device } from './Surface';

export type SavedDevice = { address: string; confirmed: boolean; pendingRepair?: boolean; version: string };
export const verified = (item: SavedDevice) => item.confirmed && !item.pendingRepair;

export function useSavedDevices({ ready, busy, request }: Device, enabled = true) {
  const [saved, setSaved] = useState<SavedDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, refresh] = useReducer(n => n + 1, 0);
  useEffect(() => {
    if (!enabled || !ready || busy) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    request('paired-devices').then(reply => {
      if (cancelled) return;
      if (!reply.ok || !Array.isArray(reply.result)) throw new Error(reply.error ?? '无法读取已保存设备');
      setSaved(reply.result);
    }).catch(reason => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason));
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [enabled, ready, busy, request, revision]);

  function remove(address: string) {
    setSaved(items => items.filter(item => item.address !== address));
  }
  return { saved, loading, error, refresh, remove };
}
