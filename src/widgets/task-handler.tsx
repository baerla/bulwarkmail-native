// Entry point of the headless task react-native-android-widget starts for
// every widget event (added, periodic update, resize, removed, tap). It can
// run in a cold JS runtime with no UI, so it only touches the stored snapshot
// and the widgets' own JMAP code.

import { Platform } from 'react-native';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { handleWidgetAction } from './actions';
import { refreshSnapshot } from './build';
import { removeLocal } from './local-state';
import { cancelPeriodicRefresh, schedulePeriodicRefresh } from './refresh-job';
import { drawOne, hasPlacedWidgets, invalidatePlacedCache, redrawAll } from './render';
import { loadSnapshot } from './snapshot';

/**
 * A snapshot younger than this is drawn as it is; older ones trigger a fetch.
 * Short, because the launcher's own update only comes every 30 minutes and
 * the job (docs/adr/0002) is what keeps the data current.
 */
const FRESH_MS = 90 * 1000;

export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  const { widgetInfo, widgetAction, clickAction, clickActionData, renderWidget } = props;
  const name = widgetInfo.widgetName;

  switch (widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      if (widgetAction === 'WIDGET_ADDED') {
        invalidatePlacedCache();
        // The first widget starts the 30-minute job (a no-op for the next ones).
        if (Platform.OS === 'android') await schedulePeriodicRefresh();
      }
      renderWidget(await drawOne(name, widgetInfo));
      if (widgetAction === 'WIDGET_RESIZED') return;
      const stored = await loadSnapshot();
      if (stored && Date.now() - stored.generatedAt < FRESH_MS) return;
      // Every placed widget gets its own periodic update; they share one
      // refresh (see refreshSnapshot) and the redraws that follow collapse.
      await refreshSnapshot({ trigger: widgetAction === 'WIDGET_ADDED' ? 'widget-added' : 'launcher' });
      await redrawAll();
      return;
    }

    case 'WIDGET_DELETED':
      invalidatePlacedCache();
      await removeLocal(widgetInfo.widgetId);
      // The last widget gone: nothing is left to refresh.
      if (Platform.OS === 'android' && !(await hasPlacedWidgets(0))) await cancelPeriodicRefresh();
      return;

    case 'WIDGET_CLICK':
      if (clickAction) await handleWidgetAction(clickAction, clickActionData ?? {}, widgetInfo.widgetId);
      return;

    default:
      return;
  }
}
