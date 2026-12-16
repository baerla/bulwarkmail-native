// The Android side of the widget refresh job (docs/adr/0002): a WorkManager
// job every 30 minutes while a widget is placed, and one expedited job when
// the app leaves the screen. The native module (BulwarkWidgetsModule) enqueues
// them; the job runs the BulwarkWidgetRefresh headless task. Headless-safe.

import { NativeModules, Platform } from 'react-native';

interface WidgetsNative {
  schedulePeriodic?: () => Promise<boolean>;
  cancelPeriodic?: () => Promise<boolean>;
  refreshInBackground?: () => Promise<boolean>;
}

function native(): WidgetsNative | undefined {
  if (Platform.OS !== 'android') return undefined;
  return NativeModules.BulwarkWidgets as WidgetsNative | undefined;
}

/** Keeps the 30-minute job for placed widgets (no-op when it already exists). */
export async function schedulePeriodicRefresh(): Promise<void> {
  await native()?.schedulePeriodic?.().catch(() => false);
}

/** Cancels the job once no widget is left on a home screen. */
export async function cancelPeriodicRefresh(): Promise<void> {
  await native()?.cancelPeriodic?.().catch(() => false);
}

/** Queues one expedited refresh job for the app leaving the screen. Resolves false if it could not be queued. */
export function requestBackgroundRefresh(): Promise<boolean> {
  return (native()?.refreshInBackground?.() ?? Promise.resolve(false)).catch(() => false);
}
