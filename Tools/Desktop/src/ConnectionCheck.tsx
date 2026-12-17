import { useEffect, useState } from 'react';
import { Button } from '@fluentui/react-components';
import { Card, type Device } from './Surface';

type SetupCheck = { state: string; installed?: boolean; hookReceived?: boolean; message: string };
const sourceHints: Record<string, string> = {
  'observation-expired': '任务状态已过期，请让 Codex 再执行一次操作。',
  'delivery-budget-exhausted': '这条状态送达得太晚，请让 Codex 再执行一次操作。',
  'event-binding-unconfirmed': '已收到通知，还没确认来自哪个 Codex 程序。',
  'process-binding-missing': '请在「Codex 接入」检查已选程序，再让 Codex 列出项目文件。',
  'invalid-process-bindings': '无法识别已选的 Codex，请到设置里修复监控。',
  'bound-process-unconfirmed': '请确认已选的 Codex 程序仍在运行。',
  'source-lock-unavailable': '暂时无法读取任务状态，请稍后重新检查。',
  'source-unavailable': '读不到任务状态，请检查「状态来源」里的路径和监控组件。',
  'source-or-capacity-invalid': '任务来源格式或会话数量超出设备支持范围。',
};

export function ConnectionCheck({ device, navigate }: { device: Device; navigate?: (page: string) => void }) {
  const [setup, setSetup] = useState<SetupCheck>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  async function refresh() {
    setChecking(true); setError(''); setSetup(undefined);
    try {
      const reply = await device.request('monitor-setup-status');
      const value = reply.result as SetupCheck | undefined;
      if (!reply.ok || !value || typeof value.state !== 'string') throw new Error('无法读取监控配置，请重试。');
      setSetup(value);
    } catch { setError('未能检查监控，请点「重新检查」。'); }
    finally { setChecking(false); }
  }
  useEffect(() => { if (device.ready && !device.demo) void refresh(); }, [device.ready, device.demo]);
  const installed = setup?.installed ?? ['ready', 'awaiting-event', 'awaiting-binding'].includes(setup?.state ?? '');
  const received = setup?.hookReceived ?? ['ready', 'awaiting-binding'].includes(setup?.state ?? '');
  const source = device.snapshot.monitorSource?.state;
  const sourceHint = device.snapshot.monitorSource?.reasons.map(reason => sourceHints[reason]).find(Boolean);
  const data = !device.connected ? '等待连接设备' : !device.snapshot.monitorRequested ? '未开启'
    : source === 'valid' ? '正常' : '暂时无法读取';
  const rows = [
    ['设备连接', device.connected ? `${device.transport === 'wifi' ? 'Wi-Fi' : 'USB'} 已连接` : '尚未连接', device.connected ? '' : '请先到「设备概览」连接设备。'],
    ['监控组件', checking ? '检测中' : !setup ? '尚未确认' : installed ? '已安装' : '需要配置或修复', setup?.state === 'ready' ? '' : setup?.message || error],
    ['Hook 事件', !setup ? '尚未确认' : received ? '已收到' : '还没收到状态更新', !setup || !installed ? ''
      : received ? '任务开始、等待确认或结束时，Codex 会通知 Omi。'
      : '请在 Codex 中检查并信任 Omi Hook，再运行一次任务。'],
    ['任务监控', data, !device.connected ? '' : !device.snapshot.monitorRequested ? '在「设备概览」切换到「Codex 监控」。'
      : source === 'valid' ? device.snapshot.taskScreenSupported ? '短按 Function 可切换到任务页。' : '无法确认是否支持任务页，监控灯效仍可用。'
      : !installed ? '先安装或修复监控组件' : !received ? '等待 Codex 的新事件'
      : setup?.state === 'awaiting-binding' ? '还没确认是哪个 Codex 程序。请让它列出项目文件，再点「重新检查」。'
      : sourceHint ?? '请到「设置」检查 Codex 接入和状态来源。'],
  ];
  return <Card title="连接与监控" caption={device.demo ? '演示模式不检测本机真实 Hook' : undefined}>
    <ol className="connection-check">{rows.map(([title, state, hint]) => <li key={title}><div><strong>{title}</strong><span>{state}</span></div>{hint && <p>{hint}</p>}</li>)}</ol>
    <div className="button-row connection-check-actions">
      {navigate && <Button disabled={device.busy} onClick={() => navigate('hooks')}>监控设置</Button>}
      <Button appearance="primary" disabled={!device.ready || device.demo || checking || device.busy} onClick={() => void refresh()}>重新检查</Button></div>
  </Card>;
}
