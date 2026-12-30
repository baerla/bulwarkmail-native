import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  appState: 'active',
  initialEnabled: false,
  listeners: new Set<() => void>(),
}));

vi.mock('react-native', () => ({
  AppState: {
    get currentState() { return state.appState; },
    addEventListener: (_: string, listener: () => void) => {
      state.listeners.add(listener);
      return { remove: () => state.listeners.delete(listener) };
    },
  },
  NativeModules: {
    BulwarkAppLock: {
      get initialAppLockEnabled() { return state.initialEnabled; },
      isAvailable: async () => ({}),
      authenticate: async () => true,
    },
  },
}));

import { resetAppLockStateForTest, setAppLockState, whenUnlocked } from '../app-lock';

function changeAppState(next: string) {
  state.appState = next;
  for (const listener of [...state.listeners]) listener();
}

function track() {
  const done = vi.fn();
  void whenUnlocked().then(done);
  return done;
}

const settle = () => vi.advanceTimersByTimeAsync(1);

describe('whenUnlocked', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    state.appState = 'active';
    state.initialEnabled = false;
    state.listeners.clear();
    resetAppLockStateForTest();
  });
  afterEach(() => { vi.useRealTimers(); });

  it('lets through at once without the lock, also from the background', async () => {
    state.appState = 'background';
    const done = track();
    await settle();
    expect(done).toHaveBeenCalled();
  });

  it('holds from a cold start until the gate unlocks', async () => {
    state.initialEnabled = true;
    const done = track();
    await settle();
    expect(done).not.toHaveBeenCalled();
    setAppLockState({ enabled: true, locked: true });
    await settle();
    expect(done).not.toHaveBeenCalled();
    setAppLockState({ locked: false });
    await settle();
    expect(done).toHaveBeenCalled();
    expect(state.listeners.size).toBe(0);
  });

  it('holds a tap that arrives before the app is active, while the return locks it', async () => {
    setAppLockState({ enabled: true, locked: false });
    state.appState = 'background';
    const done = track();
    // The gate's listener runs for the same change and locks.
    state.listeners.add(() => setAppLockState({ locked: true }));
    changeAppState('active');
    await settle();
    expect(done).not.toHaveBeenCalled();
    setAppLockState({ locked: false });
    await settle();
    expect(done).toHaveBeenCalled();
  });

  it('lets a tap through once active when the grace time has not run out', async () => {
    setAppLockState({ enabled: true, locked: false });
    state.appState = 'background';
    const done = track();
    await settle();
    expect(done).not.toHaveBeenCalled();
    changeAppState('active');
    await settle();
    expect(done).toHaveBeenCalled();
  });
});
