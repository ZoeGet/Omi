import { useId, useState } from 'react';
import { ChevronRight16Regular, Clock16Regular, Pulse20Regular, History20Regular } from '@fluentui/react-icons';
import { ConnectionCheck } from './ConnectionCheck';
import type { Device, PageProps } from './Surface';

const time = (at: number) => Number.isFinite(at) ? new Date(at).toLocaleTimeString('zh-CN', { hour12: false }) : '—';
const ms = (n?: number) => n == null ? '—' : Number(n.toFixed(1));

export function Sessions({ device, status }: { device: Device; status: string }) {
  const items = device.snapshot.activeSessions ?? [];
  return <section className="sessions">
    <div className="section-head"><h2>当前会话</h2>
      <span className="pill">{items.length > 0 && <span>{items.length} 个会话 · </span>}<span role="status">{status}</span></span></div>
    {items.length ? <div className="session-scroll"><table><thead><tr><th>会话名称</th><th>状态</th><th>最近更新</th></tr></thead>
      <tbody>{items.map(({ title, status: state, updatedAt }, index) => <tr key={index}>
        <td title={title}>{title}</td>
        <td>{state === 'waitingApproval' ? <span className="waiting"><Clock16Regular />等待操作</span> : <span><Pulse20Regular />运行中</span>}</td>
        <td>{updatedAt ? time(Date.parse(updatedAt)) : '—'}</td>
      </tr>)}</tbody></table></div> :
      <p className="placeholder">{status === '无任务 / 完成' ? '暂无进行中的任务' :
        !device.snapshot.taskScreenSupported ? '这台设备不支持显示会话列表' : '正在读取会话…'}</p>}
  </section>;
}

type Props = { device: Device; more?: () => void };
export function Activity({ device, more }: Props) {
  const [all, expand] = useState(false);
  const rows = (device.logs ?? []).slice(all ? 0 : -4).reverse();
  return <section className="activity">
    <div className="section-head"><h2>{more ? '最近操作' : '操作记录'}</h2>
      {(more || device.logs?.length > 4) && <button className="detail-link" onClick={more ?? (() => expand(!all))}>
        {more ? '全部记录' : all ? '收起' : '查看全部'}<ChevronRight16Regular /></button>}</div>
    {rows.length ? <div className={all ? 'expanded-log' : ''}><table>
      <thead><tr><th>{more ? '操作' : '内容'}</th><th>时间</th></tr></thead><tbody>{rows.map((row,i) => {
        const split = row.indexOf('  ');
        return <tr key={i}><td><div className="entry"><History20Regular /><span title={row}>{split < 0 ? row : row.slice(split+2)}</span></div></td>
          <td>{split < 0 ? '—' : row.slice(0,split)}</td></tr>;
      })}</tbody></table></div> : <p className="placeholder">暂无操作记录</p>}
  </section>;
}

export function Latency({ device, more }: Props) {
  const id = useId();
  const samples = device.samples ?? [];
  const max = Math.max(1, ...samples.map(v => v.ms));
  const x = (i: number) => 32 + 278 * i / Math.max(1,samples.length-1);
  const y = (v: number) => 120 - v / max * 106;
  const last = samples.length-1;
  const points = samples.map((sample, i) => [x(i), y(sample.ms)].join(',')).join(' ');
  const peak = device.snapshot.diagnostics?.maxRoundTripMs;
  return <section className="latency">
    <div className="section-head"><h2>通信延迟</h2>{more && <button className="detail-link" aria-label="查看连接诊断" onClick={more}>连接诊断<ChevronRight16Regular /></button>}</div>
    <div className="metric"><strong>{ms(samples[last]?.ms)} <small>ms</small></strong><small>最高延迟　{ms(peak)} ms</small></div>
    {samples.length ? <svg className="plot" viewBox="0 0 328 148" role="img" aria-label="最近往返时间，单位毫秒">
      <defs><linearGradient id={id} x2="0" y2="100%"><stop stopColor="currentColor" stopOpacity=".18"/><stop offset="1" stopColor="currentColor" stopOpacity=".01"/></linearGradient></defs>
      {[0,.25,.5,.75,1].map(k=><g key={k}><text x="27" y={y(max*k)+3} textAnchor="end">{ms(max*k)}</text>
        <path d={`M32 ${y(max*k)}H310`} stroke="var(--line)" strokeDasharray="3 4"/></g>)}
      <polygon points={`32,120 ${points} ${x(last)},120`} fill={`url(#${id})`}/>
      <polyline points={points} stroke="currentColor" strokeWidth="1.8" fill="none"/>
      <circle cx={x(last)} cy={y(samples[last].ms)} r="3.7" fill="currentColor" stroke="var(--bg)"/>
      {[...new Set([0,Math.floor(last/2),last])].map(i=><text key={i} x={x(i)} y="140" textAnchor="middle">{time(samples[i].at)}</text>)}
    </svg> : <p className="placeholder">连接后显示延迟</p>}
  </section>;
}

function Traffic({device}: Props) {
  const rows = device.samples ?? [];
  const last = rows[rows.length-1];
  const values = rows.slice(-40).map(v => v.ms);
  const high = Math.max(...values,1);
  const baseline = rows.length < 60 ? {status:0,other:0} : rows[0];
  const bars = Array.from({ length: 6 }, (_,i) => {
    const from = rows[Math.floor(i*rows.length/6)-1] ?? baseline, to = rows[Math.floor((i+1)*rows.length/6)-1] ?? baseline;
    return [Math.max(0,(to?.status ?? 0)-(from?.status ?? 0)),Math.max(0,(to?.other ?? 0)-(from?.other ?? 0))];
  });
  const max = Math.max(1,...bars.map(([a,b])=>a+b));
  return <div className="graphs"><Latency device={device}/>
    <section><div className="section-head"><h2>通信记录</h2></div><div className="metric"><strong>{last ? last.status+last.other : '—'} <small>次回复</small></strong></div>
    <div className="bars">{bars.map(([a,b],i)=><div key={i} title={`状态 ${a} 次，其他 ${b} 次`}><i style={{height:b/max*100+'%'}}/><i style={{height:a/max*100+'%'}}/></div>)}</div>
    <small>蓝色表示状态更新，紫色表示其他回复</small></section>
    <section><div className="section-head"><h2>延迟分布</h2></div><div className="metric"><strong>{values.length} <small>次采样</small></strong></div>
    <div className="heatmap">{Array.from({length:40},(_,i)=><i key={i} title={values[i] == null ? undefined : ms(values[i])+' ms'}
      style={values[i] == null ? {} : {background:`rgba(125,101,218,${.12+.65*values[i]/high})`}} />)}</div>
    <small>{values.length ? `${ms(Math.min(...values))} – ${ms(Math.max(...values))} ms` : '等待采样'}</small></section></div>;
}

export function Diagnostics({ device, navigate }: PageProps) {
  return <div className="detail-stack"><Traffic device={device}/>
    <div className="diagnosis"><Activity device={device} /><ConnectionCheck device={device} navigate={navigate} /></div>
  </div>;
}
