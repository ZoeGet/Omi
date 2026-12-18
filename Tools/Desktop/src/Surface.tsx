import type { ReactNode } from 'react';
import { WeatherSunny20Regular, Power20Regular, ArrowSwap20Regular, DataBarVertical20Regular, Pulse20Regular } from '@fluentui/react-icons';
import { Button } from '@fluentui/react-components';
import type { useDevice } from './backend';

export type Device = ReturnType<typeof useDevice>;
export type PageProps = { device: Device; navigate: (page: string) => void };

export function Card({ title, caption, children, className = '' }: {
  title: string; caption?: string; children: ReactNode; className?: string;
}) {
  return <section className={`card ${className}`}>
    <div className="module-heading"><h2>{title}</h2>{caption && <p className="caption">{caption}</p>}</div>
    {children}
  </section>;
}

export function SettingRow({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <div className="setting-row"><div className="setting-copy"><h3>{title}</h3>{description && <p>{description}</p>}</div>
    <div className="setting-control">{children}</div></div>;
}

export function ColorField({ label, value, disabled, rainbow, onChange }: { label: string; value: string; disabled: boolean; rainbow: boolean; onChange: (color: string) => void }) {
  const locked = disabled || rainbow;
  return <label className={`color-picker ${locked ? 'disabled' : ''}`}>
    <input type="color" aria-label={label} value={value} disabled={locked} className={rainbow ? 'rainbow-color' : undefined}
      onChange={event => { if (!locked) onChange(event.target.value.toUpperCase()); }} />
    <span>{rainbow ? '彩虹自动变色' : value}</span>
  </label>;
}

export const effectLabels: Record<string, string> = { solid: '常亮', rainbow: '彩虹', breathe: '呼吸灯', sweep: '跑马灯', centerExpand: '扩散灯', off: '关闭灯光' };
const effectIcons: Record<string,ReactNode> = {
  solid: <WeatherSunny20Regular />, rainbow: <i className="spectrum"/>, breathe: <DataBarVertical20Regular/>,
  sweep: <ArrowSwap20Regular/>, centerExpand: <Pulse20Regular/>, off: <Power20Regular/>,
};
export function EffectPicker({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (effect: string) => void }) {
  return <div className="effect-grid" role="group" aria-label="灯光效果">{Object.entries(effectLabels).map(([effect, title]) =>
    <Button key={effect} disabled={disabled} aria-pressed={value === effect} onClick={() => onChange(effect)}>{effectIcons[effect]}{title}</Button>)}</div>;
}
