// The refresh record: the last widget refresh's time, trigger and outcome
// (GLOSSARY: refresh record). Settings shows it so the user can see which
// trigger keeps the widgets current on their device. Headless-safe: only
// AsyncStorage, so the widget tasks can write it.

import AsyncStorage from '@react-native-async-storage/async-storage';

/** What started a widget refresh (GLOSSARY: refresh trigger). */
export const REFRESH_TRIGGERS = [
  'worker',
  'background',
  'push',
  'foreground',
  'launcher',
  'widget-added',
] as const;

export type RefreshTrigger = (typeof REFRESH_TRIGGERS)[number];

export interface RefreshRecord {
  at: number;
  trigger: RefreshTrigger;
  ok: boolean;
  error?: string;
}

const KEY = 'widgets:refresh-record';

export async function saveRefreshRecord(record: RefreshRecord): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // Settings then shows the previous record; a refresh must not fail over this.
  }
}

export async function loadRefreshRecord(): Promise<RefreshRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RefreshRecord>;
    if (typeof parsed.at !== 'number' || typeof parsed.ok !== 'boolean') return null;
    if (!REFRESH_TRIGGERS.includes(parsed.trigger as RefreshTrigger)) return null;
    return parsed as RefreshRecord;
  } catch {
    return null;
  }
}

/** The trigger a headless refresh was started with; anything unknown counts as the periodic job. */
export function triggerFrom(value: unknown): RefreshTrigger {
  return REFRESH_TRIGGERS.find((t) => t === value) ?? 'worker';
}
