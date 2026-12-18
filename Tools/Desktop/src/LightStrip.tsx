import { useEffect, useState } from 'react';

const cycles: Record<string, number> = { rainbow: 7200, breathe: 3000, sweep: 3600, centerExpand: 4200 };
const ledCount = 15;
const lastPixel = ledCount - 1;
const center = lastPixel / 2;

const falloff = (distance: number, radius: number) => 0.5 * (1 + Math.cos(Math.PI * Math.min(1, distance / radius)));

//  按固件的周期和光晕曲线预览，不表示设备实时输出 / Preview firmware cycles and glow curves without claiming live device output
export function previewPixel(effect: string, index: number, elapsed: number) {
  const cycle = cycles[effect] ?? 1;
  const phase = (elapsed % cycle) / cycle;
  const pingPong = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
  let glow = 1;
  if (effect === 'breathe') glow = 0.04 + (0.5 - 0.5 * Math.cos(2 * Math.PI * phase)) * 0.96;
  if (effect === 'sweep') glow = 0.10 + 0.90 * falloff(Math.abs(index - lastPixel * pingPong), 7.2);
  if (effect === 'centerExpand') {
    const distance = Math.abs(Math.abs(index - center) - center * pingPong);
    glow = 0.22 + 0.78 * Math.max(falloff(distance, 1.25), falloff(distance, 3.8) * 0.34);
  }
  return {
    hue: ((Math.floor(phase * 256) + Math.floor(index * 256 / ledCount)) % 256) / 256 * 360,
    level: effect === 'off' ? 0 : (7 + glow * 248) / 255,
  };
}

export function LightStrip({ color, diffuse = false, effect = 'solid', brightness = 255 }: {
  color: string; diffuse?: boolean; effect?: string; brightness?: number;
}) {
  const [elapsed, setElapsed] = useState(0);
  const dark = effect === 'off' || brightness === 0;
  useEffect(() => {
    if (dark || !cycles[effect]) { setElapsed(0); return; }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let start: number | undefined, last: number;
    const tick = (now: number) => {
      start ??= now;
      if (now - last >= 32) { setElapsed(now - start); last = now; }
      frame = requestAnimationFrame(tick);
    };
    //  页面隐藏或系统要求减少动画时，停止逐帧计算 / Stop rendering frames while hidden or when reduced motion is requested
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
  if (diffuse && dark) return <div className="opal-strip" data-effect={effect} aria-label={label} />;
  const pixels = Array.from({ length: ledCount }, (_, index) => {
    const pixel = previewPixel(effect, index, elapsed);
    return { color: effect === 'rainbow' ? `hsl(${pixel.hue} 100% 50%)` : color, level: pixel.level };
  });
  if (diffuse) {
    //  在各光源中心之间插值，面板边缘延续两端颜色 / Interpolate between emitter centers and extend end colors to the edges
    const stops = pixels.map((pixel, i) =>
      `color-mix(in srgb, ${pixel.color} ${pixel.level * gain * 100}%, transparent) ${(i + 0.5) * 100 / ledCount}%`);
    return <div className="opal-strip" data-effect={effect} aria-label={label}>
      <div style={{ backgroundImage: `linear-gradient(90deg, ${stops.join(',')})` }} />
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
