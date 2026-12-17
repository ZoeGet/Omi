import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Field, Input } from '@fluentui/react-components';
import { open } from '@tauri-apps/plugin-dialog';
import { Card, type Device } from './Surface';

type Setup = { state: string; message: string; packaged: boolean; candidates: string[]; images?: string[]; home: string; root: string };

export function MonitorSetup({ device, completed, firstRun = false }: { device: Device; completed?: () => void; firstRun?: boolean }) {
  const [status, setStatus] = useState<Setup>();
  const [images, setImages] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [remove, setRemove] = useState(false);
  const initialCheck = useRef(true);
  const [showIntro, setShowIntro] = useState(!firstRun);
  async function refresh() {
    setPending(true); setError('');
    try {
      const reply = await device.request('monitor-setup-status');
      if (!reply.ok) throw new Error(reply.error);
      const value = reply.result as Setup;
      if (!value || !Array.isArray(value.candidates)) throw new Error('后台未返回有效的监控检测结果。');
      const alreadyInstalled = initialCheck.current && Boolean(value.images?.length);
      initialCheck.current = false;
      if (firstRun && alreadyInstalled) { completed?.(); return; }
      setShowIntro(true);
      setStatus(value); setImages(current => current.length ? current : value.images ?? value.candidates);
      if (value.state === 'ready') { device.report(value.message); completed?.(); }
    } catch (error) { setError(String(error)); }
    finally { setPending(false); }
  }
  useEffect(() => { if (device.ready) void refresh(); }, [device.ready]);
  const editable = device.ready && !device.connected && !device.busy && !device.demo && !pending;
  async function apply(action: 'monitor-setup-install' | 'monitor-setup-uninstall') {
    setPending(true); setError('');
    try {
      const reply = await device.request(action, action === 'monitor-setup-install' ? { images } : null);
      if (!reply.ok) throw new Error(reply.error);
      const result = reply.result as { message: string; backup?: string; root?: string; bindings?: string };
      if (result.root && result.bindings) device.settingsChanged({ root: result.root, bindings: result.bindings });
      device.report(result.message + (result.backup ? ` 备份位置：${result.backup}` : ''));
      setRemove(false);
      await refresh();
    } catch (error) { setError(String(error)); }
    finally { setPending(false); }
  }
  async function browse() {
    try {
      const selected = await open({ multiple: true, filters: [{ name: 'Codex 程序', extensions: ['exe'] }] });
      if (selected) setImages(typeof selected === 'string' ? [selected] : selected);
    } catch (error) { setError(String(error)); }
  }
  if (firstRun && !showIntro && !error) return null;
  return <div className={firstRun ? 'setup-welcome' : undefined}><Card title="配置 Codex 监控">
    <p aria-live="polite" className="setup-status">{pending ? '正在检查或配置监控…' : status?.message ?? '等待设备后台就绪'}</p>
    {error && <p role="alert" className="conflict-notice">{error}</p>}
    <ol className="setup-steps"><li><h3>选择要监控的 Codex</h3><p>打开 Codex 后点「重新检查」，也可以手动选择 Codex.exe。桌面版和命令行版可以同时选。</p>
      <Field label="已选程序"><Input value={images.join('；')} readOnly placeholder="尚未检测到，请启动 Codex 或选择程序" /></Field>
      <div className="button-row"><Button disabled={!editable} onClick={() => void browse()}>选择 Codex 程序</Button>
        <Button appearance="primary" disabled={!editable || !status?.packaged || !images.length} onClick={() => void apply('monitor-setup-install')}>{status?.images ? '修复或更新' : '安装监控组件'}</Button></div>
      <p>安装前会备份 Hook 配置。只更新能确认属于 Omi 的旧组件，保留其他工具的设置。移动 Omi 不影响监控。</p>
      <p>Codex 升级后，Omi 启动时会检查安装位置。若只检测到一个匹配的新版本，会先备份再更新监控。请按提示核对 Hook。若有多个版本或检查失败，请手动选择程序。</p></li>
      <li><h3>在 Codex 里检查 Omi Hook</h3><p>打开 Codex 的 Hook 列表，确认是 Omi 的配置后再信任。命令行里输入 <code>/hooks</code>。找不到时重启 Codex，更新后如有变化请再次核对。</p></li>
      <li><h3>测试监控</h3><p>让 Codex 做一件小事，比如列出项目文件，再点「重新检查」。看到「已收到 Codex 的状态更新」就可以了。</p>
        <Button disabled={!device.ready || pending} onClick={() => void refresh()}>重新检查</Button></li></ol>
    {device.connected && <p className="module-note">安装、修复或卸载前，请先断开设备连接。</p>}
    {status?.home && <p className="module-note">Codex 配置目录：{status.home}</p>}
    {status?.images && <div className="setup-remove"><Checkbox checked={remove} disabled={!editable} onChange={(_, data) => setRemove(Boolean(data.checked))} label="确认移除 Omi Hook 并停止采集。其他 Hook、备份和历史状态会保留。" />
      <Button disabled={!editable || !remove} onClick={() => void apply('monitor-setup-uninstall')}>卸载监控组件</Button></div>}
    <p className="module-note">只记录任务状态和关联信息，不保存对话正文、工具参数或回复。收不到状态更新时，先检查 Hook 是否受信任，再让 Codex 执行一次操作。</p>
  </Card>{firstRun && <Button appearance="subtle" onClick={completed}>稍后配置，以后从设置进入</Button>}</div>;
}
