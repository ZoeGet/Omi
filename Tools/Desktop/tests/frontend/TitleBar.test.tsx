import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TitleBar } from '../../src/TitleBar';

const app = vi.hoisted(() => ({
  minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn(), isMaximized: vi.fn().mockResolvedValue(false),
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => app }));

it('keeps window actions outside the drag region and follows native size changes', async () => {
  render(<TitleBar icon="app.png" />);
  const button = (name: string) => screen.getByRole('button', { name });
  expect(screen.getByText('Omi · 设备控制中心').dataset.tauriDragRegion).toBe('deep');
  for (const action of ['最小化', '最大化', '关闭窗口']) {
    expect(button(action).closest('[data-tauri-drag-region]')).toBeNull();
    fireEvent.click(button(action));
  }
  expect(app.minimize).toHaveBeenCalledOnce();
  expect(app.toggleMaximize).toHaveBeenCalledOnce();
  expect(app.close).toHaveBeenCalledOnce();
  app.isMaximized.mockResolvedValue(true);
  fireEvent.resize(window);
  fireEvent.click(await screen.findByRole('button', { name: '还原' }));
  expect(app.toggleMaximize).toHaveBeenCalledTimes(2);
});
