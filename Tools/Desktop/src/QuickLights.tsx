import { brightnessCeiling, brightnessText } from './brightness';
import { ChevronRight16Regular, WeatherSunny20Regular } from '@fluentui/react-icons';
import { lightControls, type LightDraft } from './LocalLights';
import { effectLabels, type Device } from './Surface';

const glyphs: Record<string, string> = {
  breathe: 'M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4',
  sweep: 'M3 8h17l-4-4m5 12H4l4 4',
  centerExpand: 'M9 8a5 5 0 0 0 0 8m6-8a5 5 0 0 1 0 8M6 5a9 9 0 0 0 0 14M18 5a9 9 0 0 1 0 14M12 11v2',
};

export type QuickProps = {
  device: Device; light: LightDraft; navigate: (page: string) => void;
  change?: (light: LightDraft) => void; edited?: boolean;
};

export function QuickLights({ device, light, change, edited, navigate }: QuickProps) {
  const { editable, applied, apply, monitoring } = lightControls(device, light);
  const limit = brightnessCeiling(device.snapshot.brightnessLimit);
  const output = device.snapshot.lightOutputSupported ? device.snapshot.lightOutput : device.snapshot.lastLight;
  const lit = Boolean(device.snapshot.state && output && output.effect !== 'off' && output.brightness);
  const pending = edited && !applied;
  function togglePower() {
    if (lit) {
      apply({ ...light, effect: 'off' });
    } else {
      const next = light.effect === 'off' ? { ...light, effect: 'rainbow' } : light;
      if (light.effect === 'off') change?.(next);
      apply(next);
    }
  }
  const canLight = limit > 0 && light.brightness > 0 && (light.effect === 'rainbow' || light.effect === 'off' || light.color !== '#000000');
  const changeEffect = (effect: string) => change?.({ ...light, effect });
  return <section className="card quick-lights">
    <div className="control-heading"><h2>灯光控制</h2>
      <button className="quick-power" type="button" role="switch" aria-label="灯光开关" aria-checked={lit}
        disabled={!editable || (!lit && !canLight) || (device.snapshot.lightOutputSupported && !output)}
        title={lit ? '关闭设备灯光' : '应用当前设置并点亮'}
        onClick={togglePower} />
    </div>
    <div className="quick-effects" role="group" aria-label="本地灯效">
      {Object.entries(effectLabels).filter(([id]) => id !== 'off').map(([id, name]) =>
        <button key={id} disabled={!editable} aria-pressed={light.effect === id} onClick={() => changeEffect(id)}>
          {id === 'solid' ? <WeatherSunny20Regular /> : id === 'rainbow' ? <i className="spectrum" /> :
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d={glyphs[id]}/></svg>}
          {name.replace(/灯$/, '')}
        </button>)}
    </div>
    <div className="quick-level"><strong>亮度</strong><span><b>{brightnessText(light.brightness, limit)}</b></span></div>
    <div className="quick-range"><WeatherSunny20Regular /><input type="range" aria-label="灯光亮度" aria-valuetext={brightnessText(light.brightness, limit)}
      value={light.brightness} min={0} max={limit} disabled={!editable || !limit}
      style={{ backgroundSize: `${limit ? light.brightness / limit * 100 : 0}% 100%` }}
      onChange={event => change?.({ ...light, brightness: event.target.valueAsNumber })}/><WeatherSunny20Regular /></div>
    <div className="quick-footer">
      {monitoring ? '监控中，切回本地后可调灯' : pending && editable ?
        <button className="apply-quick" onClick={() => apply()}>应用灯光设置</button> :
        light.effect === 'rainbow' ? '彩虹自动变色' : light.effect === 'off' ? '关闭灯光' : light.color}
      <button className="detail-link" onClick={() => navigate('lights')}>灯效详情<ChevronRight16Regular /></button>
    </div>
  </section>;
}
