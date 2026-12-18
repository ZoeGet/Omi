import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ConnectionCheck } from '../../src/ConnectionCheck';
import type { Device } from '../../src/Surface';

function fixture(setup: object) {
  return { ready: true, connected: false, busy: false, demo: false, snapshot: {},
    request: vi.fn().mockResolvedValue({ ok: true, result: setup }),
  } as unknown as Device;
}

it('separates missing setup, missing events and live task data', async () => {
  const device = fixture({ state: 'not-installed', installed: false, hookReceived: false, message: '尚未配置' });
  const view = render(<ConnectionCheck device={device} />);
  await screen.findByText('需要配置或修复');
  expect(screen.getByText('还没收到状态更新')).toBeTruthy();
  expect(screen.getByText('等待连接设备')).toBeTruthy();
  view.rerender(<ConnectionCheck device={{ ...device, connected: true, transport: 'wifi', snapshot: { monitorRequested: true,
    monitorSource: { state: 'unavailable', reasons: [] } } }} />);
  expect(screen.getByText('Wi-Fi 已连接')).toBeTruthy();
  expect(screen.getByText('暂时无法读取')).toBeTruthy();
  view.rerender(<ConnectionCheck device={{ ...device, connected: true, snapshot: { monitorRequested: true,
    monitorSource: { state: 'valid', reasons: [] }, taskScreenSupported: true } }} />);
  expect(screen.getByText('正常')).toBeTruthy();
});

it('does not confuse a historic Hook event with valid current data and refreshes explicitly', async () => {
  const device = fixture({ state: 'awaiting-binding', installed: true, hookReceived: true, message: '等待宿主关联' });
  const navigate = vi.fn(); const user = userEvent.setup();
  render(<ConnectionCheck device={{ ...device, connected: true, snapshot: { monitorRequested: true,
    monitorSource: { state: 'unavailable', reasons: [] } } }} navigate={navigate} />);
  await screen.findByText('已收到');
  expect(screen.getByText('Hook 事件')).toBeTruthy();
  expect(screen.getByText(/任务开始、等待确认或结束时，Codex 会通知 Omi/)).toBeTruthy();
  expect(screen.getByText('暂时无法读取')).toBeTruthy();
  expect(screen.getByText(/还没确认是哪个 Codex 程序/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: '重新检查' }));
  expect(device.request).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole('button', { name: '监控设置' }));
  expect(navigate).toHaveBeenCalledWith('hooks');
});

it('explains expired observations and never treats them as an idle task', async () => {
  const device = fixture({ state: 'ready', installed: true, hookReceived: true, message: '已收到事件' });
  render(<ConnectionCheck device={{ ...device, connected: true, snapshot: { monitorRequested: true,
    monitorSource: { state: 'unavailable', reasons: ['observation-expired'] } } }} />);
  await screen.findByText('已安装');
  expect(screen.getByText('任务状态已过期，请让 Codex 再执行一次操作。')).toBeTruthy();
  expect(screen.queryByText('正常')).toBeNull();
});
