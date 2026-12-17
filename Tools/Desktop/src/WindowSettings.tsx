import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Select } from '@fluentui/react-components';
import { Card, SettingRow } from './Surface';

type Preferences = { closeBehavior: 'tray' | 'exit'; trayAvailable: boolean };

export function WindowSettings({ report }: { report: (message: string) => void }) {
  const native = isTauri();
  const [preferences, setPreferences] = useState<Preferences>();
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!native) return;
    let disposed = false;
    invoke<Preferences>('window_control', { action: 'settings', behavior: null })
      .then(value => { if (!disposed) setPreferences(value); })
      .catch(error => { if (!disposed) report(`无法读取关闭行为：${error}`); });
    return () => { disposed = true; };
  }, [native, report]);
  async function saveBehavior(behavior: string) {
    setPending(true);
    try {
      const value = await invoke<Preferences>('window_control', { action: 'close-behavior', behavior });
      setPreferences(value);
      report('已保存关闭方式');
    } catch (error) { report(`应用操作未完成：${error}`); }
    finally { setPending(false); }
  }
  return <Card title="窗口与托盘">
    <SettingRow title="关闭窗口时">
      <Select aria-label="窗口关闭行为" value={preferences?.closeBehavior ?? 'tray'} disabled={!native || !preferences || pending}
        onChange={(_, data) => void saveBehavior(data.value)}>
        <option value="tray">隐藏到系统托盘</option><option value="exit">退出软件</option>
      </Select>
    </SettingRow>
    <p className="module-note">隐藏到托盘后，监控会继续运行。点托盘图标可重新打开窗口。退出 Omi 会断开设备连接，保留 Codex 监控组件。</p>
    {preferences && !preferences.trayAvailable && <p role="alert" className="module-note">系统托盘不可用，关闭窗口会退出 Omi。</p>}
    {!native && <p className="module-note">请在桌面版 Omi 中设置窗口和托盘。</p>}
  </Card>;
}
