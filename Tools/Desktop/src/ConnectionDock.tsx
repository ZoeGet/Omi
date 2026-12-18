import { useEffect, useState } from 'react';
import { ArrowRight20Regular, ArrowSync20Regular, ChevronDown16Regular, LinkAdd20Regular,
  UsbPlug20Regular, Wifi120Regular } from '@fluentui/react-icons';
import type { PageProps } from './Surface';
import { useSavedDevices, verified } from './useSavedDevices';

export function ConnectionDock({ device, navigate }: PageProps) {
  const { settings, busy, ready, demo, endpoint } = device;
  const canConfigure = ready && !busy;
  const [transport, setTransport] = useState<'usb' | 'wifi'>();
  const [address, setAddress] = useState('');
  const wifi = (transport ?? device.transport) === 'wifi';
  const { saved, loading, error, refresh } = useSavedDevices(device, wifi && !demo);
  const devices = error ? [] : saved;
  useEffect(() => {
    if (error) return setAddress('');
    const available = saved.filter(verified);
    setAddress(current => available.find(item => item.address === (current || endpoint))?.address
      ?? (available.length === 1 ? available[0].address : ''));
  }, [saved, error, endpoint]);
  const port = device.ports.find(item => item.device === settings.port);
  const wirelessPrompt = loading ? '正在读取设备…' : error ? '读取失败，请刷新'
    : devices.length ? '请选择无线设备' : '尚无已保存设备';
  const portPrompt = device.ports.length ? '请选择串口' : '未找到串口';
  const target = wifi ? (!loading && address) || wirelessPrompt : port?.device || portPrompt;
  const refreshLabel = wifi ? '刷新无线设备' : '刷新串口';
  const canConnect = canConfigure && settings.root && settings.bindings && (wifi
    ? !loading && devices.some(item => item.address === address && verified(item)) : Boolean(port));
  return <div className="connect-strip">
    <div className="connection-dock" role="group" aria-label="设备连接方式">
      <div className="dock-picker" title={wifi ? target : port?.description || portPrompt}>
        {wifi ? <Wifi120Regular /> : <UsbPlug20Regular />}
        <strong aria-hidden="true">{wifi ? 'Wi-Fi' : 'USB'} · {target}</strong>
        <ChevronDown16Regular />
        {wifi ? <select value={address} disabled={!canConfigure || loading} aria-label="已配对的无线设备"
          onChange={event => setAddress(event.currentTarget.value)}>
          <option value="">{wirelessPrompt}</option>
          {devices.map(item => <option key={item.address} value={item.address} disabled={!verified(item)}>
            {item.address}{!verified(item) ? ' · 待验证' : ''}</option>)}
        </select> : <select value={port?.device ?? ''} disabled={!canConfigure} aria-label="USB 串口"
          onChange={event => device.settingsChanged({ port: event.currentTarget.value })}>
          <option value="">{portPrompt}</option>
          {device.ports.map(item => <option key={item.device} value={item.device}>{item.device} · {item.description}</option>)}
        </select>}
      </div>
      <button className="dock-icon" title={refreshLabel} aria-label={refreshLabel} disabled={!canConfigure || (wifi && loading)}
        onClick={() => wifi ? refresh() : void device.refresh()}><ArrowSync20Regular /></button>
      {wifi && <button className="dock-icon" title="配对与设备管理" aria-label="配对与设备管理" disabled={busy}
        onClick={() => navigate('pairing')}><LinkAdd20Regular />{!loading && !devices.length && '配对'}</button>}
      <span className="dock-divider" />
      <button className="dock-switch" disabled={!canConfigure || demo} onClick={() => setTransport(wifi ? 'usb' : 'wifi')}>
        {wifi ? <UsbPlug20Regular /> : <Wifi120Regular />}切换到 {wifi ? 'USB' : 'Wi-Fi'}</button>
      <button className="dock-connect" disabled={!canConnect}
        onClick={() => void device.send(wifi ? 'connect-wireless' : 'connect', wifi ? { ...settings, port: address } : settings)}>
        连接设备<ArrowRight20Regular /></button>
    </div>
    {wifi && error && <p role="alert" className="module-note">{error}</p>}
  </div>;
}
