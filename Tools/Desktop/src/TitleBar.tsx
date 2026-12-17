import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export function TitleBar({ icon }: { icon: string }) {
  const [maximized, setMaximized] = useState(false);
  const [error, setError] = useState(false);
  const native = isTauri();
  useEffect(() => {
    if (!native) return;
    let active = true;
    const app = getCurrentWindow();
    const sync = () => app.isMaximized().then(value => {
      if (active) setMaximized(value);
    }).catch(() => { if (active) setError(true); });
    void sync();
    window.addEventListener('resize', sync);
    return () => { active = false; window.removeEventListener('resize', sync); };
  }, [native]);

  async function control(action: 'minimize' | 'toggleMaximize' | 'close') {
    try {
      setError(false);
      //  关闭请求仍由原有托盘设置处理 / Let the existing tray policy handle close requests
      await getCurrentWindow()[action]();
    } catch { setError(true); }
  }
  const sizeLabel = maximized ? '还原' : '最大化';
  return <div className="window-bar">
    <div className="drag-caption" data-tauri-drag-region="deep"><img src={icon} alt="" draggable={false}/>Omi · 设备控制中心
      {error && <span role="alert">窗口操作失败，请重试</span>}
    </div>
    <button disabled={!native} aria-label="最小化" title="最小化" onClick={() => void control('minimize')}>
      <svg viewBox="0 0 12 12"><path d="M1 6.5H11"/></svg></button>
    <button disabled={!native} aria-label={sizeLabel} title={sizeLabel} onClick={() => void control('toggleMaximize')}>
      <svg viewBox="0 0 12 12"><path d={maximized ? 'M3.5 3.5v-2h7v7h-2 M1.5 3.5h7v7h-7z' : 'M1.5 1.5h9v9h-9z'}/></svg></button>
    <button disabled={!native} aria-label="关闭窗口" title="关闭" onClick={() => void control('close')}>
      <svg viewBox="0 0 12 12"><path d="m1 1 10 10M1 11 11 1"/></svg></button>
  </div>;
}
