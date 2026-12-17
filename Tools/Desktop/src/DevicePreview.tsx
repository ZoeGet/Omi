import { brightnessText } from './brightness';
import { useEffect, useState } from 'react';
import { LightStrip, type Device } from './Surface';
import type { LightDraft } from './LocalLights';
import { lightColor } from './MonitorLights';

const pad = (n: number) => String(n).padStart(2, '0');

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
  const date = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())} 周${'日一二三四五六'[now.getDay()]}`;
  const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const connection = device.demo ? '演示模式' : live ? device.transport === 'wifi' ? 'Wi-Fi' : 'USB' : '';
  const light = draft ?? (live ? snapshot.lightOutput : null);
  const level = light ? brightnessText(light.effect === 'off' ? 0 : light.brightness, snapshot.brightnessLimit) : '';
  const detail = monitoring ? `每周限额·剩余 ${quota?.remaining ?? '--'}%`
    : [draft ? '预览亮度' : status, level].filter(Boolean).join(' ');
  const link = monitoring ? [connection, status].filter(Boolean).join(' · ')
    : live && !device.demo ? `${connection} 已连接` : connection;
  return <svg className="lcd-face" viewBox="0 0 428 142" preserveAspectRatio="none"
    role="img" aria-label={`橘子设备示意图，电脑时间 ${date} ${time}，${link} ${detail}`}>
    <text x="105" y="28" fontSize="16">{date}</text>
    <text x="110" y="99" className="lcd-time">{time}</text>
    <text x="106" y="128" fontSize="18" className="lcd-status">{detail}</text>
    <text x="405" y="22" fontSize="16" textAnchor="end">{link}</text>
  </svg>;
}

export function DevicePreview({ device, status, preview, editing }: { device: Device; status: string; preview?: LightDraft; editing?: boolean }) {
  const { connected, snapshot } = device;
  const output = !editing && connected && snapshot.state && snapshot.lightOutput;
  return <div className="omi-scene">
    <div className="omi-model">
      {output ? <LightStrip diffuse color={lightColor(output)} effect={output.effect} brightness={output.brightness} />
        : preview ? <LightStrip diffuse {...preview} /> : <LightStrip diffuse color="#ffffff" off />}
      <div className="omi-lcd"><ClockFace device={device} status={status} draft={editing ? preview : undefined} /></div>
    </div>
  </div>;
}
