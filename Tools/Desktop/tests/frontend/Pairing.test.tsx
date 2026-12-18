import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Pairing } from '../../src/Pairing';
import type { Device } from '../../src/Surface';

it('guides pairing with the Function button and sends all six digits only after inspecting a new device', async () => {
  const device = { ready: true, busy: false, connected: false, demo: false,
    request: vi.fn().mockResolvedValue({ ok: true, result: [] }), send: vi.fn(),
  } as unknown as Device;
  const user = userEvent.setup();
  const view = render(<Pairing device={device} navigate={vi.fn()} />);
  expect(screen.getByText(/长按 Power 开机/)).toBeTruthy();
  expect(screen.getByText(/^长按 Function 约 3 秒查看 IP/).textContent).toContain('短按可取消');
  expect(screen.queryByText(/老鼠狒狒|语音模型/)).toBeNull();
  await user.type(screen.getByLabelText('设备 IP 地址'), '192.0.2.1');
  await user.type(screen.getByLabelText('六位配对码'), '012345');
  const pair = screen.getByRole('button', { name: /^配对$/ }) as HTMLButtonElement;
  expect(pair.disabled).toBe(true);
  view.rerender(<Pairing device={{ ...device, pairingInspection: { address: 'wss://192.0.2.1:8443/pair', state: 'new' } }} navigate={vi.fn()} />);
  await user.click(pair);
  expect(device.send).toHaveBeenLastCalledWith('pair', { address: '192.0.2.1', code: '012345' });
  expect((screen.getByLabelText('六位配对码') as HTMLInputElement).value).toBe('');
});

it.each(['repair-required', 'identity-changed'])('requires explicit replacement after detecting %s', async state => {
  const device = { ready: true, busy: false, connected: false, demo: false,
    settings: { root: 'C:/state', bindings: 'C:/binding.json', port: '' },
    request: vi.fn().mockResolvedValue({ ok: true, result: [] }), send: vi.fn(),
  } as unknown as Device;
  const user = userEvent.setup(); const navigate = vi.fn();
  const view = render(<Pairing device={device} navigate={navigate} />);
  await user.type(screen.getByLabelText('设备 IP 地址'), '192.0.2.1');
  await user.tab();
  expect(device.send).toHaveBeenCalledWith('inspect-wireless', { address: '192.0.2.1' });
  view.rerender(<Pairing device={{ ...device, pairingInspection: { address: 'wss://192.0.2.1:8443/pair', state } }} navigate={navigate} />);
  expect((screen.getByRole('button', { name: /^配对$/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(device.send).not.toHaveBeenCalledWith('re-pair', expect.anything());
  await user.click(screen.getByRole('button', { name: '重新配对' }));
  expect(screen.getByRole('alert').textContent).toContain('旧电脑就不能用原配对连接了');
  await user.type(screen.getByLabelText('六位配对码'), '123456');
  await user.click(screen.getByRole('button', { name: '确认重新配对' }));
  expect(device.send).toHaveBeenLastCalledWith('re-pair', { address: '192.0.2.1', code: '123456' });
});
