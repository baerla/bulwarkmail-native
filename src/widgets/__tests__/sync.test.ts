import { afterEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ BulwarkWidgets: undefined as undefined | { refreshInBackground: () => Promise<boolean> } }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: {}, NativeModules: native }));

const refreshSnapshot = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../build', () => ({ refreshSnapshot, readRegistry: vi.fn() }));
vi.mock('../render', () => ({ hasPlacedWidgets: vi.fn(async () => true), redrawAll: vi.fn(async () => undefined) }));
vi.mock('../state', () => ({ replaceAll: vi.fn() }));

const { handleAppState } = await import('../sync');

async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

afterEach(() => {
  vi.useRealTimers();
  refreshSnapshot.mockClear();
  native.BulwarkWidgets = undefined;
});

describe('widget sync', () => {
  it('queues the expedited refresh job when the app goes to the background', async () => {
    vi.useFakeTimers();
    const refreshInBackground = vi.fn(async () => true);
    native.BulwarkWidgets = { refreshInBackground };
    handleAppState('background');
    await settle();
    expect(refreshInBackground).toHaveBeenCalledTimes(1);
    // The job runs the refresh headlessly; the backgrounded app never fetches in place.
    expect(refreshSnapshot).not.toHaveBeenCalled();
  });

  it('does not fetch in place when the job could not be queued', async () => {
    vi.useFakeTimers();
    native.BulwarkWidgets = { refreshInBackground: vi.fn(async () => false) };
    handleAppState('background');
    await settle();
    expect(refreshSnapshot).not.toHaveBeenCalled();
  });

  it('does not fetch in place without the native module either', async () => {
    vi.useFakeTimers();
    handleAppState('background');
    await settle();
    expect(refreshSnapshot).not.toHaveBeenCalled();
  });

  it('leaves the app coming back to the scheduled refreshes', async () => {
    vi.useFakeTimers();
    const refreshInBackground = vi.fn(async () => true);
    native.BulwarkWidgets = { refreshInBackground };
    handleAppState('active');
    await settle();
    expect(refreshInBackground).not.toHaveBeenCalled();
    expect(refreshSnapshot).not.toHaveBeenCalled();
  });
});
