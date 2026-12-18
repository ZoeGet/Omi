import type { Light, Snapshot } from './deviceEvents';
import type { Device } from './Surface';

export type LightDraft = { color: string; brightness: number; effect: string };

export const defaultBrightness = 16;
export const brightnessCeiling = (limit?: number | null) => limit ?? 32;

//  按握手上限显示百分比，协议仍使用设备原生档位 / Show percentages against the negotiated cap while keeping native protocol steps
export function brightnessText(value: number, limit?: number | null) {
  const maximum = brightnessCeiling(limit);
  if (maximum <= 0 || value <= 0) return '0%';
  if (value >= maximum) return '100%';
  return Math.max(1, Math.min(99, Math.round(value * 100 / maximum))) + '%';
}

export const monitorStates = [
  ['working', '运行中', ''],
  ['waitingApproval', '等待操作', 'Codex 正等你确认、选择或回复。'],
  ['idle', '完成 / 空闲', '任务已结束'],
  ['unknown', '暂无任务数据', '暂时读不到最新任务状态。'],
  ['offline', '会话离线', 'Codex 会话已离线。Omi 仍可保持连接。'],
] as const;
export const lightColor = (light: Light) => `#${[light.red, light.green, light.blue].map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
export const lightSwatch = (light: Light) => light.effect === 'rainbow' ? 'var(--rainbow-swatch)' : lightColor(light);

export function rgbChannels(color: string) {
  const [red, green, blue] = color.slice(1).match(/../g)!.map(hex => parseInt(hex, 16));
  return { red, green, blue };
}

export function matchesDraft(draft: LightDraft, light?: Light | null) {
  return light?.effect === draft.effect && light.brightness === draft.brightness
    && (draft.effect === 'rainbow' || lightColor(light) === draft.color.toUpperCase());
}

export function canControlLocal({ ready, connected, reconnecting, snapshot }: Device) {
  return ready && connected && !reconnecting && !snapshot.monitorRequested
    && snapshot.state?.mode === 'local' && Boolean(snapshot.operations?.includes('light'));
}

//  开机彩虹独立于上次保存的灯效，沿用手选颜色供切回单色使用 / Keep the startup rainbow separate from the preset and retain the selected RGB for single-color modes
function localSelection({ lightOutput, localPreset }: Pick<Snapshot, 'lightOutput' | 'localPreset'>) {
  if (lightOutput?.owner === 'local' && lightOutput.source === 'none' && lightOutput.effect === 'rainbow') {
    return { ...(localPreset ?? { red: 255, green: 255, blue: 255 }), effect: 'rainbow', brightness: lightOutput.brightness };
  }
  return localPreset;
}

export function selectedDraft(snapshot: Partial<Snapshot>): LightDraft {
  const preset = localSelection(snapshot);
  return preset ? { effect: preset.effect, brightness: preset.brightness, color: lightColor(preset) }
    : { effect: 'rainbow', brightness: defaultBrightness, color: '#FFFFFF' };
}

//  调光沿用设备当前模式，编辑器里未提交的颜色和灯效不随亮度发送 / Adjust the active mode without sending uncommitted editor changes
export function brightnessTarget(snapshot: Partial<Snapshot>, brightness: number, queued?: Light): Light {
  const { lightOutput: live, lastLight: last, brightnessLimit } = snapshot;
  const active = live?.owner === 'local' && live.effect !== 'off' ? live : undefined;
  const saved = snapshot.localPreset ?? (last?.effect !== 'off' ? last : undefined);
  const base = queued ?? active ?? saved;
  //  彩虹回读没有手选颜色，切换回单色时仍使用原来的 RGB / Rainbow readback omits manual RGB, so retain the saved color
  const effect = base?.effect ?? 'rainbow';
  const color = queued ?? (effect === 'rainbow' ? saved : base);
  const { red, green, blue } = color ?? { red: 255, green: 255, blue: 255 };
  return { effect, red, green, blue, brightness: Math.min(brightness, brightnessCeiling(brightnessLimit)) };
}

export function lightControls(device: Device, draft: LightDraft) {
  const { snapshot } = device;
  const editable = canControlLocal(device) && !device.busy;
  const applied = matchesDraft(draft, snapshot.lastLight);
  const output = snapshot.lightOutputSupported ? snapshot.lightOutput : snapshot.lastLight;
  const lit = Boolean(snapshot.state && output && output.effect !== 'off' && output.brightness);
  function apply(value = draft) {
    if (!editable) return;
    const { effect, brightness, color } = value;
    void device.send('light', { effect, ...rgbChannels(color), brightness });
  }
  return { editable, applied, apply, monitoring: Boolean(snapshot.monitorRequested), lit, output };
}
