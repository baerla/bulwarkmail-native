import { AppState, NativeModules } from 'react-native';

export const APP_LOCK_GRACE_OPTIONS = [0, 30, 60, 300, 900] as const;
export type AppLockGraceSeconds = (typeof APP_LOCK_GRACE_OPTIONS)[number];

export interface AppLockAvailability {
  available: boolean;
  hasBiometric: boolean;
  hasDeviceCredential: boolean;
}

interface BulwarkAppLockNative {
  initialAppLockEnabled?: boolean;
  isAvailable(): Promise<AppLockAvailability>;
  isEnabled?(): Promise<boolean>;
  guardWindows?(enabled: boolean, color: string): void;
  revealWindows?(): void;
  authenticate(title: string, subtitle: string): Promise<boolean>;
  setAppLockEnabled(enabled: boolean): Promise<void>;
}

let activeAuthCount = 0;
let lastAuthEndedAt = 0;
const AUTH_DISMISS_GRACE_MS = 1000;

function nativeModule(): BulwarkAppLockNative | null {
  const mod = NativeModules?.BulwarkAppLock as Partial<BulwarkAppLockNative> | undefined;
  if (!mod || typeof mod.isAvailable !== 'function' || typeof mod.authenticate !== 'function') {
    return null;
  }
  return mod as BulwarkAppLockNative;
}

/**
 * Whether returning from the background should lock the app again.
 * A backward clock jump locks conservatively when a grace window is set.
 */
export function shouldLockAfterBackground(
  enabled: boolean,
  graceSeconds: number,
  backgroundedAt: number | null,
  now: number,
): boolean {
  if (!enabled || backgroundedAt === null) return false;
  if (graceSeconds <= 0) return true;
  if (now < backgroundedAt) return true;
  return now - backgroundedAt >= graceSeconds * 1000;
}

export async function isAppLockAvailable(): Promise<AppLockAvailability> {
  const mod = nativeModule();
  if (!mod) return { available: false, hasBiometric: false, hasDeviceCredential: false };
  try {
    const result = await mod.isAvailable();
    return {
      available: !!result?.available,
      hasBiometric: !!result?.hasBiometric,
      hasDeviceCredential: !!result?.hasDeviceCredential,
    };
  } catch {
    return { available: false, hasBiometric: false, hasDeviceCredential: false };
  }
}

export function getInitialAppLockEnabled(): boolean {
  return Boolean(nativeModule()?.initialAppLockEnabled);
}

export function isDeviceAuthInProgress(now = Date.now()): boolean {
  return activeAuthCount > 0 || (lastAuthEndedAt > 0 && now - lastAuthEndedAt < AUTH_DISMISS_GRACE_MS);
}

/**
 * Forget prompts that can't answer any more: the screen they were on is gone,
 * and Android never settles their promise.
 */
export function forgetDevicePrompts(): void {
  activeAuthCount = 0;
  lastAuthEndedAt = 0;
}

/**
 * Whether an app state change means the user may be leaving the app.
 * 'background' always counts, also with a prompt open: a prompt that never
 * settles would otherwise keep the app from locking again, and a successful
 * unlock clears what was recorded. 'inactive' is what a prompt itself causes
 * on iOS, also while it closes.
 */
export function isLeavingApp(next: string, now = Date.now()): boolean {
  if (next === 'active') return false;
  return next === 'background' || !isDeviceAuthInProgress(now);
}

/** The setting as stored now, for a React root without the settings store. */
export async function readAppLockEnabled(): Promise<boolean> {
  const enabled = await nativeModule()?.isEnabled?.();
  return enabled ?? getInitialAppLockEnabled();
}

export async function authenticateDevice(title: string, subtitle: string): Promise<boolean> {
  const mod = nativeModule();
  if (!mod) return false;
  activeAuthCount += 1;
  try {
    return await mod.authenticate(title, subtitle);
  } finally {
    activeAuthCount = Math.max(0, activeAuthCount - 1);
    lastAuthEndedAt = Date.now();
  }
}

export function resetDeviceAuthStateForTest(): void {
  activeAuthCount = 0;
  lastAuthEndedAt = 0;
}

// Where the lock stands, for code outside the gate. Unset until the gate (or a
// waiter) first asks; the native flag then says whether the app starts locked.
let lockEnabled: boolean | null = null;
let lockedNow: boolean | null = null;
const lockListeners = new Set<() => void>();

/** Told by AppLockGate; `enabled` and `locked` change together with what it draws. */
export function setAppLockState(state: { enabled?: boolean; locked?: boolean }): void {
  if (state.enabled !== undefined) lockEnabled = state.enabled;
  if (state.locked !== undefined) lockedNow = state.locked;
  for (const listener of [...lockListeners]) listener();
}

function mustHold(): boolean {
  if (lockedNow ?? getInitialAppLockEnabled()) return true;
  // Android delivers a link or tap before the app is active again, so before
  // the gate has decided whether the return locks it.
  const away = AppState.currentState === 'background' || AppState.currentState === 'inactive';
  return away && (lockEnabled ?? getInitialAppLockEnabled());
}

/**
 * Resolves once nothing is behind the lock. Links and notification taps wait
 * here: what they open is often a Modal, which Android draws above the lock.
 */
export function whenUnlocked(): Promise<void> {
  if (!mustHold()) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (mustHold()) return;
      lockListeners.delete(check);
      subscription.remove();
      resolve();
    };
    // Deferred, so the gate's own AppState listener has run first.
    const subscription = AppState.addEventListener('change', () => { setTimeout(check, 0); });
    lockListeners.add(check);
  });
}

export function resetAppLockStateForTest(): void {
  lockEnabled = null;
  lockedNow = null;
  lockListeners.clear();
}

/**
 * Android: what MainActivity does with its windows while the app is away
 * (AppLockWindowGuard). With the lock `enabled` they are covered when they stop,
 * until revealWindows, and the switcher gets no snapshot.
 */
export function guardWindows(enabled: boolean, color: string): void {
  nativeModule()?.guardWindows?.(enabled, color);
}

export function revealWindows(): void {
  nativeModule()?.revealWindows?.();
}

/** Keep the native lock flag in sync so Android redacts lock-screen mail notifications. */
export async function syncNativeAppLockEnabled(enabled: boolean): Promise<void> {
  const mod = nativeModule();
  if (!mod || typeof mod.setAppLockEnabled !== 'function') return;
  try {
    await mod.setAppLockEnabled(enabled);
  } catch {
    // Non-fatal: the in-app lock gate still enforces appLockEnabled.
  }
}
