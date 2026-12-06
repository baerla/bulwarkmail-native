// State that belongs to one placed widget rather than to the data: which
// message the triage card is showing. Keyed by the launcher's widget id and
// dropped when the widget is removed.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { accountOfKey } from './calendar-selection';
import type { WidgetLocalState } from './layouts/types';

const key = (widgetId: number) => `widgets:local:${widgetId}`;

export async function loadLocal(widgetId: number): Promise<WidgetLocalState> {
  try {
    const raw = await AsyncStorage.getItem(key(widgetId));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as WidgetLocalState) : {};
  } catch {
    return {};
  }
}

export async function saveLocal(widgetId: number, state: WidgetLocalState): Promise<void> {
  await AsyncStorage.setItem(key(widgetId), JSON.stringify(state));
}

export async function removeLocal(widgetId: number): Promise<void> {
  await AsyncStorage.removeItem(key(widgetId));
}

/** Every placed widget's state that was ever saved (for the calendars Custom selections need). */
export async function listLocals(): Promise<WidgetLocalState[]> {
  try {
    const keys = ((await AsyncStorage.getAllKeys()) as string[]).filter((k) => k.startsWith('widgets:local:'));
    if (keys.length === 0) return [];
    const out: WidgetLocalState[] = [];
    for (const k of keys) {
      const raw = await AsyncStorage.getItem(k);
      try {
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed && typeof parsed === 'object') out.push(parsed as WidgetLocalState);
      } catch {
        // skip a broken entry
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Drop a signed-out account's calendars from every widget's Custom selection
 * (the draw already ignores them; this keeps the stored lists from growing).
 */
export async function pruneAccountSelections(accountId: string): Promise<void> {
  try {
    const keys = ((await AsyncStorage.getAllKeys()) as string[]).filter((k) => k.startsWith('widgets:local:'));
    for (const k of keys) {
      const raw = await AsyncStorage.getItem(k);
      const local = raw ? (JSON.parse(raw) as WidgetLocalState) : null;
      const sel = local?.calendars as { mode?: unknown; calendars?: unknown } | undefined;
      if (!local || sel?.mode !== 'custom' || !Array.isArray(sel.calendars)) continue;
      const kept = sel.calendars.filter((c) => typeof c === 'string' && accountOfKey(c) !== accountId);
      if (kept.length === sel.calendars.length) continue;
      await AsyncStorage.setItem(k, JSON.stringify({ ...local, calendars: { mode: 'custom', calendars: kept } }));
    }
  } catch {
    // a broken entry is skipped; the draw filters unknown keys anyway
  }
}
