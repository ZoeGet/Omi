import { brightnessCeiling, brightnessText, defaultBrightness, lightSwatch } from './lighting';
import { Button, Tab, TabList } from '@fluentui/react-components';
import { Info16Regular, Pulse20Regular, Lightbulb20Regular } from '@fluentui/react-icons';
import { ConnectionDock } from './ConnectionDock';
import { effectLabels } from './Surface';
import { countdown, LightReadback } from './LightReadback';
import { DevicePreview } from './DevicePreview';
import { QuickLights, type QuickProps } from './QuickLights';
import { Sessions, Activity, Latency } from './Activity';

const monitorDefaults: Record<string, { title: string; color: string }> = {
  idle: { title: '无任务 / 完成', color: '#20a66a' },
  working: { title: '运行中', color: '#e45d64' },
  waitingApproval: { title: '等待操作', color: '#dba32c' },
  unknown: { title: '来源异常', color: '#20a66a' },
  offline: { title: '会话离线', color: '#20a66a' },
};

export function Overview(props: QuickProps) {
  const { device, navigate, light } = props;
  const { connected, busy, snapshot } = device;
  const monitoring = Boolean(snapshot.monitorRequested);
  const confirmed = snapshot.state;
  const output = connected && confirmed && snapshot.lightOutput;
  const local = connected && !monitoring && confirmed?.mode === 'local';
  const active = device.ready && connected && !busy;
  const monitorReady = snapshot.monitorLights && snapshot.monitorGreenOff;
  const monitorConnected = monitoring && confirmed?.monitorOutput === 'connected';

  const profile = snapshot.monitorProfile?.profiles?.[confirmed?.displayStatus ?? 'unknown'];
  const monitorBrightness = Math.min(profile?.brightness ?? defaultBrightness, brightnessCeiling(snapshot.brightnessLimit));
  const fallback = monitorDefaults[confirmed?.displayStatus ?? 'unknown'] ?? monitorDefaults.unknown;
  const title = device.reconnecting ? '正在重连'
    : !connected ? device.connectionError ? '需要手动连接' : '等待连接'
    : !confirmed || monitoring && !monitorConnected ? '连接中断'
    : monitoring ? fallback.title : '本地灯光';

  const outputLabel = !output ? '暂无回读' : output.effect === 'off' ? '灯光已关闭'
    : `${effectLabels[output.effect]} · ${brightnessText(output.brightness, snapshot.brightnessLimit)}`;
  return <div className="overview">
    <div className="page-heading"><h1>设备概览</h1><div className="button-row">
      {connected && <details className="info-pop"><summary>设备信息 <Info16Regular /></summary>
        <div className="transport-info">
          <TabList aria-label="连接方式" selectedValue={device.transport ?? 'usb'}>
            <Tab value="usb" aria-selected={device.transport !== 'wifi'} disabled>USB</Tab>
            <Tab value="wifi" aria-selected={device.transport === 'wifi'} disabled>Wi-Fi</Tab>
          </TabList>
          <h3>{device.transport === 'wifi' ? '可信无线连接' : 'USB 连接'}</h3>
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
      <DevicePreview device={device} status={title}
        preview={connected && !snapshot.lightOutputSupported && confirmed && (!monitoring || monitorConnected)
          ? monitoring ? { effect: profile?.effect ?? 'centerExpand', color: profile ? lightSwatch(profile) : fallback.color, brightness: monitorBrightness } : light
          : undefined} />
      {!connected ? <ConnectionDock device={device} navigate={navigate} /> : <>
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
        {monitoring ? <Sessions device={device} status={title} /> :
          <>{connected && (!confirmed || !local) && <p className="module-note" role="status">{title}</p>}<QuickLights {...props} /></>}
    </section>
    </div>
    <div className="overview-grid activity-grid">
      <Activity device={device} more={()=>navigate('diagnostics')}/>
      <Latency device={device} more={()=>navigate('diagnostics')}/>
    </div>
  </div>;
}
