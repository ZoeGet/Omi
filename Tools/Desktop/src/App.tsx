import { useState, type CSSProperties } from 'react';
import { Button, FluentProvider } from '@fluentui/react-components';
import { pages, Sidebar, Toolbar } from './Navigation';
import { useDevice } from './backend';
import { useLocalLight } from './useLocalLight';
import { Overview } from './Overview';
import { LocalLights } from './LocalLights';
import { MonitorLights } from './MonitorLights';
import { Pairing } from './Pairing';
import { Diagnostics } from './Activity';
import { Settings } from './Settings';
import { useAppTheme } from './theme';
import type { Device } from './Surface';
import { SidebarResize } from './SidebarResize';
import { MonitorSetup } from './MonitorSetup';
export default function App() {
  const device = useDevice();
  const appearance = useAppTheme();
  return <Desktop device={device} appearance={appearance} />;
}

export function Desktop({ device, appearance: { dark, theme, preference, setPreference } }: { device: Device; appearance: ReturnType<typeof useAppTheme> }) {
  const [page, setPage] = useState('overview');
  const [setupChecked, setSetupChecked] = useState(() => {
    try { return localStorage.getItem('omi.monitorSetup.dismissed') === '1'; }
    catch { return false; }
  });
  function dismissSetup() {
    setSetupChecked(true);
    try { localStorage.setItem('omi.monitorSetup.dismissed', '1'); }
    catch {
      //  存储不可用时仍允许本次收起 / Allow dismissal for this session when storage is unavailable
    }
  }
  const [sidebarWidth, setSidebarWidth] = useState(204);
  const { light, lightEdited, changeLight, changeBrightness, adjusting } = useLocalLight(device);
  const [tab, setTab] = useState('appearance');
  function navigate(id: string) {
    if (['settings','hooks','source'].includes(id)) {
      setTab(id === 'settings' ? 'appearance' : id);
      setPage('settings');
    } else setPage(id);
  }
  const heading = pages.find(item => item.id === page)!;
  const active = device.ready && device.connected && !device.busy;
  return <FluentProvider theme={theme} className="app-provider" style={{ colorScheme: dark ? 'dark' : 'light' }}>
    <div className="shell" data-theme={dark ? 'dark' : 'light'} style={{ '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}>
      <Sidebar device={device} page={page} navigate={navigate} />
      <SidebarResize minimum={150} width={sidebarWidth} change={setSidebarWidth} />
      <div className="workspace">
        <Toolbar device={device} navigate={navigate} />
        <main key={page} id="page-content" data-page={page}><div className="content">
          {page !== 'overview' && <div className="page-heading"><h1>{heading.title}</h1></div>}
          {device.monitorUpdate && device.monitorUpdate.state !== 'ready' && <section role="alert" className="card monitor-update-notice">
            <h2>Codex 监控需要确认</h2><p>{device.monitorUpdate.message}</p>
            <div className="button-row"><Button onClick={() => navigate('hooks')}>查看监控设置</Button></div>
          </section>}
          {page === 'overview' && <>{!setupChecked && !device.demo && <MonitorSetup device={device} firstRun completed={dismissSetup} />}<Overview device={device} light={light} edited={lightEdited} change={changeLight} adjust={changeBrightness} adjusting={adjusting} navigate={navigate} /></>}
          {page === 'lights' && <LocalLights device={device} draft={light} edited={lightEdited} change={changeLight} />}
          {page === 'monitor-lights' && <MonitorLights key={`${device.endpoint}-${device.connected}`} profile={device.snapshot.monitorProfile}
            brightnessLimit={device.snapshot.brightnessLimit}
            enabled={active && Boolean(device.snapshot.state)} connected={device.connected} supported={Boolean(device.snapshot.operations?.includes('monitorProfile'))}
            demo={device.demo} save={profile => void device.send('monitor-profile', profile)} read={() => void device.send('monitor-profile-read')} />}
          {page === 'pairing' && <Pairing device={device} navigate={navigate} />}
          {page === 'diagnostics' && <Diagnostics device={device} navigate={navigate} />}
          {page === 'settings' && <Settings tab={tab} setTab={setTab} device={device} themePreference={preference} changeTheme={setPreference} />}
        </div></main>
        <footer className="app-notice" aria-live="polite"><span className="notice-dot" />{device.notice}</footer>
      </div>
    </div>
  </FluentProvider>;
}
