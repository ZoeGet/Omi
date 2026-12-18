import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import App from '../../src/App';
import type { Snapshot, WorkerEvent } from '../../src/deviceEvents';

const bridge = vi.hoisted(() => ({ native: true, invoke: vi.fn(), events: [] as WorkerEvent[] }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => bridge.native,
  invoke: (command: string, args: unknown) => command === 'window_control'
    ? Promise.resolve({ closeBehavior: 'tray', trayAvailable: true }) : bridge.invoke(command, args) }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn() }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({
  setTheme: vi.fn().mockResolvedValue(undefined), isMaximized: vi.fn().mockResolvedValue(false),
}) }));
const local: Snapshot = { state: { mode: 'local', leaseActive: false, displayStatus: 'unknown', monitorOutput: 'local' },
  monitorRequested: false, monitorLights: true, monitorGreenOff: true, operations: ['light'], lastLight: null, diagnostics: {}, health: {} };
function status(value: Partial<Snapshot> = {}): WorkerEvent { return { kind: 'status', ...local, ...value }; }
function monitor(displayStatus = 'working'): WorkerEvent {
  return status({ monitorRequested: true, state: { mode: 'monitor', leaseActive: true, monitorOutput: 'connected', displayStatus } });
}
async function connect(snapshot = status()) {
  const user = userEvent.setup();
  await waitFor(() => expect((screen.getByRole('button', { name: '连接设备' }) as HTMLButtonElement).disabled).toBe(false));
  await user.click(screen.getByRole('button', { name: '连接设备' }));
  bridge.events.push({ kind: 'connected', port: 'COM17' }, snapshot);
  await waitFor(() => expect((screen.getByRole('button', { name: '断开连接' }) as HTMLButtonElement).disabled).toBe(false));
  return user;
}
beforeEach(() => {
  localStorage.clear();
  bridge.native = true;
  bridge.events = [];
  bridge.invoke.mockReset().mockImplementation(async (_command, { message }) => ({ ok: true,
    result: message.action === 'init' ? { demo: false, root: 'C:/state', bindings: 'C:/binding.json', ports: [{ device: 'COM17', description: 'Omi' }] }
      : message.action === 'monitor-setup-status' ? { state: 'not-installed', message: '尚未配置 Codex 监控', packaged: true, candidates: ['C:/Codex.exe'], home: 'C:/codex', root: 'C:/state' }
      : message.action === 'paired-devices' ? [] : null,
    events: message.action === 'inspect-wireless'
      ? [{ kind: 'pairing', command: 'inspect-wireless', ok: true, port: `wss://${message.body.address}:8443/pair`, pairingState: 'new' }, ...bridge.events.splice(0)]
      : bridge.events.splice(0) }));
});

describe('USB desktop', () => {
  it('shows and adjusts the startup rainbow without applying the saved effect on connect', async () => {
    render(<App />);
    const saved = { effect: 'sweep', red: 15, green: 80, blue: 200, brightness: 24 };
    await connect(status({ brightnessLimit: 32, localPreset: saved, lightOutputSupported: true,
      lightOutput: { owner: 'local', source: 'none', status: '', reason: 'active', effect: 'rainbow',
        red: 0, green: 0, blue: 0, brightness: 16, remainingSeconds: -1 } }));
    const slider = screen.getByRole('slider', { name: '灯光亮度' });
    expect(slider.getAttribute('aria-valuetext')).toBe('50%');
    expect(screen.getByRole('button', { name: '彩虹' }).getAttribute('aria-pressed')).toBe('true');
    const commands = () => bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light');
    expect(commands()).toHaveLength(0);
    fireEvent.change(slider, { target: { value: 12 } });
    await waitFor(() => expect(commands()).toHaveLength(1));
    expect(commands()[0][1].message.body).toEqual({ ...saved, effect: 'rainbow', brightness: 12 });
  });

  it('uses 50% offline, reads the saved local preset, and never sends it on reconnect', async () => {
    render(<App />);
    const slider = () => screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    expect(slider().getAttribute('aria-valuetext')).toBe('50%');
    const saved = { effect: 'breathe', red: 10, green: 11, blue: 12, brightness: 24 };
    const user = await connect(status({ brightnessLimit: 32, localPreset: saved }));
    expect(screen.getByRole('button', { name: '呼吸' }).getAttribute('aria-pressed')).toBe('true');
    expect(slider().getAttribute('aria-valuetext')).toBe('75%');
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    expect(screen.getByText('#0A0B0C')).toBeTruthy();
    fireEvent.change(slider(), { target: { value: 32 } });
    expect(slider().getAttribute('aria-valuetext')).toBe('100%');
    bridge.events.push({ ...monitor(), brightnessLimit: 32, localPreset: { ...saved, brightness: 5 }, weeklyQuotaSupported: true, weeklyQuota: { remaining: 80, resetsAt: null } });
    await screen.findByText('本周剩余 80%');
    expect(screen.getByText('Codex 每周限额')).toBeTruthy();
    expect(slider().value).toBe('32');
    bridge.events.push({ kind: 'connected', port: 'COM4' }, status({ brightnessLimit: 32, localPreset: { ...saved, effect: 'solid', brightness: 8 } }));
    await waitFor(() => expect(slider().value).toBe('8'));
    expect(screen.getByRole('button', { name: '常亮' }).getAttribute('aria-pressed')).toBe('true');
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'light')).toBe(false);
  });
  it('uses the same percentage for drafts, device readback and the model at a negotiated ceiling', async () => {
    render(<App />);
    const user = await connect(status({ brightnessLimit: 32, lightOutputSupported:true, lightOutput:{
      owner:'local', source:'usb', status:'', reason:'active', effect:'rainbow', red:0,green:0,blue:0,brightness:16,remainingSeconds:-1,
    } }));
    expect(screen.getByText('彩虹 · 50%')).toBeTruthy();
    expect(screen.getByRole('slider', {name:'灯光亮度'}).getAttribute('aria-valuetext')).toBe('50%');
    const preview = () => screen.getByRole('img', { name: /橘子设备示意图/ });
    expect(preview().getAttribute('aria-label')).toContain('本地灯光 50%');
    expect(screen.queryByRole('button', { name: '放大设备预览' })).toBeNull();
    await user.click(screen.getByRole('button', {name:'灯光与灯效'}));
    expect(screen.getByText('亮度 50%')).toBeTruthy();
    expect(preview().getAttribute('aria-label')).toContain('预览亮度 50%');
    expect(screen.queryByRole('button', { name: '放大设备预览' })).toBeNull();
    fireEvent.change(screen.getByRole('slider', { name: '灯光亮度' }), { target: { value: 32 } });
    expect(preview().getAttribute('aria-label')).toContain('预览亮度 100%');
    expect(document.body.textContent).not.toMatch(/\d+\s*\/\s*(255|32)/);
  });
  it('shows live session titles only during monitoring and keeps rule editing separate', async () => {
    render(<App />);
    const user = await connect({ ...monitor(), weeklyQuotaSupported: true, weeklyQuota: { remaining: 0, resetsAt: null }, activeSessions: [
      {title:'检查灯光', status:'working', updatedAt:null},
      {title:'更新页面', status:'waitingApproval', updatedAt:'2026-12-17T03:00:00Z'},
    ], diagnostics:{lastRoundTripMs:14} });
    expect(await screen.findByText('检查灯光')).toBeTruthy();
    expect(screen.getByRole('img', { name: /橘子设备示意图/ }).textContent).toContain('每周限额·剩余 0%');
    expect(screen.getByText('更新页面')).toBeTruthy();
    expect(screen.getByRole('img',{name:/最近往返时间/})).toBeTruthy();
    expect(screen.queryByText(/PCB[ _-]?\d+/i)).toBeNull();
    bridge.events.push(status());
    await waitFor(()=>expect(screen.queryByText('检查灯光')).toBeNull());
    await user.click(screen.getByRole('button',{name:'灯光与灯效'}));
    expect(screen.queryByText('监控灯光规则')).toBeNull();
    await user.click(screen.getByRole('button',{name:'监控灯效'}));
    expect(screen.queryByRole('switch',{name:'Codex 监控'})).toBeNull();
  });
  it('previews pointer drags locally and commits once on release, including outside the track', async () => {
    render(<App />);
    //  jsdom 26 缺少指针事件构造器 / Supply the pointer event constructor missing in jsdom 26
    if (!window.PointerEvent) {
      vi.stubGlobal('PointerEvent', class extends MouseEvent {
        pointerId: number;
        constructor(type: string, init: PointerEventInit) { super(type, init); this.pointerId = init.pointerId ?? 0; }
      });
      onTestFinished(() => { vi.unstubAllGlobals(); });
    }
    await connect(status({ brightnessLimit: 32, localPreset: { effect: 'sweep', red: 255, green: 0, blue: 0, brightness: 16 } }));
    const slider = screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    const commands = () => bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light');
    fireEvent.pointerDown(slider, { button: 0, pointerId: 1 });
    fireEvent.change(slider, { target: { value: '2' } });
    fireEvent.change(slider, { target: { value: '8' } });
    expect(slider.getAttribute('aria-valuetext')).toBe('25%');
    fireEvent.pointerCancel(window, { pointerId: 1 });
    expect(slider.value).toBe('16');
    fireEvent.pointerDown(slider, { button: 0, pointerId: 2 });
    fireEvent.change(slider, { target: { value: '19' } });
    fireEvent.change(slider, { target: { value: '27.8' } });
    expect(commands()).toHaveLength(0);
    fireEvent.pointerUp(window, { pointerId: 2 });
    expect(commands()).toHaveLength(1);
    expect(commands()[0][1].message.body).toEqual({ effect: 'sweep', red: 255, green: 0, blue: 0, brightness: 28 });
  });
  it('applies only the latest overview level, including zero and power on, while preserving the live effect', async () => {
    render(<App />);
    const preset = { effect: 'rainbow', red: 255, green: 255, blue: 255, brightness: 16 };
    const feedback = (value: number) => status({ brightnessLimit: 32, lightOutputSupported: true,
      localPreset: { ...preset, brightness: value }, lastLight: { ...preset, brightness: value },
      lightOutput: { ...preset, effect: value ? 'rainbow' : 'off', reason: value ? 'active' : 'zero-brightness',
        owner: 'local', source: 'usb', status: '', remainingSeconds: -1, brightness: value } });
    await connect(feedback(16));
    const slider = screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    const move = (value: number) => fireEvent.change(slider, { target: { value } });
    const commands = () => bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light').map(([, args]) => args.message.body);
    const ack = (value: number) => bridge.events.push({ kind: 'command', command: 'light', ok: true }, feedback(value));
    move(20);
    expect(slider.disabled).toBe(false);
    move(31); move(5); move(0);
    expect(slider.value).toBe('0');
    expect(commands()).toEqual([{ ...preset, brightness: 20 }]);
    ack(20);
    await waitFor(() => expect(commands()).toHaveLength(2));
    expect(commands()[1]).toEqual({ ...preset, brightness: 0 });
    ack(0);
    await waitFor(() => expect(screen.getByRole('switch', { name: '灯光开关' }).getAttribute('aria-checked')).toBe('false'));
    move(32);
    await waitFor(() => expect(commands()).toHaveLength(3));
    expect(commands()[2]).toEqual({ ...preset, brightness: 32 });
    ack(32);
    await waitFor(() => expect(slider.getAttribute('aria-valuetext')).toBe('100%'));
    await screen.findByText('彩虹 · 100%');
    expect(screen.queryByRole('button', {name:'应用灯光'})).toBeNull();
  });
  it('never sends queued brightness to a new device', async () => {
    render(<App />);
    await connect(status({ brightnessLimit: 32 }));
    const slider = screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: 20 } });
    fireEvent.change(slider, { target: { value: 30 } });
    bridge.events.push({ kind: 'reconnecting', attempt: 1, delay: 2 }, { kind: 'connected', port: 'COM4' }, status({ brightnessLimit: 16 }));
    await waitFor(() => expect((screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement).max).toBe('16'));
    expect(slider.isConnected).toBe(false);
    expect(bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light')).toHaveLength(1);
  });
  it('stages overview edits, applies explicitly and keeps readback authoritative', async () => {
    render(<App />);
    const output = { owner: 'local', source: 'usb', status: '', reason: 'boot',
      effect: 'off', brightness: 0, red: 0, green: 0, blue: 0, remainingSeconds: -1 } as const;
    const user = await connect(status({ brightnessLimit: 16, lightOutputSupported: true, lightOutput: output }));
    await user.click(screen.getByRole('button', { name: '呼吸' }));
    const slider = screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    expect(slider.max).toBe('16');
    fireEvent.change(slider, { target: { value: '9' } });
    expect(screen.getByLabelText('灯带预览：关闭')).toBeTruthy();
    const commands = () => bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light');
    expect(commands()).toHaveLength(1);
    const active = commands()[0][1].message.body;
    expect(active).toMatchObject({ effect: 'rainbow', brightness: 9 });
    bridge.events.push({ kind: 'command', command: 'light', ok: true }, status({ brightnessLimit: 16, lightOutputSupported: true,
      localPreset: active, lastLight: active, lightOutput: { ...output, effect: 'rainbow', reason: 'active', brightness: 9 } }));
    await user.click(await screen.findByRole('button', { name: '应用灯光' }));
    expect(commands()[1][1].message.body).toMatchObject({ effect: 'breathe', brightness: 9 });
    bridge.events.push({ kind: 'command', command: 'light', ok: true }, status({ brightnessLimit: 16, lightOutputSupported: true, lightOutput: { ...output, effect: 'breathe', reason: 'active', brightness: 9 } }));
    const power = screen.getByRole('switch', { name: '灯光开关' });
    await waitFor(() => {
      expect(power.getAttribute('aria-checked')).toBe('true');
      expect(power.hasAttribute('disabled')).toBe(false);
    });
    await user.click(power);
    expect(commands()[2][1].message.body.effect).toBe('off');
    bridge.events.push({ kind: 'command', command: 'light', ok: true }, monitor());
    await screen.findByRole('heading', { name: '当前会话' });
    expect(screen.queryByRole('switch', { name: '灯光开关' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    expect((screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement).value).toBe('9');
  });
  it('distinguishes zero weekly quota from unavailable and clears it on local mode', async () => {
    render(<App />);
    await connect({ ...monitor(), weeklyQuotaSupported: true, weeklyQuota: { remaining: 0, resetsAt: 1797994141 } });
    expect(screen.getByText('本周剩余 0%')).toBeTruthy();
    expect(screen.getByText(/重置$/)).toBeTruthy();
    bridge.events.push({ ...monitor(), weeklyQuotaSupported: true, weeklyQuota: null });
    await screen.findByText('本周剩余 --%');
    expect(screen.queryByText(/重置$/)).toBeNull();
    bridge.events.push(status({ weeklyQuotaSupported: true }));
    await waitFor(() => expect(screen.queryByText(/本周剩余/)).toBeNull());
  });

  it('shows the connected firmware and gates the countdown by edition', async () => {
    render(<App />);
    const output = { owner: 'local', source: 'usb', status: '', reason: 'active',
      effect: 'rainbow', brightness: 16, red: 0, green: 0, blue: 0, remainingSeconds: 600 } as const;
    const fields = { firmwareVersion: '0.1.0', lightOutputSupported: true, lightOutput: output };
    await connect(status({ ...fields, firmware: 'omi' }));
    await screen.findByText('omi·v0.1.0');
    expect(screen.queryByText(/自动关灯倒计时/)).toBeNull();
    bridge.events.push(status({ ...fields, firmware: 'omi-debug' }));
    await screen.findByText('omi-debug·v0.1.0');
    expect(screen.getByText('自动关灯倒计时 10:00')).toBeTruthy();
    bridge.events.push(status({ ...fields, firmware: 'omi-debug', lightOutput: { ...output, remainingSeconds: -1 } }));
    await waitFor(() => expect(screen.queryByText(/自动关灯倒计时/)).toBeNull());
  });
  it('shows device arbitration and cutoff separately from local edits, then discards stale output', async () => {
    render(<App />);
    const output = { owner: 'monitor', source: 'wifi', status: 'working', reason: 'active',
      effect: 'rainbow', brightness: 16, red: 0, green: 0, blue: 0, remainingSeconds: 59 } as const;
    const user = await connect(status({ lightOutputSupported: true, lightOutput: output }));
    expect(screen.getByText('Wi-Fi · Codex 监控 · 运行中')).toBeTruthy();
    expect(screen.getByText('自动关灯倒计时 00:59')).toBeTruthy();
    bridge.events.push(status({ lightOutputSupported: true, lightOutput: { ...output, remainingSeconds: -1 } }));
    await waitFor(() => expect(screen.queryByText(/自动关灯倒计时/)).toBeNull());
    expect(screen.getByText('Wi-Fi · Codex 监控 · 运行中')).toBeTruthy();
    expect(screen.getByLabelText('灯带预览：彩虹')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    await user.click(screen.getByRole('button', { name: '常亮' }));
    await user.click(screen.getByRole('button', { name: '选择颜色 #0000FF' }));
    bridge.events.push(status({ lightOutputSupported: true, lightOutput: {
      ...output, effect: 'off', reason: 'timeout', remainingSeconds: 0, brightness: 0 } }));
    await screen.findByText('10 分钟保护已自动关灯');
    expect(screen.queryByText('自动关灯倒计时 00:59')).toBeNull();
    expect(screen.getByLabelText('灯带预览：#0000FF')).toBeTruthy();
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'light')).toBe(false);
    bridge.events.push({ kind: 'update-error', error: 'timeout' });
    await screen.findByText('等待设备恢复通信');
    expect(screen.queryByText('10 分钟保护已自动关灯')).toBeNull();
    bridge.events.push(status({ lightOutputSupported: false }));
    await screen.findByText('这个固件无法显示当前灯效');
  });

  it.each(['manual-update', 'awaiting-event'])('keeps %s reminders delivered with init', async state => {
    localStorage.setItem('omi.monitorSetup.dismissed', '1');
    bridge.events.push({ kind: 'monitor-setup', update: { state, message: '启动检查需要确认' } });
    render(<App />);
    await screen.findByRole('heading', { name: 'Codex 监控需要确认' });
    expect(screen.getAllByText('启动检查需要确认').length).toBeGreaterThan(0);
    await waitFor(() => expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'poll')).toBe(true));
    expect(screen.getByRole('heading', { name: 'Codex 监控需要确认' })).toBeTruthy();
  });
  it('keeps the automatic update trust reminder visible until live verification succeeds', async () => {
    localStorage.setItem('omi.monitorSetup.dismissed', '1');
    render(<App />);
    const user = await connect();
    bridge.events.push({ kind: 'monitor-setup', update: { state: 'awaiting-event', message: '请在 Codex 信任新 Hook' } });
    await screen.findByRole('heading', { name: 'Codex 监控需要确认' });
    await user.click(screen.getByRole('button', { name: '查看监控设置' }));
    expect(screen.getByRole('heading', { name: '设置', level: 1 })).toBeTruthy();
    bridge.events.push(status(), { kind: 'monitor-setup', update: { state: 'awaiting-binding', message: '等待真实宿主关联' } });
    await screen.findAllByText('等待真实宿主关联');
    expect(screen.getByRole('heading', { name: 'Codex 监控需要确认' })).toBeTruthy();
    bridge.events.push({ kind: 'monitor-setup', update: { state: 'ready', message: '宿主关联正常' } });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Codex 监控需要确认' })).toBeNull());
  });
  it('restores the last endpoint at startup and keeps manual disconnect disabled across restarts', async () => {
    localStorage.setItem('omi.lastConnection', JSON.stringify({ port: 'COM17', transport: 'usb', enabled: true }));
    const view = render(<App />);
    await waitFor(() => expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'connect')).toBe(true));
    bridge.events.push({ kind: 'connected', port: 'COM17', transport: 'usb' }, status());
    const user = userEvent.setup();
    const disconnect = await screen.findByRole('button', { name: '断开连接' });
    await waitFor(() => expect((disconnect as HTMLButtonElement).disabled).toBe(false));
    await user.click(disconnect);
    expect(JSON.parse(localStorage.getItem('omi.lastConnection')!).enabled).toBe(false);
    bridge.events.push({ kind: 'disconnected', releaseConfirmed: true });
    await waitFor(() => expect(screen.queryByRole('button', { name: '断开连接' })).toBeNull());
    view.unmount();
    bridge.invoke.mockClear();
    render(<App />);
    await waitFor(() => expect((screen.getByRole('button', { name: '连接设备' }) as HTMLButtonElement).disabled).toBe(false));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'connect')).toBe(false);
  });

  it('allows cancelling automatic reconnection while other controls remain locked', async () => {
    render(<App />);
    const user = await connect();
    bridge.events.push({ kind: 'reconnecting', attempt: 1, delay: 2 });
    const cancel = await screen.findByRole('button', { name: '取消重连' });
    expect((cancel as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('switch', { name: '本地灯光' }) as HTMLInputElement).disabled).toBe(true);
    await user.click(cancel);
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'disconnect')).toBe(true);
    expect(JSON.parse(localStorage.getItem('omi.lastConnection')!).enabled).toBe(false);
  });

  it('retains unapplied edits across navigation and waits for ACK before showing applied', async () => {
    render(<App />);
    const user = await connect();
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    await user.click(screen.getByRole('button', { name: '常亮' }));
    await user.click(screen.getByRole('button', { name: '选择颜色 #0000FF' }));
    await user.click(screen.getByRole('button', { name: '设备概览' }));
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    expect(screen.getByRole('button', { name: '选择颜色 #0000FF' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: '应用灯光' }));
    expect(screen.getByText('正在应用…')).toBeTruthy();
    bridge.events.push({ kind: 'command', command: 'light', ok: true }, status({ lastLight: { effect: 'solid', red: 0, green: 0, blue: 255, brightness: 16 } }));
    await screen.findByText('已应用');
    await user.click(screen.getByRole('button', { name: '选择颜色 #FF0000' }));
    expect(screen.getByText('修改尚未应用')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '应用灯光' }));
    bridge.events.push({ kind: 'command', command: 'light', ok: false, error: 'usb-priority' });
    await screen.findByText('没收到设备回复。修改还在，可以重试。');
  });

  it('resets a prior draft on reconnect without sending light automatically', async () => {
    render(<App />);
    const user = await connect(status({ brightnessLimit: 255 }));
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    const slider = screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '240' } });
    expect(slider.value).toBe('240');
    bridge.events.push({ kind: 'reconnecting', attempt: 1, delay: 2 }, { kind: 'connected', port: 'COM4' },
      status({ brightnessLimit: 16 }));
    await waitFor(() => expect(slider.max).toBe('16'));
    expect(slider.value).toBe('16');
    expect(slider.getAttribute('aria-valuetext')).toBe('100%');
    const commands = () => bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light');
    expect(commands()).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: '应用灯光' }));
    expect(commands()[0][1].message.body.brightness).toBe(16);
    bridge.events.push({ kind: 'command', command: 'light', ok: true },
      status({ brightnessLimit: 16, lastLight: commands()[0][1].message.body }));
    await screen.findByText('已应用');
    await user.click(screen.getByRole('button', { name: '设备概览' }));
    expect(screen.getByText(/彩虹 · 亮度 100%/)).toBeTruthy();
  });

  it('hides legacy health details without changing the saved monitor value', async () => {
    const profiles = Object.fromEntries(['working', 'waitingApproval', 'idle', 'unknown', 'offline'].map(key =>
      [key, { effect: 'solid', red: 255, green: 0, blue: 0, brightness: 240 }]));
    render(<App />);
    const user = await connect(status({ brightnessLimit: 16, health: { systemHeartbeats: 1 },
      operations: ['light', 'monitorProfile'], monitorProfile: { revision: 3, profiles } }));
    expect(screen.queryByText(/语音优先|语音控制/)).toBeNull();
    await user.click(screen.getByRole('button', { name: '连接诊断' }));
    expect(screen.queryByText('通信与设备健康')).toBeNull();
    expect(screen.queryByText('麦克风')).toBeNull();
    expect(screen.getByText('Hook 事件')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '监控灯效' }));
    const slider = await screen.findByRole('slider', { name: '运行中亮度' }) as HTMLInputElement;
    expect(slider.value).toBe('16');
    expect(slider.max).toBe('16');
    expect(slider.getAttribute('aria-valuetext')).toBe('100%');
    expect(screen.getByText(/原亮度高于设备上限/)).toBeTruthy();
    fireEvent.change(slider, { target: { value: '8' } });
    expect(slider.getAttribute('aria-valuetext')).toBe('50%');
    await user.click(screen.getByRole('button', { name: '保存监控灯效到设备' }));
    const saved = bridge.invoke.mock.calls.find(([, args]) => args.message.action === 'monitor-profile')![1].message.body;
    expect(saved.profiles.working.brightness).toBe(8);
    expect(saved.profiles.idle.brightness).toBe(240);
  });

  it('shows the negotiated brightness limit and lets the user select the first rainbow step', async () => {
    render(<App />);
    const user = await connect(status({ brightnessLimit: 16 }));
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    expect(screen.queryByText('100% 对应设备允许的最高亮度。')).toBeNull();
    const slider = screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    expect(slider.max).toBe('16');
    fireEvent.change(slider, { target: { value: '8' } });
    await user.click(screen.getByRole('button', { name: '应用灯光' }));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'light' &&
      args.message.body.effect === 'rainbow' && args.message.body.brightness === 8)).toBe(true);
  });

  it('starts local lighting with rainbow and keeps it after returning from monitoring', async () => {
    render(<App />);
    const user = await connect();
    expect(screen.getByLabelText('灯带预览：彩虹')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    expect(screen.getByRole('button', { name: '彩虹' }).getAttribute('aria-pressed')).toBe('true');
    await user.click(screen.getByRole('button', { name: '设备概览' }));
    bridge.events.push(monitor());
    await waitFor(() => expect((screen.getByRole('switch', { name: 'Codex 监控' }) as HTMLInputElement).checked).toBe(true));
    bridge.events.push(status());
    await waitFor(() => expect(screen.getByLabelText('灯带预览：彩虹')).toBeTruthy());
  });
  it('remembers dismissing first-run setup and keeps setup available in settings', async () => {
    const user = userEvent.setup();
    const view = render(<App />);
    await user.click(await screen.findByRole('button', { name: '稍后配置，以后从设置进入' }));
    expect(screen.queryByRole('heading', { name: '配置 Codex 监控' })).toBeNull();
    view.unmount();
    render(<App />);
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'USB 串口' }) as HTMLSelectElement).disabled).toBe(false));
    expect(screen.queryByRole('heading', { name: '配置 Codex 监控' })).toBeNull();
    await user.click(screen.getByRole('button', { name: '设置' }));
    await user.click(screen.getByRole('button', { name: 'Codex 接入' }));
    expect(await screen.findByRole('heading', { name: '配置 Codex 监控' })).toBeTruthy();
  });

  it('remembers an existing installation without requiring a fresh host event on every launch', async () => {
    bridge.invoke.mockImplementation(async (_command, { message }) => ({ ok: true,
      result: message.action === 'init' ? { demo: false, root: 'C:/state', bindings: 'C:/bindings', ports: [] }
        : message.action === 'monitor-setup-status' ? { state: 'awaiting-binding', message: '等待新的工具事件',
          packaged: true, candidates: [], images: ['C:/Codex.exe'], home: 'C:/codex', root: 'C:/state' } : null,
      events: [] }));
    const view = render(<App />);
    await waitFor(() => expect(localStorage.getItem('omi.monitorSetup.dismissed')).toBe('1'));
    expect(screen.queryByRole('heading', { name: '配置 Codex 监控' })).toBeNull();
    view.unmount();
    bridge.invoke.mockClear();
    render(<App />);
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'USB 串口' }) as HTMLSelectElement).disabled).toBe(false));
    expect(bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'monitor-setup-status')).toHaveLength(0);
    expect(screen.queryByRole('heading', { name: '配置 Codex 监控' })).toBeNull();
  });

  it('requires explicit repair selection and clears the new screen code on submit', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '无线配对' }));
    await user.click(screen.getByText('配对帮助'));
    await user.click(screen.getByRole('button', { name: '重新配对已有设备' }));
    expect(screen.getByRole('alert').textContent).toContain('旧电脑就不能用原配对连接了');
    await user.type(screen.getByLabelText('设备 IP 地址'), '192.0.2.42');
    await user.type(screen.getByLabelText('六位配对码'), '654321');
    await user.click(screen.getByRole('button', { name: '确认重新配对' }));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 're-pair'
      && args.message.body.address === '192.0.2.42' && args.message.body.code === '654321')).toBe(true);
    expect((screen.getByLabelText('六位配对码') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('已重新配对，原配对已失效。')).toBeNull();
    bridge.events.push({ kind: 'pairing', command: 're-pair', ok: true });
    await screen.findByText('已重新配对，原配对已失效。');
  });
  it.each([true, false])('removes only the confirmed local address and matching reconnect preference, match=%s', async match => {
    //  jsdom 没有布局，给焦点管理器提供可见窗口和按钮的定位父级 / Give the focus manager a visible viewport and button offsets in layout-free jsdom
    const bounds = vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1100, 800));
    const offsets = vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hidden || this === document.body ? null : this.parentElement;
    });
    onTestFinished(() => { offsets.mockRestore(); bounds.mockRestore(); });
    const address = 'wss://192.0.2.1:8443/pair', other = 'wss://192.0.2.2:8443/pair';
    const last = JSON.stringify({ port: match ? address : other, transport: 'wifi', enabled: false });
    localStorage.setItem('omi.lastConnection', last);
    let rows = [{ address, confirmed: true, version: 'v1' }, { address: other, confirmed: true, version: 'v2' }];
    const removed: unknown[] = [];
    bridge.invoke.mockImplementation(async (_command, { message }) => {
      if (message.action === 'forget-wireless') {
        removed.push(message.body);
        rows = rows.filter(item => item.address !== message.body.address);
      }
      return { ok: true, events: [], result: message.action === 'init'
        ? { demo: false, root: 'C:/state', bindings: 'C:/bindings', ports: [] }
        : message.action === 'paired-devices' ? rows : null };
    });
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '无线配对' }));
    const selected = within((await screen.findByText('192.0.2.1')).closest('.saved-device') as HTMLElement);
    await user.click(selected.getByText('更多操作'));
    await user.click(selected.getByRole('button', { name: '从本机移除' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain(address);
    await user.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(removed).toEqual([]);
    await user.click(await selected.findByRole('button', { name: '从本机移除' }));
    await user.click(await screen.findByRole('button', { name: '移除' }));
    await waitFor(() => expect(screen.queryByText('192.0.2.1')).toBeNull());
    expect(removed).toEqual([{ address, version: 'v1', confirmed: true }]);
    expect(screen.getByText('192.0.2.2')).toBeTruthy();
    expect(localStorage.getItem('omi.lastConnection')).toBe(match ? null : last);
  });

  it('finds a paired device after a network change and allows authenticated manual address updates', async () => {
    let address = 'wss://192.0.2.1:8443/pair';
    bridge.invoke.mockImplementation(async (_command, { message }) => ({ ok: true,
      result: message.action === 'init' ? { demo: false, root: 'C:/state', bindings: 'C:/binding.json', ports: [] }
        : message.action === 'paired-devices' ? [{ address, confirmed: true }] : null,
      events: bridge.events.splice(0) }));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '无线配对' }));
    await user.click(await screen.findByRole('button', { name: '重新查找' }));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'find-wireless'
      && args.message.body.address === address)).toBe(true);
    expect((screen.getByRole('button', { name: '无线连接' }) as HTMLButtonElement).disabled).toBe(true);
    address = 'wss://192.0.2.42:8443/pair';
    bridge.events.push({ kind: 'pairing', ok: true, command: 'find-wireless', port: address });
    await screen.findByText('192.0.2.42', { selector: 'strong' });
    await user.click(screen.getByText('更多操作'));
    await user.click(screen.getByRole('button', { name: '修改地址' }));
    await user.type(screen.getByLabelText('设备新地址'), '192.0.2.43');
    await user.click(screen.getByRole('button', { name: '验证并保存地址' }));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'relocate-wireless'
      && args.message.body.previous === address && args.message.body.address === '192.0.2.43')).toBe(true);
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'pair')).toBe(false);
  });
  it('connects a saved wireless device and uses the shared controls', async () => {
    bridge.invoke.mockImplementation(async (_command, { message }) => ({ ok: true,
      result: message.action === 'init' ? { demo: false, root: 'C:/state', bindings: 'C:/binding.json', ports: [] }
        : message.action === 'paired-devices' ? [{ address: 'wss://192.0.2.1:8443/pair', confirmed: true }] : null,
      events: bridge.events.splice(0) }));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '无线配对' }));
    await screen.findByText('192.0.2.1', { selector: 'strong' });
    expect(screen.queryByRole('button', { name: '验证连接' })).toBeNull();
    expect(screen.getByRole('button', { name: '修改地址' }).closest('details')?.open).toBe(false);
    expect(screen.queryByText('语音优先')).toBeNull();
    await user.click(await screen.findByRole('button', { name: '无线连接' }));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'connect-wireless'
      && args.message.body.port === 'wss://192.0.2.1:8443/pair')).toBe(true);
    bridge.events.push({ kind: 'connected', port: 'wss://192.0.2.1:8443/pair', transport: 'wifi' }, status());
    await waitFor(() => expect((screen.getByRole('switch', { name: '本地灯光' }) as HTMLInputElement).disabled).toBe(false));
    expect(screen.getByText('可信无线连接')).toBeTruthy();
  });
  it.each([{ confirmed: false }, { confirmed: true, pendingRepair: true }])('keeps pending pairing recovery available for %j', async pairing => {
    bridge.invoke.mockImplementation(async (_command, { message }) => ({ ok: true,
      result: message.action === 'init' ? { demo: false, root: 'C:/state', bindings: 'C:/binding.json', ports: [] }
        : message.action === 'paired-devices' ? [{ address: 'wss://192.0.2.1:8443/pair', ...pairing }] : null,
      events: bridge.events.splice(0) }));
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '无线配对' }));
    await user.click(await screen.findByRole('button', { name: '验证连接' }));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'verify-wireless')).toBe(true);
    expect(screen.queryByRole('button', { name: '无线连接' })).toBeNull();
  });
  it('explains the USB pairing lock and offers disconnect without reconnecting wirelessly', async () => {
    render(<App />);
    const user = await connect();
    await user.click(screen.getByRole('button', { name: '无线配对' }));
    expect(screen.getByText(/使用 Wi-Fi 前，请先断开 USB 连接/)).toBeTruthy();
    expect((screen.getByLabelText('设备 IP 地址') as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: '断开当前连接' }));
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'disconnect')).toBe(true);
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'connect-wireless')).toBe(false);
  });
  it('clears the pairing code on submit and waits for the backend result', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: '无线配对' }));
    await user.type(screen.getByLabelText('设备 IP 地址'), '192.0.2.1');
    await user.type(screen.getByLabelText('六位配对码'), '123456');
    await user.click(screen.getByRole('button', { name: /^配对$/ }));
    expect((screen.getByLabelText('六位配对码') as HTMLInputElement).value).toBe('');
    expect((screen.getByRole('button', { name: /^配对$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'pair' && args.message.body.code === '123456')).toBe(true);
    expect(screen.queryByText('无线配对已保存。')).toBeNull();
    bridge.events.push({ kind: 'pairing', ok: true, command: 'pair' });
    await waitFor(() => expect(screen.getByText('无线配对已保存。')).toBeTruthy());
  });
  it('requires confirmed mode changes and locks lights while monitoring', async () => {
    render(<App />);
    expect((screen.getByRole('switch', { name: '本地灯光' }) as HTMLInputElement).disabled).toBe(true);
    const user = await connect();
    const input = screen.getByRole('switch', { name: 'Codex 监控' }) as HTMLInputElement;
    await user.click(input);
    expect(input.checked).toBe(false);
    expect(input.disabled).toBe(true);
    bridge.events.push({ kind: 'command', command: 'monitor', ok: true }, monitor());
    await waitFor(() => expect(input.checked).toBe(true));
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    for (const name of ['应用灯光', '选择颜色 #0000FF', '自定义颜色', '常亮', '扩散灯']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('sends edited RGB/effect/brightness only on apply and reports ACK errors', async () => {
    render(<App />);
    const user = await connect();
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    await user.click(screen.getByRole('button', { name: '扩散灯' }));
    await user.click(screen.getByRole('button', { name: '选择颜色 #0000FF' }));
    const lights = () => bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light');
    for (const brightness of [0, 32]) {
      const count = lights().length;
      fireEvent.change(screen.getByRole('slider', { name: '灯光亮度' }), { target: { value: brightness } });
      expect(lights()).toHaveLength(count);
      await user.click(screen.getByRole('button', { name: '应用灯光' }));
      expect(lights().at(-1)?.[1].message.body).toEqual({ effect: 'centerExpand', red: 0, green: 0, blue: 255, brightness });
      expect(screen.queryByText('灯光已更新')).toBeNull();
      bridge.events.push({ kind: 'command', command: 'light', ok: false, error: 'usb-priority' }, status());
      await waitFor(() => expect((screen.getByRole('button', { name: '应用灯光' }) as HTMLButtonElement).disabled).toBe(false));
      expect(screen.getByText('USB 连接优先，请先断开 USB 控制再通过无线调灯。')).toBeTruthy();
    }
  });

  it('locks both color controls in rainbow and restores the previous color without sending', async () => {
    render(<App />);
    const user = await connect();
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    const palette = screen.getAllByRole('button', { name: /^选择颜色 #/ }) as HTMLButtonElement[];
    const custom = screen.getByRole('button', { name: '自定义颜色' }) as HTMLButtonElement;
    const picker = screen.getByLabelText('自定义灯光颜色') as HTMLInputElement;
    const slider = screen.getByRole('slider', { name: '灯光亮度' }) as HTMLInputElement;
    expect(palette.every(button => button.disabled && button.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(custom.disabled && picker.disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: '常亮' }));
    expect(custom.disabled || picker.disabled || palette.some(button => button.disabled)).toBe(false);
    fireEvent.change(picker, { target: { value: '#123abc' } });
    await user.click(screen.getByRole('button', { name: '彩虹' }));
    expect(custom.disabled && picker.disabled).toBe(true);
    expect(slider.disabled).toBe(false);
    fireEvent.change(slider, { target: { value: 8 } });
    await user.click(palette[0]);
    fireEvent.change(picker, { target: { value: '#ffffff' } });
    await user.click(screen.getByRole('button', { name: '呼吸灯' }));
    expect(picker.value).toBe('#123abc');
    expect(slider.value).toBe('8');
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'light')).toBe(false);
  });

  it('offers a full palette and applies custom colors only after confirmation', async () => {
    render(<App />);
    const user = await connect();
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    await user.click(screen.getByRole('button', { name: '跑马灯' }));
    expect(screen.getAllByRole('button', { name: /^选择颜色 #/ })).toHaveLength(24);
    const picker = screen.getByLabelText('自定义灯光颜色');
    const open = vi.spyOn(picker, 'click');
    await user.click(screen.getByRole('button', { name: '自定义颜色' }));
    expect(open).toHaveBeenCalledOnce();
    fireEvent.change(picker, { target: { value: '#123abc' } });
    const lights = () => bridge.invoke.mock.calls.filter(([, args]) => args.message.action === 'light');
    expect(lights()).toHaveLength(0);
    expect((picker as HTMLInputElement).value).toBe('#123abc');
    await user.click(screen.getByRole('button', { name: '应用灯光' }));
    expect(lights().at(-1)?.[1].message.body).toMatchObject({ red: 18, green: 58, blue: 188 });
  });

  it('honors firmware capabilities rather than enabling unsupported controls', async () => {
    render(<App />);
    const user = await connect(status({ operations: [], monitorLights: false, monitorGreenOff: false }));
    expect((screen.getByRole('switch', { name: 'Codex 监控' }) as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: '灯光与灯效' }));
    expect((screen.getByRole('button', { name: '应用灯光' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows device status, recovers to local after device mode change and clears state on disconnect', async () => {
    render(<App />);
    const user = await connect(monitor());
    for (const [value, title] of [['working', '运行中'], ['waitingApproval', '等待操作'], ['unknown', '来源异常']]) {
      bridge.events.push(monitor(value));
      await waitFor(() => expect(screen.getByRole('status').textContent).toBe(title));
    }
    bridge.events.push({ kind: 'update-error', error: 'monitor-update-failed' });
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('连接中断'));
    expect(screen.getByLabelText('灯带预览：关闭')).toBeTruthy();
    bridge.events.push(status());
    await waitFor(() => expect((screen.getByRole('switch', { name: '本地灯光' }) as HTMLInputElement).checked).toBe(true));
    await user.click(screen.getByRole('button', { name: '断开连接' }));
    bridge.events.push({ kind: 'disconnected', releaseConfirmed: true, monitorOff: true });
    await waitFor(() => expect(screen.getByText('连接已断开，监控灯效已关闭', { selector: 'footer' })).toBeTruthy());
    expect((screen.getByRole('switch', { name: '本地灯光' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('locks color only for the monitor state using rainbow and preserves its original RGB', async () => {
    const profile = { revision: 4, profiles: Object.fromEntries(['working', 'waitingApproval', 'idle', 'unknown', 'offline'].map(key =>
      [key, { effect: 'solid', red: 0, green: 255, blue: 0, brightness: 16 }])) };
    render(<App />);
    const user = await connect(status({ operations: ['light', 'monitorProfile'], monitorProfile: profile }));
    await user.click(screen.getByRole('button', { name: '监控灯效' }));
    await user.click(await screen.findByRole('button', { name: '彩虹' }));
    const picker = screen.getByLabelText('运行中颜色') as HTMLInputElement;
    expect(picker.disabled).toBe(true);
    expect((screen.getByLabelText('运行中亮度') as HTMLInputElement).disabled).toBe(false);
    fireEvent.change(picker, { target: { value: '#123abc' } });
    await user.click(screen.getByRole('button', { name: '编辑等待操作' }));
    expect((screen.getByLabelText('等待操作颜色') as HTMLInputElement).disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: '编辑运行中' }));
    expect((screen.getByLabelText('运行中颜色') as HTMLInputElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: '常亮' }));
    expect((screen.getByLabelText('运行中颜色') as HTMLInputElement).value).toBe('#00ff00');
    expect((screen.getByRole('button', { name: '保存监控灯效到设备' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('edits every monitor state, waits for save ACK, and protects concurrent changes', async () => {
    const profile = { revision: 4, profiles: Object.fromEntries(['working', 'waitingApproval', 'idle', 'unknown', 'offline'].map(status =>
      [status, { effect: 'centerExpand', red: 0, green: 255, blue: 0, brightness: 16 }])) };
    render(<App />);
    const user = await connect(status({ operations: ['light', 'monitorProfile'], monitorProfile: profile }));
    await user.click(screen.getByRole('button', { name: '监控灯效' }));
    await screen.findByRole('heading', { name: '运行中' });
    expect(screen.getAllByRole('slider')).toHaveLength(1);
    const button = screen.getByRole('button', { name: '保存监控灯效到设备' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    for (const title of ['运行中', '等待操作', '完成 / 空闲', '暂无任务数据', '会话离线']) {
      await user.click(screen.getByRole('button', { name: `编辑${title}` }));
      fireEvent.change(screen.getByRole('slider', { name: `${title}亮度` }), { target: { value: 0 } });
    }
    await user.click(screen.getByRole('button', { name: '编辑运行中' }));
    fireEvent.change(screen.getByLabelText('运行中颜色'), { target: { value: '#FF00FF' } });
    expect(bridge.invoke.mock.calls.some(([, args]) => args.message.action === 'monitor-profile')).toBe(false);
    await user.click(button);
    const submitted = bridge.invoke.mock.calls.find(([, args]) => args.message.action === 'monitor-profile')![1].message.body;
    expect(submitted.revision).toBe(4);
    expect(submitted.profiles.working.red).toBe(255);
    for (const entry of Object.values(submitted.profiles) as { brightness: number }[]) expect(entry.brightness).toBe(0);
    expect(screen.queryByText('监控灯效已保存')).toBeNull();
    bridge.events.push({ kind: 'command', command: 'monitor-profile', ok: true }, status({ operations: ['light', 'monitorProfile'], monitorProfile: { ...submitted, revision: 5 } }));
    await waitFor(() => expect(screen.getByText('监控灯效已保存')).toBeTruthy());
    await waitFor(() => expect(button.disabled).toBe(true));
    fireEvent.change(screen.getByLabelText('运行中亮度'), { target: { value: 255 } });
    bridge.events.push(status({ operations: ['light', 'monitorProfile'], monitorProfile: { ...submitted, revision: 6 } }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(button.disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: '重新读取设备配置' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect((screen.getByLabelText('运行中亮度') as HTMLInputElement).value).toBe('0');
  });

  it('keeps monitor profile editing disabled on older firmware', async () => {
    render(<App />);
    const user = await connect();
    await user.click(screen.getByRole('button', { name: '监控灯效' }));
    expect(screen.getByText('当前固件不支持保存监控灯效，请升级固件。')).toBeTruthy();
    expect((screen.getByRole('button', { name: '保存监控灯效到设备' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps browser previews away from device controls', () => {
    bridge.native = false;
    render(<App />);
    expect((screen.getByRole('button', { name: '连接设备' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('浏览器仅预览界面，请打开桌面程序连接设备。')).toBeTruthy();
    expect(bridge.invoke).not.toHaveBeenCalled();
  });

  it('disables stale controls if the native backend exits', async () => {
    render(<App />);
    await connect();
    bridge.invoke.mockRejectedValue(new Error('设备后台已退出'));
    await waitFor(() => expect(screen.getByText('Error: 设备后台已退出', { selector: 'footer' })).toBeTruthy());
    expect((screen.getByRole('switch', { name: '本地灯光' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: '连接设备' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
