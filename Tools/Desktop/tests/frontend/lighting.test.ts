import { describe, expect, it } from 'vitest';
import type { LightOutput } from '../../src/deviceEvents';
import { brightnessTarget, brightnessText, matchesDraft, rgbChannels, selectedDraft } from '../../src/lighting';

const saved = { effect: 'sweep', red: 15, green: 80, blue: 200, brightness: 24 };
const rainbow: LightOutput = { owner: 'local', source: 'none', effect: 'rainbow', status: '', reason: 'active',
  red: 0, green: 0, blue: 0, brightness: 16, remainingSeconds: -1 };

describe('local light selection and device commands', () => {
  it('shows the boot rainbow without overwriting the saved single color', () => {
    const snapshot = { lightOutput: rainbow, localPreset: saved };
    expect(selectedDraft(snapshot)).toEqual({ effect: 'rainbow', brightness: 16, color: '#0F50C8' });
    expect(brightnessText(16, 32)).toBe('50%');
    expect(brightnessTarget(snapshot, 21)).toEqual({ ...saved, effect: 'rainbow', brightness: 21 });
    expect(snapshot.localPreset.effect).toBe('sweep');
    expect(snapshot.localPreset.brightness).toBe(24);
  });

  it('uses the live rainbow even if a prior saved effect is still in the reply', () => {
    const snapshot = { lightOutput: { ...rainbow, source: 'usb' as const }, localPreset: saved };
    expect(brightnessTarget(snapshot, 18)).toEqual({ ...saved, effect: 'rainbow', brightness: 18 });
  });

  it('does not send a monitor color or readback metadata to the local controller', () => {
    const monitor: LightOutput = { ...rainbow, owner: 'monitor', effect: 'centerExpand', red: 255, source: 'wifi' };
    expect(brightnessTarget({ localPreset: saved, lightOutput: monitor }, 0)).toEqual({ ...saved, brightness: 0 });
    expect(brightnessTarget({ lightOutput: { ...monitor, owner: 'local' } }, 12)).toEqual({
      effect: 'centerExpand', red: 255, green: 0, blue: 0, brightness: 12,
    });
  });

  it('restores the preferred effect after manual off, old firmware boot or diagnostic timeout', () => {
    for (const reason of ['manual', 'boot', 'timeout'] as const) {
      const output = { ...rainbow, effect: 'off', reason, brightness: 0 };
      expect(brightnessTarget({ lightOutput: output, localPreset: saved, brightnessLimit: 16 }, 24))
        .toEqual({ ...saved, brightness: 16 });
    }
  });

  it('respects zero limits and coalesces only brightness on an existing target', () => {
    expect(brightnessTarget({ brightnessLimit: 0 }, 16).brightness).toBe(0);
    expect(brightnessTarget({ lightOutput: rainbow }, 7, saved)).toEqual({ ...saved, brightness: 7 });
    expect(brightnessTarget({}, 1)).toEqual({ effect: 'rainbow', red: 255, green: 255, blue: 255, brightness: 1 });
  });

  it('compares colors only when they are part of the effect', () => {
    const draft = selectedDraft({ localPreset: saved });
    expect(rgbChannels(draft.color)).toEqual({ red: 15, green: 80, blue: 200 });
    expect(matchesDraft(draft, { ...saved, red: 0 })).toBe(false);
    expect(matchesDraft({ ...draft, effect: 'rainbow', brightness: 16 }, rainbow)).toBe(true);
  });
});
