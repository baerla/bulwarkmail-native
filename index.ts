// First: wraps react-native's Text for the reading font before any module
// copies it (src/theme/reading-font-text).
import './src/theme/reading-font-install';
// WebCrypto for PGP and S/MIME (#58), before openpgp or pkijs can load.
// Loads nothing native until first used.
import './src/lib/crypto/install-webcrypto';
import { createElement } from 'react';
import { AppRegistry } from 'react-native';
import { registerRootComponent } from 'expo';
import { registerWidgetConfigurationScreen, registerWidgetTaskHandler } from 'react-native-android-widget';

import { pushBackgroundTask } from './src/lib/push-background-task';
import { widgetTaskHandler } from './src/widgets/task-handler';
import { refreshWidgetsInBackground } from './src/widgets/sync';
import { triggerFrom } from './src/widgets/refresh-record';
import { perfMark } from './src/lib/perf-marks';

// Every import above has run: the bundle is loaded (performance harness).
perfMark('bundle-loaded');
import { markUiStarted } from './src/widgets/ui-presence';

// Runs in a fresh headless JS runtime when BulwarkPushTaskService is started
// from BulwarkMessagingService on an FCM data message. Must be registered
// before the native service tries to invoke the task. New mail also refreshes
// any home-screen widgets (a no-op when none are placed).
AppRegistry.registerHeadlessTask('BulwarkPushTask', () => async (data: Parameters<typeof pushBackgroundTask>[0]) => {
  await Promise.allSettled([pushBackgroundTask(data), refreshWidgetsInBackground('push')]);
});

// Notification quick actions (Mark as read, Delete): run without launching the app UI.
AppRegistry.registerHeadlessTask('BulwarkNotificationAction', () => async (data: unknown) => {
  const { handleNotificationAction } = require('./src/lib/push-background-task') as typeof import('./src/lib/push-background-task');
  await Promise.allSettled([handleNotificationAction(data), refreshWidgetsInBackground('push')]);
});

// Device sync (Android, #34): the contacts and calendar sync adapters run the
// sync engine through this task, headless or next to the UI. The engine is
// required on first use so an app start does not load it.
AppRegistry.registerHeadlessTask('BulwarkDeviceSync', () => async (data: import('./src/device-sync/types').RunPayload) => {
  const { runDeviceSyncTask } = require('./src/device-sync/task') as typeof import('./src/device-sync/task');
  await runDeviceSyncTask(data);
});

// Home-screen widgets (Android): every widget event runs this headless task.
registerWidgetTaskHandler(widgetTaskHandler);
// The calendar choice of the event widgets opens in its own activity and React
// root (WidgetConfigurationActivity). The screen is required when it first
// renders so this file, which a headless task evaluates too, loads no UI.
registerWidgetConfigurationScreen((props) => {
  const Screen = (require('./src/widgets/config/WidgetCalendarConfigScreen') as typeof import('./src/widgets/config/WidgetCalendarConfigScreen')).default;
  return createElement(Screen, props);
});
// The widgets' refresh (docs/adr/0002): the WorkManager job (BulwarkWidgetRefreshWorker)
// runs this with its trigger ('worker' or 'background') as data.
AppRegistry.registerHeadlessTask('BulwarkWidgetRefresh', () => (data?: { trigger?: unknown }) => refreshWidgetsInBackground(triggerFrom(data?.trigger)));

// A headless push task evaluates this file too, so App is required when the
// UI first renders instead of imported above: importing it here would load
// every screen, store and icon before the task could run.
function Root() {
  markUiStarted();
  const App = (require('./App') as typeof import('./App')).default;
  const { GestureHandlerRootView } = require('react-native-gesture-handler') as typeof import('react-native-gesture-handler');
  return createElement(GestureHandlerRootView, { style: { flex: 1 } }, createElement(App));
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => Root);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Root);
