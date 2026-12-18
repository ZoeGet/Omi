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
export type RequestBody = Settings | Light | MonitorProfile | { address: string; code?: string; previous?: string }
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
export type Reply = { ok: boolean; result?: unknown; error?: string; events: WorkerEvent[] };
export type State = {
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
export const errorText = (error: string) => errors[error] ?? `操作失败：${error}`;
const commands: Record<string, string> = { local: '已切回本地灯光', monitor: '已开启 Codex 监控', light: '灯光已更新', 'monitor-profile': '监控灯效已保存', 'monitor-profile-read': '已重新读取监控灯效' };

export function log(state: State, text: string): State {
  return { ...state, notice: text, logs: [...state.logs, `${new Date().toLocaleTimeString()}  ${text}`].slice(-200) };
}

export function backendUnavailable(state: State, error: unknown): State {
  return log({ ...state, ready: false, connected: false, reconnecting: false, busy: false,
    snapshot: {}, samples: [], lightResult: state.lightResult === 'pending' ? 'failed' : undefined }, String(error));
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
        //  断线后丢弃迟到的状态，等待下一次握手 / Ignore late snapshots until the next connection
        if (!state.connected) break;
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
        if (!state.connected) break;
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
        if (!state.connected) break;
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
