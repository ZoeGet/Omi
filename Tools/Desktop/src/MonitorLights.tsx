import { LightStrip } from './LightStrip';
import { brightnessCeiling, brightnessText, lightColor, lightSwatch, monitorStates, rgbChannels } from './lighting';
import { useEffect, useRef, useState } from 'react';
import { Button, Slider } from '@fluentui/react-components';
import { ArrowSync20Regular, Save20Regular, ChevronRight16Regular } from '@fluentui/react-icons';
import type { Light, MonitorProfile } from './deviceEvents';
import { Card, ColorField, EffectPicker, SettingRow, effectLabels } from './Surface';

export function MonitorLights({ profile, enabled, connected, supported, demo, save, read, brightnessLimit }: {
  brightnessLimit?: number | null;
  profile?: MonitorProfile | null; enabled: boolean; connected: boolean; supported: boolean; demo: boolean;
  save: (profile: MonitorProfile) => void; read: () => void;
}) {
  const [draft, setDraft] = useState<MonitorProfile | null>(null);
  const [selected, setSelected] = useState('working');
  const previous = useRef('null');
  const serialized = JSON.stringify(profile ?? null);
  useEffect(() => {
    const old = previous.current;
    previous.current = serialized;
    const incoming = JSON.parse(serialized) as MonitorProfile | null;
    setDraft(current => !incoming ? null : !current || JSON.stringify(current) === old ||
      JSON.stringify(current.profiles) === JSON.stringify(incoming.profiles) ? incoming : current);
  }, [serialized]);
  const dirty = Boolean(draft && JSON.stringify(draft) !== serialized);
  const conflict = Boolean(draft && profile && draft.revision !== profile.revision);
  const editable = enabled && supported && !conflict;
  const [status, title, description] = monitorStates.find(item => item[0] === selected)!;
  const light = draft?.profiles[status];
  const maximum = brightnessCeiling(brightnessLimit);
  const previewBrightness = Math.min(light?.brightness ?? 0, maximum);
  const percent = brightnessText(previewBrightness, maximum);
  function update(patch: Partial<Light>) {
    setDraft(value => value ? { ...value, profiles: { ...value.profiles, [status]: { ...value.profiles[status], ...patch } } } : value);
  }
  return <div className="monitor-page">
    <div className="heading-actions">
      <Button appearance="subtle" aria-label="重新读取设备配置" icon={<ArrowSync20Regular />} disabled={!enabled || !profile} onClick={() => { setDraft(JSON.parse(serialized)); read(); }}>重新读取</Button>
      <Button appearance="primary" aria-label="保存监控灯效到设备" icon={<Save20Regular />} disabled={!enabled || !supported || !draft || !dirty || conflict} onClick={() => { if (draft) save(draft); }}>保存到设备</Button>
    </div>
    {demo && <p className="module-note">演示模式仅保存在模拟设备内，不代表断电持久化。</p>}
    {conflict && <p role="alert" className="conflict-notice">设备上的灯效已变，请点「重新读取」后再编辑。</p>}
    {draft && light ? <div className="monitor-layout"><section className="profile-list" aria-label="选择监控状态"><div className="section-head"><h2>任务状态</h2><span className="pill">{dirty ? '有未保存修改' : '5 种状态'}</span></div>
      {monitorStates.map(([key, label]) => <Button key={key} appearance="subtle" className={`profile-choice ${selected === key ? 'selected' : ''}`}
        aria-pressed={selected === key} aria-label={`编辑${label}`} onClick={() => setSelected(key)}>
        <span className="profile-dot" style={{ background: lightSwatch(draft.profiles[key]) }} /><span><strong>{label}</strong><small>{effectLabels[draft.profiles[key].effect]} · {brightnessText(draft.profiles[key].brightness, brightnessLimit)}</small></span><ChevronRight16Regular /></Button>)}

    </section><Card title={title} caption={description} className="profile-editor">
      <ColorField label={`${title}颜色`} value={lightColor(light)} rainbow={light.effect === 'rainbow'} disabled={!editable} onChange={color => {
        update(rgbChannels(color));
      }} />
      <LightStrip color={lightColor(light)} effect={light.effect} brightness={previewBrightness} /><p className="module-note">{previewBrightness < light.brightness ? '原亮度高于设备上限。只有调整亮度后保存，才会改掉原值。' : "灯效预览，保存后生效。"}{light.effect === 'rainbow' ? '彩虹会自动变色。' : ''}</p>
      <h3>灯光效果</h3><EffectPicker value={light.effect} disabled={!editable} onChange={effect => update({ effect })} />
      <SettingRow title="亮度" description={percent}><Slider aria-label={`${title}亮度`} input={{ "aria-valuetext": percent }} min={0} max={maximum} value={previewBrightness} disabled={!editable || maximum === 0} onChange={(_, data) => update({ brightness: data.value })} /></SettingRow>
      <p className="note">保存时会一起更新 5 种灯效。断开监控后，灯会自动熄灭。</p>
    </Card></div> : <div className="empty-state monitor-empty"><h2>{!connected ? '请先连接设备。' : !supported ? '当前固件不支持保存监控灯效，请升级固件。' : '正在读取监控灯效…'}</h2><p>5 种状态可以分别设置，重启后仍保留。</p></div>}
  </div>;
}
