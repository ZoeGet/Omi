import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle, Field, Input } from '@fluentui/react-components';
import { Wifi120Regular, Delete20Regular, FolderOpen20Regular } from '@fluentui/react-icons';
import { Card, SettingRow, type Device } from './Surface';
import type { ThemePreference } from './theme';
import { ThemePicker } from './ThemePicker';
import { MonitorSetup } from './MonitorSetup';
import { WindowSettings } from './WindowSettings';
import { pairingStatusText } from './backend';
import { Traffic, Activity } from './Activity';
import { ConnectionCheck } from './ConnectionCheck';

function PairingGuide() {
  return <div className="pair-guide">
    <div aria-hidden="true"><svg viewBox="0 0 410 204" fill="none"><defs>
 <linearGradient id="rim"><stop stopColor="#d9dcef"/><stop offset=".42" stopColor="#fbfcff"/><stop offset="1" stopColor="#b4bce3"/></linearGradient>
 <linearGradient id="radio" x2="1" y2=".7"><stop stopColor="#698eff"/><stop offset="1" stopColor="#1343de"/></linearGradient></defs>
 <g transform="translate(205 144) scale(1 .35)" stroke="#bdc7eb"><circle r="176" strokeDasharray="5 7"/><circle r="135"/><circle r="112" opacity=".5"/></g>
 <path d="M116 141q0 26 89 26t89-26v15q0 26-89 26t-89-26z" fill="url(#rim)"/><ellipse cx="205" cy="141" rx="89" ry="26" fill="white"/><ellipse cx="205" cy="139" rx="47" ry="10" fill="#bdcaff" opacity=".55"/>
 <g transform="translate(204 84) rotate(-12)"><rect x="-41" y="-38" width="91" height="84" rx="23" fill="#1945c7"/><rect x="-46" y="-43" width="91" height="84" rx="23" fill="url(#radio)"/><path d="M-26 -8q26-23 52 0M-16 4q16-15 32 0M-5 16q5-4 10 0" stroke="white" strokeWidth="6" strokeLinecap="round"/></g>
 <circle cx="74" cy="110" r="5" fill="#ac9cf8"/><circle cx="341" cy="170" r="5" fill="#5181ff"/><circle cx="296" cy="45" r="3" fill="#91aaff"/></svg></div>
    <ol><li>电脑与 Omi 接入同一局域网。</li><li>长按 KEY1 约 3 秒，查看 IP 和配对码。短按 KEY1 可取消。</li><li>输入设备地址，检测后填写六位配对码。</li></ol>
  </div>;
}

type SavedDevice = { address: string; confirmed: boolean; pendingRepair?: boolean; version: string };

export function Pairing({ device, navigate }: { device: Device; navigate: (page: string) => void }) {
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [rePair, setRePair] = useState(false);
  const [editing, setEditing] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [inspectionTarget, setInspectionTarget] = useState('');
  const [saved, setSaved] = useState<SavedDevice[]>([]);
  const [removal, setRemoval] = useState<SavedDevice>();
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const { ready, busy, connected, request } = device;
  const canConfigure = ready && !connected && !busy;
  let target = '';
  try {
    const url = new URL(address.includes('://') ? address : `wss://${address}`);
    target = `wss://${url.hostname}:${url.port || '8443'}/pair`;
  } catch {}
  const inspection = inspectionTarget === target && device.pairingInspection?.address === target ? device.pairingInspection : undefined;
  const needsRepair = inspection && ['repair-required', 'identity-changed'].includes(inspection.state);
  const canPair = rePair || inspection?.state === 'new';
  function inspect() {
    if (canConfigure && address.trim()) { setInspectionTarget(target); void device.send('inspect-wireless', { address: address.trim() }); }
  }
  useEffect(() => {
    if (!ready || busy) return;
    let cancelled = false;
    request('paired-devices').then(reply => { if (!cancelled && reply.ok) setSaved(reply.result as typeof saved); }).catch(() => {});
    return () => { cancelled = true; };
  }, [ready, busy, request, refresh]);
  async function forget() {
    if (!removal || !canConfigure || device.demo || removing) return;
    const { address: selected, version } = removal;
    setRemoving(true);
    try {
      const reply = await request('forget-wireless', { address: selected, version, confirmed: true });
      if (!reply.ok) { setRemovalError(reply.error ?? '移除失败，请刷新后重试。'); return; }
      setSaved(items => items.filter(item => item.address !== selected));
      if (editing === selected) { setEditing(''); setNewAddress(''); }
      if (target === selected) {
        setAddress(''); setCode(''); setInspectionTarget(''); setRePair(false);
      }
      setRemoval(undefined);
    } catch {
      setRemovalError('未收到移除结果，请关闭对话框并检查设备列表。');
    } finally {
      setRemoving(false);
      setRefresh(n => n + 1);
    }
  }
  return <div className="detail-stack">
    <Dialog open={!!removal} onOpenChange={(_, data) => { if (!data.open && !removing) setRemoval(undefined); }}>
      <DialogSurface><DialogBody>
        <DialogTitle>从本机移除设备？</DialogTitle>
        <DialogContent>
          <strong>{removal?.address}</strong>
          <p>将删除这台电脑保存的配对凭据并停止自动连接。Omi 上的绑定和 Wi-Fi 设置会保留。再次连接需要重新配对。</p>
          {removal && (!removal.confirmed || removal.pendingRepair) &&
            <p>这条记录还有待确认的凭据。移除后将无法用它恢复配对。</p>}
          {removalError && <p role="alert">{removalError}</p>}
        </DialogContent>
        <DialogActions>
          <Button disabled={removing} onClick={() => setRemoval(undefined)}>取消</Button>
          <Button appearance="primary" disabled={!canConfigure || device.demo || removing || !!removalError}
            onClick={() => void forget()}>确认移除</Button>
        </DialogActions>
      </DialogBody></DialogSurface>
    </Dialog>
    {connected && <div className="pairing-connection-note" role="status"><span>{device.transport === 'wifi'
      ? '当前已通过 Wi-Fi 连接。管理配对或更换设备前，请先断开连接。'
      : '当前通过 USB 连接。请先断开 USB 连接，再进行无线连接或配对。'}</span>
      <Button disabled={busy} onClick={() => void device.send('disconnect')}>断开当前连接</Button></div>}
    <div className="pairing-grid"><Card title="已保存设备" caption="直接连接已配对设备，无需再次输入配对码">
      {saved.length ? saved.map(item => {
        let displayAddress = item.address;
        try { displayAddress = new URL(item.address).hostname; } catch {}
        const needsVerification = !item.confirmed || item.pendingRepair;
        return <div className="saved-device" key={item.address}><strong><Wifi120Regular />{displayAddress}</strong>
          <p className="muted">{needsVerification ? '配对待确认，请验证连接；原记录保留' : '已配对'}</p>
          <div className="button-row">{needsVerification
            ? <Button appearance="primary" disabled={!canConfigure || device.demo} onClick={() => void device.send('verify-wireless', { address: item.address })}>验证连接</Button>
            : <Button appearance="primary" disabled={!canConfigure} onClick={() => { void device.send('connect-wireless', { ...device.settings, port: item.address }); navigate('overview'); }}>无线连接</Button>}
            <Button disabled={!canConfigure || device.demo} onClick={() => void device.send('find-wireless', { address: item.address })}>重新查找设备</Button></div>
          <details className="pairing-details"><summary>更多操作</summary>
            <p className="muted">{item.address}</p>
            <p className="muted">查找失败时，可从路由器查看设备 IP，手动更新地址。验证失败会保留原配对。</p>
            {editing === item.address ? <div className="form-stack"><Field label="设备新地址"><Input value={newAddress} placeholder="例如 192.168.2.20" disabled={!canConfigure} onChange={(_, data) => setNewAddress(data.value)} /></Field>
              <div className="button-row"><Button disabled={!canConfigure || device.demo || !newAddress.trim()} onClick={() => { void device.send('relocate-wireless', { previous: editing, address: newAddress.trim() }); setEditing(''); }}>验证并保存地址</Button>
                <Button disabled={busy} onClick={() => setEditing('')}>取消</Button></div></div>
              : <div className="button-row">
                <Button disabled={!canConfigure || device.demo} onClick={() => { setEditing(item.address); setNewAddress(''); }}>修改地址</Button>
                <Button icon={<Delete20Regular />} disabled={!canConfigure || device.demo || !item.version}
                  onClick={() => { setRemovalError(''); setRemoval(item); }}>从本机移除</Button>
              </div>}
          </details>
        </div>;
      }) : <div className="empty-state"><h3>尚无已保存设备</h3><p>完成配对后，设备会显示在这里。</p></div>}
      <PairingGuide/>
    </Card><Card title={rePair ? '重新配对' : '配对新设备'} caption="让 Omi 和电脑连接到同一局域网。">
      {rePair && <p className="pairing-warning" role="alert">重新配对成功后，旧电脑的配对凭据将失效。仅在换电脑或凭据丢失时使用。</p>}
      <div className="form-stack"><Field label="设备地址"><Input placeholder="例如 192.168.1.20" value={address} disabled={!canConfigure}
        onBlur={() => { if (!rePair && !inspection) inspect(); }} onChange={(_, data) => { setAddress(data.value); setCode(''); setInspectionTarget(''); }} /></Field>
        <Button disabled={!canConfigure || device.demo || !address.trim()} onClick={inspect}>检测配对状态</Button>
        {inspection && <div aria-live="polite"><p>{pairingStatusText[inspection.state] ?? pairingStatusText.unknown}</p>
          {needsRepair && !rePair && <Button disabled={!canConfigure} onClick={() => { setRePair(true); setCode(''); }}>重新配对该设备</Button>}
          {inspection.state === 'pending' && <Button disabled={!canConfigure} onClick={() => void device.send('verify-wireless', { address: target })}>恢复配对确认</Button>}
          {inspection.state === 'paired-here' && <Button disabled={!canConfigure} onClick={() => { void device.send('connect-wireless', { ...device.settings, port: target }); navigate('overview'); }}>无线连接此设备</Button>}
        </div>}
        <Field label="六位配对码"><Input className="pair-pin" type="password" value={code} disabled={!canConfigure} autoComplete="off" input={{ inputMode: 'numeric', maxLength: 6 }} onChange={(_, data) => setCode(data.value.replace(/\D/g, '').slice(0, 6))} /></Field>
        <Button appearance="primary" disabled={!canConfigure || device.demo || !canPair || !address.trim() || code.length !== 6}
          onClick={() => { void device.send(rePair ? 're-pair' : 'pair', { address: address.trim(), code }); setCode(''); }}>{rePair ? '确认重新配对' : '配对'}</Button></div>
      <p className="module-note">配对码 5 分钟有效，最多尝试 5 次。</p>
      <details className="pairing-details"><summary>配对帮助</summary>
        <p className="muted">omi 和 omi-debug 均支持无线连接。请先让设备连上 Wi-Fi，电脑可通过网线接入同一局域网。配对码过期或尝试次数用完后，再长按 KEY1 获取新码。</p>
        <p className="muted">开启配对会断开原无线连接。配对成功后，从已保存设备中选择“无线连接”。已绑定的电脑换网后请先重新查找设备。</p>
        <Button appearance="subtle" disabled={!canConfigure || device.demo} onClick={() => { setRePair(!rePair); setCode(''); }}>{rePair ? '返回首次配对' : '重新配对已有设备'}</Button>
      </details>
    </Card></div>
  </div>;
}

export function Diagnostics({ device, navigate }: { device: Device; navigate: (page: string) => void }) {
  const diagnostic = device.snapshot.diagnostics ?? {};
  const health = device.snapshot.health ?? {};
  return <div className="detail-stack"><Traffic device={device}/>
    <div className="diagnosis"><Activity device={device} /><ConnectionCheck device={device} navigate={navigate} /></div>
    <details className="health"><summary>通信与设备健康</summary>
    <dl className="diagnostic-grid">{[['通信超时', diagnostic.replyTimeouts ?? 0], ['解码错误', diagnostic.decodeIssues ?? 0],
      ['最长往返', `${Math.round(diagnostic.maxRoundTripMs ?? 0)} ms`], ['麦克风', health.microphoneState === 'off' ? '未启用' : health.microphoneOk ? '已观测正常' : '未观测'],
      ['音频队列异常', health.audioQueueProblem ? '有记录' : '未观测'], ['看门狗 / 崩溃', health.watchdogOrPanic ? '有记录' : '未观测']].map(([name, value]) => <div key={String(name)}><dt>{name}</dt><dd>{String(value)}</dd></div>)}</dl>
    <p className="module-note">设备能力：{device.snapshot.operations?.join(' / ') || '等待握手'}</p>
    </details></div>;
}

export function Settings({ device, themePreference, changeTheme, tab, setTab }: {
  tab: string; setTab: (tab: string) => void;
  device: Device; themePreference: ThemePreference; changeTheme: (preference: ThemePreference) => void;
}) {
  const editable = device.ready && !device.connected && !device.busy;
  async function choose(directory: boolean) {
    try {
      const path = await open(directory ? { directory: true, multiple: false } : { multiple: false, filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (typeof path === 'string') device.settingsChanged(directory ? { root: path } : { bindings: path });
    } catch (error) { device.report(`无法选择路径：${error}`); }
  }
  return <div className="detail-stack">
    <div className="subnav">{[['appearance','外观与窗口'],['hooks','Codex 接入'],['source','状态来源']].map(([key,name]) =>
      <button key={key} aria-pressed={key===tab} onClick={()=>setTab(key)}>{name}</button>)}</div>
    {tab==='appearance' && <><Card title="主题外观" caption="选择应用主题，自动保存到本机">
    <ThemePicker value={themePreference} change={changeTheme} />
    <p className="module-note">选择「跟随系统」后，Omi 会随 Windows 自动切换浅色和深色。</p>
  </Card><WindowSettings report={device.report} />
    <div className="section-head"><h2>Codex 监控</h2><button className="detail-link" onClick={()=>setTab('hooks')}>管理接入 →</button></div>
    <p className="note">{device.monitorUpdate?.message ?? '在 Codex 接入中检测采集组件、安装或修复 Hook。'}</p></>}
    {tab==='hooks' && <MonitorSetup device={device} />}
    {tab==='source' && <Card title="Codex 状态来源" caption="断开连接后可修改；监控沿用现有有效期与宿主校验">
    {([['root', '状态目录', true], ['bindings', '宿主绑定文件', false]] as const).map(([key, label, directory]) => <SettingRow key={key} title={label}>
      <Input aria-label={label} value={device.settings[key]} disabled={!editable} onChange={(_, data) => device.settingsChanged({ [key]: data.value })} />
      <Button icon={<FolderOpen20Regular />} disabled={!editable} onClick={() => void choose(directory)}>浏览</Button></SettingRow>)}
    <p className="module-note">监控期间延续已确认的运行与等待状态，收到结束事件后显示完成灯效；持续核对宿主进程。传输有效期 30 秒，保留既有余量；来源异常使用设备监控配置，断联关灯。</p>
  </Card>}</div>;
}
