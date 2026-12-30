// Keeps the widgets current while the app runs. The launcher only asks for an
// update every 30 minutes and pushes only announce new mail, so the app
// refreshes the snapshot itself whenever what the widgets show may have
// changed: mail or calendar data, the theme or clock settings, and when the
// app goes to the background (the most likely moment to glance at a widget).

import { AppState, Platform } from 'react-native';
import { readRegistry, refreshSnapshot } from './build';
import { requestBackgroundRefresh, schedulePeriodicRefresh } from './refresh-job';
import type { RefreshTrigger } from './refresh-record';
import { hasPlacedWidgets, redrawAll } from './render';
import { emptySnapshot } from './snapshot';
import { replaceAll } from './state';

/** Refreshes are spaced at least this far apart unless the app is leaving. */
const MIN_INTERVAL_MS = 45_000;

let timer: ReturnType<typeof setTimeout> | null = null;
let lastRun = 0;

async function run(): Promise<void> {
  timer = null;
  lastRun = Date.now();
  try {
    if (!(await hasPlacedWidgets())) return;
    // Something changed since a refresh already running started; join the next one.
    await refreshSnapshot({ after: 'change', trigger: 'foreground' });
    await redrawAll();
  } catch (err) {
    console.warn('[widgets] sync failed', err);
  }
}

function schedule(delayMs: number, urgent = false): void {
  const earliest = urgent ? 0 : Math.max(0, lastRun + MIN_INTERVAL_MS - Date.now());
  const wait = Math.max(delayMs, earliest);
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void run(); }, wait);
}

/**
 * Leaving the app is the most likely moment to glance at a widget, so the
 * widgets refresh right then. The refresh is an expedited WorkManager job
 * (docs/adr/0002) that runs the headless task of its own: React Native pauses
 * JS timers while the app is in the background, and fetch hands every
 * response over through a timer, so a refresh run by the backgrounded app
 * itself stalls at its first request. If Android does not queue the job, the
 * launcher's timer and the 30-minute job still refresh the widgets.
 */
export function handleAppState(next: string): void {
  if (next !== 'background') return;
  if (timer) clearTimeout(timer);
  timer = null;
  // iOS has no headless task to fetch in: hand the WidgetKit widget what the
  // app already has, which needs no network.
  if (Platform.OS === 'ios') {
    void redrawAll().catch(() => undefined);
    return;
  }
  void requestBackgroundRefresh();
}

/** Start following app state; returns the cleanup. No-op off Android and iOS. */
export function startWidgetSync(): () => void {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return () => {};
  const { useEmailStore } = require('../stores/email-store') as typeof import('../stores/email-store');
  const { useCalendarStore } = require('../stores/calendar-store') as typeof import('../stores/calendar-store');
  const { useSettingsStore } = require('../stores/settings-store') as typeof import('../stores/settings-store');

  // Widgets placed before this version (or after a reboot without a job) get the 30-minute job here.
  if (Platform.OS === 'android') {
    void hasPlacedWidgets(0).then((placed) => { if (placed) void schedulePeriodicRefresh(); });
  }
  schedule(8000, true);
  const unsubscribers = [
    useEmailStore.subscribe((state, prev) => {
      if (state.mailboxes !== prev.mailboxes || state.emails !== prev.emails) schedule(5000);
    }),
    useCalendarStore.subscribe((state, prev) => {
      if (state.events !== prev.events || state.tasks !== prev.tasks || state.calendars !== prev.calendars) schedule(8000);
      // Widgets on "Same as calendar view" follow the calendar screen's toggles.
      else if (state.hiddenCalendarIds !== prev.hiddenCalendarIds) schedule(1500);
    }),
    useSettingsStore.subscribe((state, prev) => {
      if (
        state.theme !== prev.theme
        || state.timeFormat !== prev.timeFormat
        || state.calendarTimeFormat !== prev.calendarTimeFormat
        || state.calendarFirstDayOfWeek !== prev.calendarFirstDayOfWeek
        || state.calendarTimeZone !== prev.calendarTimeZone
        || state.enableCalendarTasks !== prev.enableCalendarTasks
        || state.widgetOpacity !== prev.widgetOpacity
        || state.widgetOpacities !== prev.widgetOpacities
      ) {
        schedule(500, true);
      }
    }),
  ];
  const appState = AppState.addEventListener('change', handleAppState);
  return () => {
    for (const unsubscribe of unsubscribers) unsubscribe();
    appState.remove();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}

/** Wipe what the widgets show after the last account signed out. */
export async function signOutWidgets(): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
  // Signed out of every account, not merely offline or mid-switch.
  if ((await readRegistry()).accounts.length > 0) return;
  await replaceAll({ ...emptySnapshot(), generatedAt: Date.now() });
  await redrawAll();
}

/**
 * The headless refresh: the 30-minute job, the expedited job the app queues
 * when it leaves the screen, a push or a notification action. Skipped
 * entirely when no widget is placed.
 */
export async function refreshWidgetsInBackground(trigger: RefreshTrigger): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    if (!(await hasPlacedWidgets(0))) return;
    // Push and notification actions follow a change on the server, which a run
    // already in flight may have read before; they wait for the next run. The
    // periodic job and the app leaving the screen only need data: they join the
    // run in flight and record it under their own trigger.
    await refreshSnapshot(trigger === 'push' ? { after: 'change', trigger } : { trigger });
    await redrawAll();
  } catch (err) {
    console.warn('[widgets] background refresh failed', err);
  }
}
