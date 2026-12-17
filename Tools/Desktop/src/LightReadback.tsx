import { brightnessText } from './brightness';
import type { LightOutput, Snapshot } from './backend';
import { lightColor, lightSwatch, monitorStates } from './MonitorLights';
import { effectLabels } from './Surface';

const reasons: Record<Exclude<LightOutput['reason'], 'active'>, string> = {
  boot: '开机默认关闭', manual: '手动关闭', profile: '监控规则关闭', disconnect: '监控断联关灯',
  'zero-brightness': '亮度为零', black: '颜色经限亮后为黑色', timeout: '10 分钟保护已自动关灯',
};

export function countdown(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

export function LightReadback({ snapshot, compact }: { compact?: boolean; snapshot: Partial<Snapshot> }) {
  const output = snapshot.state && snapshot.lightOutput;
  const pending = snapshot.state === null ? '等待设备恢复通信' : snapshot.lightOutputSupported === false
    ? '当前固件不支持灯光回读' : '等待设备回传灯光状态…';
  if (!output) return <section className="light-readback"><strong>设备输出</strong><span>{pending}</span></section>;
  const transport = output.source === 'none' ? '' : output.source === 'usb' ? 'USB · ' : 'Wi-Fi · ';
  const status = monitorStates.find(([key]) => key === output.status)?.[1];
  const owner = output.owner === 'local' ? '本地灯光' : output.owner === 'off' ? '监控已断开' : `Codex 监控 · ${status}`;
  return <section className="light-readback" aria-label="设备灯光回读">
    <strong>设备输出</strong>
    {snapshot.lightOutputAt != null && <time title="电脑收到设备心跳的时间">心跳 {new Date(snapshot.lightOutputAt).toLocaleTimeString('zh-CN', { hour12: false })}</time>}
    <span>{transport}{owner}</span>
    {output.reason === 'active' ? <>
      <strong><i style={{ background: lightSwatch(output) }} />{effectLabels[output.effect]} · {output.effect === 'rainbow' ? '自动变色' : lightColor(output)}</strong>
      <span>亮度 {brightnessText(output.brightness, snapshot.brightnessLimit)}</span>
    </> : <strong>{reasons[output.reason]}</strong>}
    {!compact && snapshot.firmware !== 'omi' && output.remainingSeconds > 0 && <span className="light-countdown">保护剩余 {countdown(output.remainingSeconds)}</span>}
    {output.reason === 'timeout' && <span>如需重新点亮，请在本地模式先应用“关闭灯光”，再应用灯效。</span>}
  </section>;
}
