import { describe, expect, it } from 'vitest';
import { applyEvents, backendUnavailable, type State, type WorkerEvent } from '../../src/deviceEvents';

const initial: State = { ready: true, connected: false, busy: false, demo: false, ports: [],
  settings: { port: '', root: '', bindings: '' }, snapshot: {}, notice: '', logs: [] };
const connect: WorkerEvent = { kind: 'connected', transport: 'usb', port: 'COM4' };
const status: WorkerEvent = { kind: 'status', weeklyQuota: { remaining: 0, resetsAt: null },
  state: { displayStatus: 'working', mode: 'monitor', leaseActive: true }, diagnostics: { lastRoundTripMs: 7 } };
const ack: WorkerEvent = { kind: 'command', command: 'light', ok: true };

describe('device event lifetime', () => {
  it('ignores stale status and acknowledgements during recovery', () => {
    const connected = applyEvents(initial, [connect, status]);
    expect(connected.snapshot.weeklyQuota?.remaining).toBe(0);
    const retry = applyEvents(connected, [{ kind: 'reconnecting', delay: 2, attempt: 1 }, ack, status]);
    expect(retry).toMatchObject({ busy: true, connected: false, reconnecting: true, samples: [] });
    expect(retry.snapshot).toEqual({});
    expect(retry.lightResult).toBeUndefined();
    const next = applyEvents(retry, [{ ...connect, transport: 'wifi', port: 'demo' }, status]);
    expect(next.connectionId).toBe(2);
    expect(next.transport).toBe('wifi');
    expect(next.samples).toHaveLength(1);
  });

  it('clears readback and ignores device events after release', () => {
    const released = applyEvents(initial, [connect, status, ack, { kind: 'disconnected', releaseConfirmed: true }]);
    expect(applyEvents(released, [status, ack, { kind: 'update-error', error: 'stale' }])).toEqual(released);
    expect(released.snapshot).toEqual({});
    expect(released.lightResult).toBeUndefined();
  });

  it('does not present a lost backend as a connected device', () => {
    const lost = backendUnavailable({ ...applyEvents(initial, [connect, status]), busy: true, lightResult: 'pending' }, 'closed');
    expect(lost).toMatchObject({ ready: false, busy: false, connected: false, lightResult: 'failed', samples: [] });
    expect(lost.snapshot).toEqual({});
  });
});
