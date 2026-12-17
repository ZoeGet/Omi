import { brightnessCeiling, brightnessText } from './brightness';
import { useRef } from 'react';
import { Button, Slider } from '@fluentui/react-components';
import { EffectPicker, effectLabels, type Device } from './Surface';
import { DevicePreview } from './DevicePreview';
import { LightReadback } from './LightReadback';

export type LightDraft = { color: string; brightness: number; effect: string };
const colors = [
  '#FFFFFF', '#FFF4D6', '#FFD6A5', '#FFB347', '#FF8000', '#FF4500', '#FF0000', '#DC143C',
  '#FFFF00', '#D4FF00', '#80FF00', '#00FF00', '#00C853', '#00BFA5', '#00FFFF', '#00BFFF',
  '#0080FF', '#0000FF', '#6A5ACD', '#8A2BE2', '#BF00FF', '#FF00FF', '#FF69B4', '#FFB6C1',
];

export function lightControls(device: Device, draft: LightDraft) {
  const { connected, busy, snapshot } = device;
  const monitoring = Boolean(snapshot.monitorRequested);
  const editable = device.ready && connected && !busy && !monitoring && snapshot.state?.mode === 'local' && Boolean(snapshot.operations?.includes('light'));
  const confirmed = snapshot.lastLight;
  const applied = confirmed && confirmed.effect === draft.effect && confirmed.brightness === draft.brightness
    && (draft.effect === 'rainbow' || `#${[confirmed.red, confirmed.green, confirmed.blue].map(value => value.toString(16).padStart(2, '0')).join('')}`.toUpperCase() === draft.color.toUpperCase());
  function apply(value = draft) {
    if (!editable) return;
    const rgb = value.color.slice(1).match(/../g)!.map(value => parseInt(value, 16));
    void device.send('light', { effect: value.effect, red: rgb[0], green: rgb[1], blue: rgb[2], brightness: value.brightness });
  }
  return { editable, applied, apply, monitoring };
}

export function LocalLights({ device, draft, change, edited = false }: { device: Device; draft: LightDraft; edited?: boolean; change: (light: LightDraft) => void }) {
  const { connected, snapshot } = device;
  const { editable, applied, apply, monitoring } = lightControls(device, draft);
  const colorInput = useRef<HTMLInputElement>(null);
  const rainbow = draft.effect === 'rainbow';
  const canPickColor = editable && !rainbow;
  const percent = brightnessText(draft.brightness, snapshot.brightnessLimit);
  const limit = snapshot.brightnessLimit;
  const applyStatus = device.lightResult === 'pending' ? '正在应用…'
    : device.lightResult === 'failed' ? '没收到设备回复。修改还在，可以重试。'
    : applied ? '已应用'
    : snapshot.localPreset && !edited ? '已读取设备的本地灯效'
    : snapshot.lastLight || edited ? '修改尚未应用' : '预览中，尚未应用';
  return <div className="lighting-grid">
    <div className="heading-actions">
      <Button appearance="primary" disabled={!editable} onClick={() => apply()}>应用灯光</Button>
    </div>
    <section className="light-editor">
      <div className="section-head"><h2>灯效</h2><span className="pill">{effectLabels[draft.effect]}</span></div>
      <EffectPicker value={draft.effect} disabled={!editable} onChange={effect => change({ ...draft, effect })} />
      <hr />
      <div className="field-title"><strong>灯光亮度</strong><span className="muted">{percent}</span></div>
      <Slider aria-label="灯光亮度" input={{ "aria-valuetext": percent }} min={0} max={brightnessCeiling(limit)} value={draft.brightness} disabled={!editable || limit === 0} onChange={(_, data) => change({ ...draft, brightness: data.value })} />
      <hr />
      <div className="field-title"><strong>灯光颜色</strong><span className="muted">{rainbow ? '彩虹会自动变色' : '常用色'}</span></div>
      <div className="swatches">{colors.map(value => <button key={value} type="button" aria-label={`选择颜色 ${value}`} aria-pressed={!rainbow && draft.color === value}
        title={value} style={{ backgroundColor: value }} disabled={!canPickColor} onClick={() => change({ ...draft, color: value })} />)}</div>
      <div className="custom-light-color">
        <span className="custom-color-trigger">
          <Button disabled={!canPickColor} onClick={() => colorInput.current?.click()}>自定义颜色</Button>
          <input ref={colorInput} type="color" aria-label="自定义灯光颜色" value={draft.color} disabled={!canPickColor} tabIndex={-1}
            onChange={event => { if (canPickColor) change({ ...draft, color: event.target.value.toUpperCase() }); }} />
        </span>
        <span className="custom-color-value"><i style={{ background: rainbow ? 'var(--rainbow-swatch)' : draft.color }} />{rainbow ? '自动变色' : draft.color}</span>
      </div>
    </section>
    <section className="light-preview">
      <div className="section-head"><h2>灯光预览</h2><span className={connected ? 'pill live':'pill'}>{connected?'设备在线':'未连接'}</span></div>
      <DevicePreview device={device} editing status="本地灯光" preview={draft}/>
      <p className="preview-caption">{rainbow ? '彩虹' : draft.color} · 亮度 {percent}</p>
      {connected && <LightReadback snapshot={snapshot}/>}
      <div className="edit-status"><strong role="status">{applyStatus}</strong>
        {(!connected || monitoring || !editable) && <p>{!connected ? '请先连接设备。' : monitoring ? '要手动调灯，请到「设备概览」切回「本地灯光」。' : '正在检查设备能否调灯…'}</p>}
      </div>
    </section>
  </div>;
}
