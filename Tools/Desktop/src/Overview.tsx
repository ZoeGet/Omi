import { brightnessCeiling, brightnessText } from './brightness';
import { useEffect, useState } from 'react';
import { Button, Tab, TabList } from '@fluentui/react-components';
import { Info16Regular, ArrowRight20Regular, ArrowSync20Regular, ChevronDown16Regular, LinkAdd20Regular, UsbPlug20Regular, Pulse20Regular,
  Lightbulb20Regular, Wifi120Regular } from '@fluentui/react-icons';
import { effectLabels } from './Surface';
import { lightSwatch, lightDescription } from './MonitorLights';
import { countdown, LightReadback } from './LightReadback';
import { DevicePreview } from './DevicePreview';
import { QuickLights, type QuickProps } from './QuickLights';

import { Sessions, Activity, Latency } from './Activity';

export function Overview(props: QuickProps) {
  const { device, navigate, light } = props;
  const { connected, busy, snapshot, settings } = device;
  const monitoring = Boolean(snapshot.monitorRequested);
  const confirmed = snapshot.state;
  const output = connected && confirmed && snapshot.lightOutput;
  const local = connected && !monitoring && confirmed?.mode === 'local';
  const active = device.ready && connected && !busy;
  const monitorReady = snapshot.monitorLights && snapshot.monitorGreenOff;
  const monitorConnected = monitoring && confirmed?.monitorOutput === 'connected';

  const saved = snapshot.monitorProfile?.profiles;
  const profile = saved?.[confirmed?.displayStatus ?? 'unknown'];
  const monitorBrightness = Math.min(profile?.brightness ?? 16, brightnessCeiling(snapshot.brightnessLimit));
  const canConfigure = device.ready && !connected && !busy;
  const [connectionType, setConnectionType] = useState<'usb' | 'wifi'>(device.transport ?? 'usb');
  const [wirelessDevices, setWirelessDevices] = useState<{ address: string; confirmed: boolean; pendingRepair?: boolean }[]>([]);
  const [wirelessAddress, setWirelessAddress] = useState('');
  const [wirelessLoading, setWirelessLoading] = useState(false);
  const [wirelessError, setWirelessError] = useState('');
  const [wirelessRefresh, setWirelessRefresh] = useState(0);
  useEffect(() => {
    if (device.transport) setConnectionType(device.transport);
  }, [device.transport]);
  useEffect(() => {
    if (connectionType !== 'wifi' || !device.ready || connected || busy || device.demo) return;
    let cancelled = false;
    setWirelessLoading(true); setWirelessError('');
    device.request('paired-devices').then(reply => {
      if (cancelled) return;
      if (!reply.ok || !Array.isArray(reply.result)) throw new Error(reply.error ?? '无法读取已保存设备');
      const devices = reply.result as typeof wirelessDevices;
      setWirelessDevices(devices);
      const available = devices.filter(item => item.confirmed && !item.pendingRepair);
      setWirelessAddress(current => available.some(item => item.address === (current || device.endpoint)) ? current || device.endpoint! : available.length === 1 ? available[0].address : '');
    }).catch(error => {
      if (!cancelled) {
        setWirelessDevices([]);
        setWirelessAddress('');
        setWirelessError(error instanceof Error ? error.message : String(error));
      }
    }).finally(() => { if (!cancelled) setWirelessLoading(false); });
    return () => { cancelled = true; };
  }, [connectionType, device.ready, connected, busy, device.demo, device.request, device.endpoint, wirelessRefresh]);
  const wifi = connectionType === 'wifi';
  const port = device.ports.find(item => item.device === settings.port);
  const wirelessPrompt = wirelessLoading ? '正在读取设备…' : wirelessError ? '读取失败，请刷新'
    : wirelessDevices.length ? '请选择无线设备' : '尚无已保存设备';
  const portPrompt = device.ports.length ? '请选择串口' : '未找到串口';
  const target = wifi ? (!wirelessLoading && wirelessAddress) || wirelessPrompt : port?.device || portPrompt;
  const refreshLabel = wifi ? '刷新无线设备' : '刷新串口';
  const canConnect = canConfigure && settings.root && settings.bindings && (wifi
    ? !wirelessLoading && wirelessDevices.some(item => item.address === wirelessAddress && item.confirmed && !item.pendingRepair)
    : Boolean(port));
  const defaults: Record<string, { title: string; color: string; note: string }> = {
    idle: { title: '无任务 / 完成', color: '#20a66a', note: '绿色扩散灯' },
    working: { title: '运行中', color: '#e45d64', note: '红色扩散灯' },
    waitingApproval: { title: '等待操作', color: '#dba32c', note: '审批或回复 · 黄色扩散灯' },
    unknown: { title: '来源异常', color: '#20a66a', note: '绿色扩散灯 · 状态仍为未知' },
    offline: { title: '会话离线', color: '#20a66a', note: '绿色扩散灯' },
  };
  const display = device.reconnecting ? { title: '正在重连', color: '#dba32c', note: device.notice }
    : !connected ? { title: device.connectionError ? '需要手动连接' : '等待连接', color: '#8a8a8a', note: device.connectionError ?? '连接设备后显示实际状态' }
    : !confirmed || monitoring && !monitorConnected ? { title: '连接中断', color: '#8a8a8a', note: '设备检测到断联后关灯，等待重新连接' }
    : !monitoring ? { title: '本地灯光', color: '#3987c6', note: '在灯光与灯效页手动设置' }
    : (() => { const base = defaults[confirmed.displayStatus] ?? defaults.unknown;
      return profile ? { ...base, color: lightSwatch(profile), note: lightDescription(profile, snapshot.brightnessLimit) } : base; })();

  const tabs = <TabList aria-label="连接方式" selectedValue={connectionType}
          onTabSelect={(_, data) => setConnectionType(data.value as 'usb' | 'wifi')}>
          <Tab value="usb" aria-selected={connectionType === 'usb'} disabled={!canConfigure}>USB</Tab><Tab value="wifi" aria-selected={connectionType === 'wifi'} disabled={!canConfigure || device.demo}>Wi-Fi</Tab></TabList>;
  const outputLabel = output ? output.effect === 'off' ? '灯光已关闭' : `${effectLabels[output.effect]} · ${brightnessText(output.brightness, snapshot.brightnessLimit)}` : '暂无回读';
  return <div className="overview">
    <div className="page-heading"><h1>设备概览</h1><div className="button-row">
      {connected && <details className="info-pop"><summary>设备信息 <Info16Regular /></summary>
        <div className="transport-info">{tabs}<h3>{device.transport === 'wifi' ? '可信无线连接' : 'USB 连接'}</h3>
          <p>{device.endpoint}</p><p>通信超时 {snapshot.diagnostics?.replyTimeouts ?? 0} 次</p>
          <LightReadback compact snapshot={snapshot} />
          {!snapshot.lightOutputSupported && !monitoring && <p className="muted">编辑预览 · {light.effect === 'rainbow' ? '彩虹' : light.color} · 亮度 {brightnessText(light.brightness, snapshot.brightnessLimit)}</p>}
        </div></details>}
      {connected || device.reconnecting ?
        <Button appearance="primary" disabled={!device.reconnecting && busy} onClick={() => void device.send('disconnect')}>{device.reconnecting ? '取消重连' : '断开连接'}</Button>
        : <Button appearance="subtle" onClick={()=>navigate('pairing')}>管理无线配对</Button>}
    </div></div>
    <div className="overview-grid">
    <section className="overview-device" aria-label="设备连接">
      <div className="section-head"><h2>Omi</h2>
        <span className={connected ? 'pill live' : 'pill'}>{device.demo ? '演示模式' : device.reconnecting ? '正在重连' : connected ? '已连接' : '未连接'}</span>
      </div>
      <DevicePreview device={device} status={display.title}
        preview={connected && !snapshot.lightOutputSupported && confirmed && (!monitoring || monitorConnected)
          ? monitoring ? { effect: profile?.effect ?? 'centerExpand', color: display.color, brightness: monitorBrightness } : light
          : undefined} />
      {!connected ? <div className="connect-strip">
        <div className="connection-dock" role="group" aria-label="设备连接方式">
          <div className="dock-picker" title={wifi ? target : port?.description || portPrompt}>
            {wifi ? <Wifi120Regular /> : <UsbPlug20Regular />}
            <strong aria-hidden="true">{wifi ? 'Wi-Fi' : 'USB'} · {target}</strong>
            <ChevronDown16Regular />
            {wifi ? <select value={wirelessAddress} disabled={!canConfigure || wirelessLoading} aria-label="已配对的无线设备"
              onChange={event => setWirelessAddress(event.currentTarget.value)}>
              <option value="">{wirelessPrompt}</option>
              {wirelessDevices.map(item => <option key={item.address} value={item.address} disabled={!item.confirmed || item.pendingRepair}>
                {item.address}{!item.confirmed || item.pendingRepair ? ' · 待验证' : ''}</option>)}
            </select> : <select value={port?.device ?? ''} disabled={!canConfigure} aria-label="USB 串口"
              onChange={event => device.settingsChanged({ port: event.currentTarget.value })}>
              <option value="">{portPrompt}</option>
              {device.ports.map(item => <option key={item.device} value={item.device}>{item.device} · {item.description}</option>)}
            </select>}
          </div>
          <button className="dock-icon" title={refreshLabel} aria-label={refreshLabel} disabled={!canConfigure || (wifi && wirelessLoading)}
            onClick={() => wifi ? setWirelessRefresh(value => value + 1) : void device.refresh()}><ArrowSync20Regular /></button>
          {wifi && <button className="dock-icon" title="配对与设备管理" aria-label="配对与设备管理" disabled={busy}
            onClick={() => navigate('pairing')}><LinkAdd20Regular />{!wirelessLoading && !wirelessDevices.length && '配对'}</button>}
          <span className="dock-divider" />
          <button className="dock-switch" disabled={!canConfigure || device.demo} onClick={() => setConnectionType(wifi ? 'usb' : 'wifi')}>
            {wifi ? <UsbPlug20Regular /> : <Wifi120Regular />}切换到 {wifi ? 'USB' : 'Wi-Fi'}</button>
          <button className="dock-connect" disabled={!canConnect}
            onClick={() => void device.send(wifi ? 'connect-wireless' : 'connect', wifi ? { ...settings, port: wirelessAddress } : settings)}>
            连接设备<ArrowRight20Regular /></button>
        </div>
        {wifi && wirelessError && <p role="alert" className="module-note">{wirelessError}</p>}
      </div> : <>
        <div className="device-meta">
          <div>固件版本<b>{snapshot.firmware ? `${snapshot.firmware}${snapshot.firmwareVersion ? '·v' + snapshot.firmwareVersion : ''}` : '未上报'}</b></div>
          <div>当前灯效<b>{outputLabel}</b></div>
          <div>上次更新<b>{output && snapshot.lightOutputAt ? new Date(snapshot.lightOutputAt).toLocaleTimeString('zh-CN',{hour12:false}) : '—'}</b></div>
        </div>
        {snapshot.firmware !== 'omi' && output && output.remainingSeconds > 0 && <div className="timer-hint">自动关灯倒计时 {countdown(output.remainingSeconds)}</div>}
        {output && output.reason === 'timeout' && <p className="timer-hint">已定时关灯。请到「灯光与灯效」先应用「关闭灯光」，再选灯效。</p>}
      </>}
    </section>
    <section className="quick-mode">
        <div className="section-head"><h2>控制模式</h2></div>
        <div className="mode-segments">{(['local', 'monitor'] as const).map(key => {
          const isLocal = key === 'local';
          const label = isLocal ? '本地灯光' : 'Codex 监控';
          return <label key={key}><input type="checkbox" role="switch" aria-label={label}
            checked={isLocal ? local : monitorConnected} disabled={!active || (!isLocal && !monitorReady)}
            onChange={() => void device.send(key)} /><span>{isLocal ? <Lightbulb20Regular /> : <Pulse20Regular />}{label}</span></label>;
        })}</div>
        {connected && !monitorReady && <p className="module-note">请升级固件后再设置监控灯效。</p>}
        {monitoring ? <Sessions device={device} status={display.title} /> :
          <>{connected && (!confirmed || !local) && <p className="module-note" role="status">{display.title}</p>}<QuickLights {...props} /></>}
    </section>
    </div>
    <div className="overview-grid activity-grid">
      <Activity device={device} more={()=>navigate('diagnostics')}/>
      <Latency device={device} more={()=>navigate('diagnostics')}/>
    </div>
  </div>;
}
