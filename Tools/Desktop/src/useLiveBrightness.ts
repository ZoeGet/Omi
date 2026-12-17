import { useLayoutEffect, useState } from 'react';
import type { Light, Snapshot } from './backend';
import type { Device } from './Surface';
import { brightnessCeiling } from './brightness';

type Adjustment = { connection?: number; target: Light; sent?: number };

//  开机彩虹独立于上次保存的灯效，沿用手选颜色供切回单色使用 / Keep the startup rainbow separate from the preset and retain the selected RGB for single-color modes
export function localSelection({ lightOutput, localPreset }: Pick<Snapshot, 'lightOutput' | 'localPreset'>) {
  if (lightOutput?.owner === 'local' && lightOutput.source === 'none' && lightOutput.effect === 'rainbow') {
    return { ...(localPreset ?? { red: 255, green: 255, blue: 255 }), effect: 'rainbow', brightness: lightOutput.brightness };
  }
  return localPreset;
}

export function useLiveBrightness(device: Device) {
  const [adjustment, setAdjustment] = useState<Adjustment | null>(null);
  const { snapshot, connectionId, ready, connected, busy, lightResult } = device;
  const local = ready && connected && !device.reconnecting && !snapshot.monitorRequested &&
    snapshot.state?.mode === 'local' && snapshot.operations?.includes('light');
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
    //  沿用已应用的灯效，未提交的颜色和模式留在编辑器 / Keep unapplied colors and effects in the editor
    const live = snapshot.lightOutput;
    const last = snapshot.lastLight;
    const base = current?.target ?? (live?.owner === 'local' && live.effect !== 'off' && live.effect !== 'rainbow'
      ? live : localSelection(snapshot) ?? (last && last.effect !== 'off' ? last : undefined));
    const { effect, red, green, blue } = base ?? { effect: 'rainbow', red: 255, green: 255, blue: 255 };
    const target = { effect, red, green, blue, brightness: Math.min(brightness, brightnessCeiling(snapshot.brightnessLimit)) };
    setAdjustment({ connection: connectionId, target, sent: current?.sent });
  }
  return { adjust, adjusting: Boolean(current) };
}
