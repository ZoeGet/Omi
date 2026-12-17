import { brightnessText } from './brightness';
import { useEffect, useRef, useState } from 'react';
import { ArrowExpand20Regular, Dismiss20Regular } from '@fluentui/react-icons';
import { LightStrip, type Device } from './Surface';
import type { LightDraft } from './LocalLights';
import { lightColor } from './MonitorLights';

function ClockFace({ device, status, draft }: { device: Device; status: string; draft?: LightDraft }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { snapshot, connected } = device;
  const monitoring = !draft && connected && snapshot.monitorRequested;
  const live = connected && snapshot.state;
  const quota = live && snapshot.state?.monitorOutput === 'connected' ? snapshot.weeklyQuota : null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return <div className="lcd-face" role="img" aria-label="设备示意图，时钟采用电脑时间">
    <div className="lcd-line"><strong>Omi</strong>
      {device.demo ? '演示模式' : live ? device.transport === 'wifi' ? 'Wi-Fi 已连接' : 'USB 已连接' : '等待连接'}
    </div>
    <div className="lcd-body">
      <svg viewBox="0 0 66 60" aria-hidden="true">
        <rect width="66" height="60" rx="17" fill="#192532"/>
        <g fill="#52ebd4"><rect x="15" y="17" width="8" height="15" rx="4"/><rect x="43" y="17" width="8" height="15" rx="4"/></g>
        <path d="M28 40q5 6 10 0" fill="none" stroke="#52ebd4" strokeWidth="3" strokeLinecap="round"/>
      </svg>
      <div className="lcd-time"><strong>{pad(now.getHours())}:{pad(now.getMinutes())}</strong>
        {now.getFullYear()}/{pad(now.getMonth()+1)}/{pad(now.getDate())}</div>
      <div className="lcd-status">
        <span>{monitoring ? 'Codex 监控' : '控制状态'}</span><strong>{status}</strong>
        <span>{monitoring ? '每周限额·剩余' : draft ? '预览亮度' : '设备亮度'}</span>
        <strong>{monitoring ? (quota?.remaining ?? '--') + '%' : draft ? brightnessText(draft.effect === 'off' ? 0 : draft.brightness, snapshot.brightnessLimit) : live && snapshot.lightOutput ? brightnessText(snapshot.lightOutput.brightness, snapshot.brightnessLimit) : '—'}</strong>
      </div>
    </div>
  </div>;
}

export function DevicePreview({ device, status, preview, editing }: { device: Device; status: string; preview?: LightDraft; editing?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { connected, snapshot } = device;
  const output = !editing && connected && snapshot.state && snapshot.lightOutput;
  const model = <div className="omi-model">
    {output ? <LightStrip diffuse color={lightColor(output)} effect={output.effect} brightness={output.brightness} />
      : preview ? <LightStrip diffuse {...preview} /> : <LightStrip diffuse color="#ffffff" off />}
    <div className="omi-lcd"><ClockFace device={device} status={status} draft={editing ? preview : undefined} /></div>
  </div>;
  const [expanded, setExpanded] = useState(false);
  return <div className="omi-scene">
    <button className="zoom-model" aria-label="放大设备预览" onClick={() => { setExpanded(true); dialog.current?.showModal(); }}><ArrowExpand20Regular /></button>
    {!expanded && model}
    <dialog ref={dialog} className="model-dialog" aria-label="设备预览" onClose={() => setExpanded(false)}>
      <button className="zoom-model" aria-label="关闭预览" onClick={() => dialog.current?.close()}><Dismiss20Regular /></button>
      {expanded && model}
      <p>设备示意图使用电脑时间，{preview ? '灯带按编辑值或监控规则预览。' : '灯带根据设备回读模拟。'}</p>
    </dialog>
  </div>;
}
