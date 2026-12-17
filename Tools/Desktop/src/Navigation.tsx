import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Home20Regular, Lightbulb20Regular, Settings20Regular, Pulse20Regular, DataLine20Regular,
  Wifi120Regular, Search20Regular, Alert20Regular, ChevronDown16Regular, Dismiss20Regular } from '@fluentui/react-icons';
import { TitleBar } from './TitleBar';
import type { Device } from './Surface';
import { version } from '../package.json';
import appIcon from '../src-tauri/icons/256x256.png';

export const pages = [
  { id: 'overview', title: '设备概览', icon: <Home20Regular />, keywords: 'USB 串口 会话 Codex 监控 模式切换 设备信息' },
  { id: 'lights', title: '灯光与灯效', icon: <Lightbulb20Regular />, keywords: '本地 彩虹 亮度 颜色 呼吸 关灯' },
  { id: 'monitor-lights', title: '监控灯效', icon: <Pulse20Regular />, keywords: '规则 状态 运行 等待操作' },
  { id: 'pairing', title: '无线配对', icon: <Wifi120Regular />, keywords: 'WiFi Wi-Fi IP 绑定 地址 移除' },
  { id: 'diagnostics', title: '连接诊断', icon: <DataLine20Regular />, keywords: '日志 记录 通信 延迟 检测 自检' },
  { id: 'settings', title: '设置', icon: <Settings20Regular />, keywords: '主题 外观 深色 浅色 窗口 托盘' },
];
type Navigation = { device: Device; navigate: (page: string) => void };

export function Sidebar({ device, navigate, page }: Navigation & { page: string }) {
  const { snapshot } = device;
  const monitoring = snapshot.monitorRequested && snapshot.weeklyQuotaSupported;
  const weekly = monitoring && snapshot.state?.monitorOutput === 'connected' ? snapshot.weeklyQuota : null;
  return <aside className="sidebar">
    <div className="brand"><svg viewBox="0 0 44 44" fill="none" aria-hidden="true"><g transform="rotate(32 22 22)" stroke="currentColor" strokeWidth="1.5">
      {[7,13,17].map(rx=><ellipse key={rx} cx="22" cy="22" rx={rx} ry="18"/>)}<path d="M5 22h34M22 4v36M7 14q15 5 30 0M7 30q15-5 30 0" strokeWidth="1"/></g>
      <ellipse cx="22" cy="22" rx="21" ry="9" transform="rotate(-28 22 22)" stroke="#346aff" strokeWidth="2"/></svg>
      <div><strong>Omi</strong><small>设备控制中心</small></div></div>
    <nav aria-label="主导航">{pages.map(item=><button key={item.id} className="nav" aria-current={page===item.id?'page':undefined}
      onClick={()=>navigate(item.id)}>{item.icon}{item.title}</button>)}</nav>
    <div className="sidebar-bottom">
      {monitoring && <section className="quota">
        <small>Codex 每周限额<Pulse20Regular /></small>
        <strong>本周剩余 {weekly?.remaining ?? '--'}%</strong>
        <div><i style={{width: (weekly?.remaining ?? 0)+'%'}} /></div>
        {weekly?.resetsAt && <small>{new Date(weekly.resetsAt*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})} 重置</small>}
      </section>}
      <button className="account" onClick={()=>navigate('settings')}><img src={appIcon} alt=""/><span>Omi 桌面端<small>v{version}</small></span>···</button>
    </div>
  </aside>;
}

export function Popup({title,close,children}: {title:string;close:()=>void;children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} className="popup" aria-label={title} onClose={close}>
    <div className="section-head"><h2>{title}</h2><button aria-label="关闭弹窗" onClick={close}><Dismiss20Regular /></button></div>
    {children}
  </dialog>;
}

const destinations = [...pages,
  {id:'hooks',title:'Codex 接入',icon:<Pulse20Regular/>,keywords:'Hook 组件 安装 修复 检测'},
  {id:'source',title:'状态来源',icon:<Settings20Regular/>,keywords:'绑定文件 目录 路径'}];
export function Toolbar({device,navigate}:Navigation) {
  const [panel,show] = useState('');
  const [query,search] = useState('');
  const [index,select] = useState(0);
  const found = destinations.filter(p=>(p.title+' '+p.keywords).toLowerCase().includes(query.trim().toLowerCase()));
  const openSearch = ()=>{search('');select(0);show('搜索页面与功能');};
  useEffect(()=>{
    function key(e:KeyboardEvent) {
      if (e.ctrlKey && e.key.toLowerCase()==='k' && !document.querySelector('dialog[open],[role="dialog"]')) {
        e.preventDefault();openSearch();
      }
    }
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  },[]);
  const go = (id:string)=>{show('');navigate(id);};
  const label = device.demo ? '演示模式' : device.reconnecting ? '正在重连' : device.connected ?
    (device.transport==='wifi'?'Wi-Fi':'USB')+' · '+(device.endpoint?.replace(/^wss:\/\//,'').split('/')[0] || '已连接') : '未连接';
  return <header className="toolbar">
    <button className="search" onClick={openSearch}><Search20Regular />搜索页面与功能 <kbd>Ctrl K</kbd></button>
    <div className="drag" data-tauri-drag-region="deep"/>
    <button className="transport" onClick={()=>show('设备连接')}><i className={device.connected?'online':''}/>{label}<ChevronDown16Regular /></button>
    <button aria-label="最近操作" onClick={()=>show('最近操作')}><Alert20Regular /></button>
    <TitleBar icon={appIcon} />
    {panel && <Popup title={panel} close={()=>show('')}>
      {panel==='搜索页面与功能'? <>
        <input className="query" autoFocus aria-label="搜索" placeholder="输入功能名称" value={query} onChange={e=>{search(e.target.value);select(0);}}
          onKeyDown={e=>{
            if (!found.length || e.nativeEvent.isComposing) return;
            if(e.key==='Enter')go(found[index].id);
            if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();select((index+(e.key==='ArrowDown'?1:-1)+found.length)%found.length);}
          }}/>
        {found.map((item,i)=><button className={'destination'+(i===index?' current':'')} key={item.id} onClick={()=>go(item.id)}>{item.icon}{item.title}</button>)}
        {!found.length && <p>未找到匹配的功能</p>}</> :
      panel==='设备连接'? <><p>{label}</p><button className="destination" onClick={()=>go('overview')}>设备概览与连接</button>
        <button className="destination" onClick={()=>go('pairing')}>管理无线配对</button>
        {(device.connected||device.reconnecting) && <button className="destination" disabled={device.busy&&!device.reconnecting}
          onClick={()=>{show('');void device.send('disconnect');}}>{device.reconnecting?'取消重连':'断开连接'}</button>}</> :
      <>{device.logs.slice(-6).reverse().map((row,i)=><p className="log-line" key={i}>{row}</p>)}
        {!device.logs.length && <p>暂无操作记录</p>}<button className="destination" onClick={()=>go('diagnostics')}>查看全部记录</button></>}
    </Popup>}
  </header>;
}
