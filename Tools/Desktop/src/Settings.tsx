import { open } from '@tauri-apps/plugin-dialog';
import { Button, Input } from '@fluentui/react-components';
import { FolderOpen20Regular } from '@fluentui/react-icons';
import { Card, SettingRow, type Device } from './Surface';
import type { ThemePreference } from './theme';
import { ThemePicker } from './ThemePicker';
import { MonitorSetup } from './MonitorSetup';
import { WindowSettings } from './WindowSettings';

export function Settings({ device, themePreference, changeTheme, tab, setTab }: {
  tab: string; setTab: (tab: string) => void;
  device: Device; themePreference: ThemePreference; changeTheme: (preference: ThemePreference) => void;
}) {
  const editable = device.ready && !device.connected && !device.busy;
  async function choose(key: 'root' | 'bindings') {
    try {
      const path = await open(key === 'root' ? { directory: true, multiple: false } : { multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (typeof path === 'string') device.settingsChanged({ [key]: path });
    } catch (error) { device.report(`无法选择路径：${error}`); }
  }
  return <div className="detail-stack">
    <div className="subnav">{[['appearance','外观与窗口'],['hooks','Codex 接入'],['source','状态来源']].map(([key, name]) =>
      <button key={key} aria-pressed={key === tab} onClick={() => setTab(key)}>{name}</button>)}</div>
    {tab === 'appearance' && <>
      <Card title="主题">
        <ThemePicker value={themePreference} change={changeTheme} />
        <p className="module-note">跟随系统时，Omi 和 Windows 使用相同的明暗模式。</p>
      </Card>
      <WindowSettings report={device.report} />
      <div className="section-head"><h2>Codex 监控</h2><button className="detail-link" onClick={() => setTab('hooks')}>监控设置 →</button></div>
      <p className="note">{device.monitorUpdate?.message ?? '检查、安装或修复 Codex 监控。'}</p>
    </>}
    {tab === 'hooks' && <MonitorSetup device={device} />}
    {tab === 'source' && <Card title="监控文件位置" caption="请先断开设备连接，再修改路径。">
      {([['root', '任务状态文件夹'], ['bindings', 'Codex 程序关联文件']] as const).map(([key, label]) => <SettingRow key={key} title={label}>
        <Input aria-label={label} value={device.settings[key]} disabled={!editable} onChange={(_, data) => device.settingsChanged({ [key]: data.value })} />
        <Button icon={<FolderOpen20Regular />} disabled={!editable} onClick={() => void choose(key)}>浏览</Button>
      </SettingRow>)}
      <p className="module-note">如果移动了监控文件，请在这里选择新位置。</p>
    </Card>}
  </div>;
}
