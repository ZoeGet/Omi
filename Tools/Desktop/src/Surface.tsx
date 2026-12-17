import { useEffect, useState, type ReactNode } from 'react';
import { WeatherSunny20Regular, Power20Regular, ArrowSwap20Regular, DataBarVertical20Regular, Pulse20Regular } from '@fluentui/react-icons';
import { Button } from '@fluentui/react-components';
import type { useDevice } from './backend';
import { animatedLight, ledCount, previewPixel } from './lightPreview';

export type Device = ReturnType<typeof useDevice>;

export function Card({ title, caption, children, className = '' }: {
  title: string; caption?: string; children: ReactNode; className?: string;
}) {
  return <section className={`card ${className}`}>
    <div className="module-heading"><h2>{title}</h2>{caption && <p className="caption">{caption}</p>}</div>
    {children}
  </section>;
}

export function LightStrip({ color, diffuse = false, off = false, effect = 'solid', brightness = 255 }: {
  color: string; diffuse?: boolean; off?: boolean; effect?: string; brightness?: number;
}) {
  const [elapsed, setElapsed] = useState(0);
  const dark = off || effect === 'off' || brightness === 0;
  useEffect(() => {
    setElapsed(0);
    if (dark || !animatedLight(effect)) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let start: number | undefined;
    let last = -Infinity;
    const tick = (now: number) => {
      start ??= now;
      if (now - last >= 32) { setElapsed(now - start); last = now; }
      frame = requestAnimationFrame(tick);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      start = undefined;
      last = -Infinity;
      setElapsed(0);
      if (!reduced.matches && !document.hidden) frame = requestAnimationFrame(tick);
    };
    restart();
    reduced.addEventListener('change', restart);
    document.addEventListener('visibilitychange', restart);
    return () => {
      cancelAnimationFrame(frame);
      reduced.removeEventListener('change', restart);
      document.removeEventListener('visibilitychange', restart);
    };
  }, [effect, dark]);
  const label = dark ? '灯带预览：关闭' : `灯带预览：${effect === 'rainbow' ? '彩虹' : color}`;
  const gain = 0.65 + 0.35 * Math.sqrt(Math.max(0, Math.min(255, brightness)) / 255);
  const pixels = Array.from({ length: ledCount }, (_, index) => {
    const pixel = previewPixel(effect, index, elapsed);
    return { color: effect === 'rainbow' ? `hsl(${pixel.hue} 100% 50%)` : color, level: pixel.level };
  });
  if (diffuse) {
    //  在各光源中心之间插值，面板边缘延续两端颜色 / Interpolate between emitter centers and extend end colors to the edges
    const stops = dark ? [] : pixels.map((pixel, i) =>
      `color-mix(in srgb, ${pixel.color} ${pixel.level * gain * 100}%, transparent) ${(i + 0.5) * 100 / ledCount}%`);
    return <div className="opal-strip" data-effect={effect} aria-label={label}>
      {!dark && <div style={{ backgroundImage: `linear-gradient(90deg, ${stops.join(',')})` }} />}
    </div>;
  }
  return <div className="light-strip" data-dark={dark} aria-label={label} data-effect={effect}>
    {pixels.map((pixel, index) => <span key={index} style={{
      backgroundColor: dark ? 'var(--led-off)' : pixel.color, color: pixel.color,
      opacity: dark ? 1 : (0.3 + 0.7 * pixel.level) * gain,
      height: dark ? '8%' : (12 + 76 * pixel.level) + '%',
    }} />)}
  </div>;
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
