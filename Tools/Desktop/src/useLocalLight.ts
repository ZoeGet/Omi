import { useEffect, useLayoutEffect, useState } from 'react';
import type { Light } from './deviceEvents';
import type { Device } from './Surface';
import { brightnessCeiling, brightnessTarget, canControlLocal, matchesDraft, selectedDraft, type LightDraft } from './lighting';

type Adjustment = { connection?: number; target: Light; sent?: number };

function useLiveBrightness(device: Device) {
  const [adjustment, setAdjustment] = useState<Adjustment | null>(null);
  const { snapshot, connectionId, busy, lightResult } = device;
  const local = canControlLocal(device);
  const current = local && adjustment?.connection === connectionId ? adjustment : null;

  //  连续松手时只排队最新档位 / Coalesce successive releases while awaiting an acknowledgement
  useLayoutEffect(() => {
    if (!current) {
      if (adjustment) setAdjustment(null);
      return;
    }
    if (busy) return;
    if (current.sent !== undefined && (lightResult !== 'confirmed' || current.sent === current.target.brightness)) {
      setAdjustment(value => value === current ? null : value);
      return;
    }
    setAdjustment({ ...current, sent: current.target.brightness });
    void device.send('light', current.target);
  }, [adjustment, current, device, busy, lightResult]);

  function adjust(brightness: number) {
    if (!local || (busy && !current)) return;
    const target = brightnessTarget(snapshot, brightness, current?.target);
    setAdjustment({ connection: connectionId, target, sent: current?.sent });
  }
  return { adjust, adjusting: Boolean(current) };
}

export function useLocalLight(device: Device) {
  const { localPreset, brightnessLimit, lastLight } = device.snapshot;
  const [edit, setEdit] = useState<{ connection?: number; draft: LightDraft } | null>(null);
  const changeLight = (draft: LightDraft) => setEdit({ connection: device.connectionId, draft });
  //  只在当前连接保留草稿，设备偏好独立于监控和实际开关状态 / Keep drafts on this connection, separate from monitoring and live power
  const pending = edit && edit.connection === device.connectionId ? edit.draft : null;
  const preset = selectedDraft(device.snapshot);
  const draft = pending ?? preset;
  const light = { ...draft, brightness: Math.min(draft.brightness, brightnessCeiling(brightnessLimit)) };
  const lightEdited = Boolean(pending);
  const { adjust, adjusting } = useLiveBrightness(device);
  function changeBrightness(brightness: number) {
    changeLight({ ...(light.effect === 'off' ? preset : light), brightness });
    adjust(brightness);
  }
  useEffect(() => {
    if (!pending || !localPreset || !lastLight || device.lightResult !== 'confirmed') return;
    if (matchesDraft(pending, lastLight) && (pending.effect === 'off' || matchesDraft(pending, localPreset))) {
      setEdit(value => value?.draft === pending ? null : value);
    }
  }, [pending, localPreset, lastLight, device.lightResult]);
  return { light, lightEdited, changeLight, changeBrightness, adjusting };
}
