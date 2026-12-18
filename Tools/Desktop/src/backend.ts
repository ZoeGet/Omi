import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { applyEvents, backendUnavailable, errorText, log, type Port, type Reply, type RequestBody, type Settings, type State } from './deviceEvents';

function invokeRequest(action: string, body: RequestBody = null) {
  return invoke<Reply>('request', { message: { action, body } });
}

type LastConnection = { port: string; transport: 'usb' | 'wifi'; enabled: boolean };
function lastConnection(): LastConnection | null {
  try {
    const saved = JSON.parse(localStorage.getItem('omi.lastConnection') ?? 'null');
    return saved && typeof saved.port === 'string' && saved.port && ['usb', 'wifi'].includes(saved.transport)
      && typeof saved.enabled === 'boolean' ? saved : null;
  } catch { return null; }
}
function rememberConnection(value: LastConnection) {
  try { localStorage.setItem('omi.lastConnection', JSON.stringify(value)); }
  catch {
    //  偏好保存失败不影响本次连接 / A failed preference write does not affect the current connection
  }
}

export function useDevice() {
  const native = isTauri();
  const manuallyDisconnected = useRef(false);
  const [state, setState] = useState<State>({ ready: false, connected: false, busy: false, demo: false,
    ports: [], settings: { port: '', root: '', bindings: '' }, snapshot: {}, samples: [], logs: [],
    notice: native ? '正在启动设备后台…' : '浏览器仅预览界面，请打开桌面程序连接设备。' });
  const report = useCallback((text: string) => setState(value => log(value, text)), []);
  const request = useCallback(async (action: string, body: RequestBody = null) => {
    const reply = await invokeRequest(action, body);
    if (action === 'forget-wireless' && reply.ok && body && 'address' in body) {
      const saved = lastConnection();
      if (saved?.transport === 'wifi' && saved.port === body.address) {
        try { localStorage.removeItem('omi.lastConnection'); }
        catch { rememberConnection({ ...saved, enabled: false }); }
      }
      setState(value => {
        const selected = value.transport === 'wifi' && value.endpoint === body.address;
        return log({ ...value, endpoint: selected ? undefined : value.endpoint,
          connectionError: selected ? undefined : value.connectionError,
          pairingInspection: value.pairingInspection?.address === body.address ? undefined : value.pairingInspection,
        }, '已从本机移除该设备的配对记录。');
      });
    }
    setState(value => applyEvents(reply.ok ? value : log({ ...value, busy: false,
      lightResult: action === 'light' ? 'failed' : value.lightResult }, errorText(reply.error!)), reply.events));
    return reply;
  }, []);

  useEffect(() => {
    if (!native) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const reply = await invokeRequest('poll');
        if (disposed) return;
        if (!reply.ok) throw new Error(reply.error);
        if (reply.events.length) setState(value => applyEvents(value, reply.events));
        //  回复后再安排下一轮，不堆积请求或干预窗口缩放 / Schedule after the reply without piling up requests or interfering with resize
        timer = setTimeout(poll, 100);
      } catch (error) {
        if (!disposed) setState(value => backendUnavailable(value, error));
      }
    }
    invokeRequest('init').then(reply => {
      if (disposed) return;
      if (!reply.ok) throw new Error(reply.error);
      const info = reply.result as { demo: boolean; root: string; bindings: string; ports: Port[] };
      const saved = info.demo ? null : lastConnection();
      setState(value => applyEvents({ ...value, ready: true, demo: info.demo, ports: info.ports,
        transport: saved?.transport, endpoint: saved?.port,
        settings: { root: info.root, bindings: info.bindings, port: saved?.transport === 'usb' ? saved.port : info.ports.length === 1 ? info.ports[0].device : '' },
        notice: info.demo ? '演示模式：仅操作模拟设备。' : '选择 USB 或 Wi-Fi，连接 Omi。' }, reply.events));
      if (saved?.enabled) {
        if (saved.transport === 'wifi' || info.ports.some(port => port.device === saved.port)) {
          setState(value => ({ ...value, busy: true, notice: '正在连接上次使用的设备…' }));
          void request(saved.transport === 'wifi' ? 'connect-wireless' : 'connect', { port: saved.port, root: info.root, bindings: info.bindings })
            .catch(error => setState(value => log({ ...value, busy: false }, String(error))));
        } else report('找不到上次的 USB 设备。请插好数据线，再点「连接设备」。');
      }
      void poll();
    }).catch(error => { if (!disposed) report(String(error)); });
    return () => { disposed = true; clearTimeout(timer); };
  }, [native, report, request]);

  useEffect(() => {
    if (state.connected && state.endpoint && state.transport && !state.demo && !manuallyDisconnected.current) {
      rememberConnection({ port: state.endpoint, transport: state.transport, enabled: true });
    }
  }, [state.connected, state.endpoint, state.transport, state.demo]);

  async function send(action: string, body: RequestBody = null) {
    if (!state.ready || state.busy && action !== 'disconnect') return;
    if (action === 'connect' || action === 'connect-wireless') manuallyDisconnected.current = false;
    if (action === 'disconnect' && !state.demo) {
      manuallyDisconnected.current = true;
      const saved = lastConnection();
      if (saved) rememberConnection({ ...saved, enabled: false });
    }
    setState(value => ({ ...value, busy: true,
      connectionError: action.startsWith('connect') || action === 'disconnect' ? undefined : value.connectionError,
      lightResult: action === 'light' ? 'pending' : value.lightResult,
      pairingInspection: action === 'inspect-wireless' ? undefined : value.pairingInspection }));
    try { await request(action, body); }
    catch (error) { setState(value => backendUnavailable(value, error)); }
  }
  async function refresh() {
    try {
      const reply = await request('ports');
      if (reply.ok) {
        const ports = reply.result as Port[];
        setState(value => ({ ...value, ports, settings: { ...value.settings,
          port: ports.some(port => port.device === value.settings.port) ? value.settings.port : ports.length === 1 ? ports[0].device : '' } }));
      }
    } catch (error) { report(String(error)); }
  }
  function settings(patch: Partial<Settings>) {
    setState(value => ({ ...value, settings: { ...value.settings, ...patch } }));
  }
  return { ...state, send, refresh, request, settingsChanged: settings, report };
}
