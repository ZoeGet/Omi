import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';

export type Light = { effect: string; red: number; green: number; blue: number; brightness: number };
export type LightOutput = Light & {
  owner: 'local' | 'monitor' | 'off'; source: 'usb' | 'wifi' | 'none'; status: string;
  reason: 'active' | 'boot' | 'manual' | 'profile' | 'disconnect' | 'zero-brightness' | 'black' | 'timeout';
  remainingSeconds: number;
};
export type Port = { device: string; description: string };
export type Settings = { port: string; root: string; bindings: string };
export type MonitorProfile = { revision: number; profiles: Record<string, Light> };
export type MonitorUpdate = { state: string; message: string };
type RequestBody = Settings | Light | MonitorProfile | { address: string; code?: string; previous?: string }
  | { address: string; version: string; confirmed: true } | { images: string[] } | null;
export type Snapshot = {
  firmware?: 'omi' | 'omi-debug' | null;
  firmwareVersion?: string | null;
  weeklyQuotaSupported?: boolean; weeklyQuota?: { remaining: number; resetsAt: number | null } | null;
  lightOutputSupported?: boolean; lightOutput?: LightOutput | null; lightOutputAt?: number | null;
  activeSessions?: { title: string; status: 'working' | 'waitingApproval'; updatedAt: string | null }[];
  monitorSource?: { state: string; reasons: string[] }; taskScreenSupported?: boolean;
  state: { mode: string; displayStatus: string; monitorOutput?: string; leaseActive: boolean } | null;
  monitorRequested: boolean; monitorLights: boolean; monitorGreenOff: boolean; operations: string[];
  monitorProfile?: MonitorProfile | null;
  brightnessLimit?: number | null;
  localPreset?: Light | null; lastLight: Light | null; diagnostics: Record<string, number>; health: Record<string, unknown>;
};
export type WorkerEvent = Partial<Snapshot> & {
  kind: string; port?: string; ok?: boolean; command?: string; error?: string;
  releaseConfirmed?: boolean; monitorOff?: boolean;
  transport?: 'usb' | 'wifi';
  attempt?: number; delay?: number;
  pairingState?: string;
  update?: MonitorUpdate | null;
};
type Reply = { ok: boolean; result?: unknown; error?: string; events: WorkerEvent[] };
type State = {
  connectionId?: number; ready: boolean; connected: boolean; busy: boolean; demo: boolean;
  samples?: { at: number; ms: number; status: number; other: number }[];
  ports: Port[]; settings: Settings; snapshot: Partial<Snapshot>; notice: string; logs: string[];
  transport?: 'usb' | 'wifi'; endpoint?: string;
  reconnecting?: boolean; connectionError?: string; lightResult?: 'pending' | 'failed' | 'confirmed';
  pairingInspection?: { address: string; state: string };
  monitorUpdate?: MonitorUpdate | null;
};
export const pairingStatusText: Record<string, string> = {
  new: '输入 Omi 屏幕上的六位配对码。',
  'paired-here': '已配对，点「无线连接」即可。',
  pending: '上次配对还没确认。请先点「验证连接」。',
  'repair-required': '这台电脑无法使用原配对。要继续，请点「重新配对」。',
  'identity-changed': '这个 IP 对应的设备变了。请核对 Omi 屏幕上的地址，原配对已保留。',
  unknown: '没查到配对状态。请核对 IP 和网络，确认其他电脑未连接，再试一次。',
};
const errors: Record<string, string> = {
  'device-reopened-reconnect-required': '连接已中断，需要重新连接。',
  'invalid-light-output': '无法读取当前灯效，已清除上次的显示。',
  'missing-light-output': '设备没有返回灯光状态，等待重连。',
  'monitor-profile-not-supported': '当前固件不支持保存监控灯效，请升级固件。',
  'monitor-profile-conflict': '设备上的灯效已变，请点「重新读取」后再编辑。',
  'monitor-profile-save-failed': '设备写入失败。请重新读取，检查灯效是否保存。',
  'monitor-profile-revision-exhausted': '设备配置版本已用尽，请联系维护者。',
  'monitor-mode-active': '请先切回「本地灯光」。',
  'voice-active': '设备正在响应语音，请稍后再应用灯光。',
  'usb-priority': 'USB 连接优先，请先断开 USB 控制再通过无线调灯。',
  'wireless-pairing-required': '请先在无线配对页保存此设备。',
  'wireless-authentication-failed': '无法确认设备身份。如果换了网络，请到「无线配对」点「重新查找」。',
  'wireless-disconnected': '无线连接已断开，正在等待重连。',
  'wireless-unavailable': '暂时连不上 Omi，请检查网络。',
  'reconnect-exhausted': '重连失败。请确认 Omi 已开机，检查数据线或网络，再手动连接。',
  'connection-interrupted': '连接中断，修改没有发出。请在重连后重新应用。',
  'wireless-send-failed': '无线发送失败，请检查设备网络。',
  'wireless-receive-failed': '无线接收失败，请检查设备网络。',
  'device-not-ready': '设备正忙，请稍后重试。',
  'port-not-found': '串口已断开，请刷新后重新选择。',
  'light-command-not-supported': '当前固件未提供手动灯光控制。',
  'monitor-lights-not-supported': '当前固件未提供监控灯光能力。',
  'monitor-policy-not-supported': '当前固件不支持来源异常绿、断线关灯的规则。',
  'freshness-challenge-required': '当前固件不支持监控状态有效期校验。',
  'monitor-update-failed': '监控更新失败，正在尝试重连；设备按原有规则回退。',
  'local-mode-unconfirmed': '无法确认监控是否已关闭。请重试，或断开连接。',
};
const errorText = (error: string) => errors[error] ?? `操作失败：${error}`;
const commands: Record<string, string> = { local: '已切回本地灯光', monitor: '已开启 Codex 监控', light: '灯光已更新', 'monitor-profile': '监控灯效已保存', 'monitor-profile-read': '已重新读取监控灯效' };

function log(state: State, text: string): State {
  return { ...state, notice: text, logs: [...state.logs, `${new Date().toLocaleTimeString()}  ${text}`].slice(-200) };
}

export function applyEvents(state: State, events: WorkerEvent[]): State {
  for (const event of events) {
    switch (event.kind) {
      case 'monitor-setup':
        state = { ...state, monitorUpdate: event.update };
        if (event.update) state = log(state, event.update.message);
        break;
      case 'connected':
        state = log({ ...state, connected: true, connectionId: (state.connectionId ?? 0) + 1, busy: false, reconnecting: false, connectionError: undefined, lightResult: undefined,
          snapshot: {}, samples: [], transport: event.transport ?? 'usb', endpoint: event.port }, `已连接 ${event.port}`);
        break;
      case 'reconnecting':
        state = log({ ...state, connected: false, busy: true, reconnecting: true, snapshot: {}, samples: [], lightResult: undefined },
          `${event.delay} 秒后重连（${event.attempt}/5）`);
        break;
      case 'status':
        if (state.snapshot.monitorRequested && !event.monitorRequested && event.state?.mode === 'local') {
          if (state.notice !== commands.local) state = log(state, commands.local);
        }
        {
          const ms = event.diagnostics?.lastRoundTripMs;
          const samples = typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 && event.state
            ? [...(state.samples ?? []), { at: Date.now(), ms, status: event.diagnostics?.statusReplies ?? 0, other: event.diagnostics?.otherReplies ?? 0 }].slice(-60) : [];
          state = { ...state, snapshot: event, samples };
        }
        break;
      case 'command':
        state = log({ ...state, busy: false,
          lightResult: event.command === 'light' ? event.ok ? 'confirmed' : 'failed' : state.lightResult }, event.ok ? commands[event.command!] : errorText(event.error!));
        break;
      case 'pairing':
        if (event.command === 'inspect-wireless' || event.pairingState) {
          state = { ...state, pairingInspection: { address: event.port ?? '', state: event.pairingState ?? 'unknown' } };
        } else if (event.ok && ['pair', 're-pair', 'verify-wireless'].includes(event.command!)) {
          state = { ...state, pairingInspection: undefined };
        }
        state = log({ ...state, busy: false }, event.ok
          ? event.command === 'inspect-wireless' ? pairingStatusText[event.pairingState ?? 'unknown'] ?? pairingStatusText.unknown
            : event.command === 'pair' ? '无线配对已保存。'
            : event.command === 're-pair' ? '已重新配对，原配对已失效。'
            : ['find-wireless', 'relocate-wireless'].includes(event.command!) ? `设备地址已更新为 ${event.port}，无需重新配对。` : '无线设备身份验证通过。'
          : event.error!);
        break;
      case 'update-error':
        state = { ...state, samples: [], snapshot: { ...state.snapshot, activeSessions: [], state: null, lightOutput: null, lightOutputAt: null, weeklyQuota: null } };
        if (state.notice !== errorText(event.error!)) state = log(state, errorText(event.error!));
        break;
      case 'connection-error':
        state = log({ ...state, reconnecting: false, connectionError: errorText(event.error!) }, `${errorText(event.error!)} 请检查后手动连接。`);
        break;
      case 'disconnected':
        state = log({ ...state, connected: false, busy: false, reconnecting: false, snapshot: {}, samples: [], lightResult: undefined },
          state.connectionError ? state.notice : event.releaseConfirmed ? event.monitorOff ? '连接已断开，监控灯效已关闭' : '已断开连接'
            : '连接已断开，暂时无法确认设备是否已停止受控。');
        break;
    }
  }
  return state;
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
    const reply = await invoke<Reply>('request', { message: { action, body } });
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
        const reply = await invoke<Reply>('request', { message: { action: 'poll', body: null } });
        if (disposed) return;
        if (!reply.ok) throw new Error(reply.error);
        if (reply.events.length) setState(value => applyEvents(value, reply.events));
        //  回复后再安排下一轮，不堆积请求或干预窗口缩放 / Schedule after the reply without piling up requests or interfering with resize
        timer = setTimeout(poll, 100);
      } catch (error) {
        if (!disposed) setState(value => log({ ...value, ready: false, connected: false, busy: false, snapshot: {}, samples: [] }, String(error)));
      }
    }
    invoke<Reply>('request', { message: { action: 'init', body: null } }).then(reply => {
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
    catch (error) { setState(value => log({ ...value, busy: false, ready: false, snapshot: {}, samples: [],
      lightResult: action === 'light' ? 'failed' : value.lightResult }, String(error))); }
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
