// The calendar view selection, kept per signed-in account: the store ids of
// the calendars the user hid in the calendar screen. It used to be one list
// for every account (v1), so hiding a calendar while signed in to one account
// hid a calendar of the same id in another, and the widgets could not tell
// whose list it was (see docs/adr/0001).
//
// AsyncStorage only, no store imports: the widget task reads other accounts'
// lists headlessly.

import AsyncStorage from '@react-native-async-storage/async-storage';

export const LEGACY_HIDDEN_KEY = 'webmail:calendar:hidden:v1';
export const HIDDEN_KEY_PREFIX = 'webmail:calendar:hidden:v2:';

export const hiddenKey = (registryAccountId: string) => `${HIDDEN_KEY_PREFIX}${registryAccountId}`;

function parseIds(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : null;
  } catch {
    return null;
  }
}

/**
 * The calendars hidden in the account's calendar view. Until the app has
 * migrated the old shared list (a widget refresh can run before the app is
 * opened after an update), that list stands in for the account's own.
 */
export async function readHidden(registryAccountId: string): Promise<string[]> {
  try {
    const own = parseIds(await AsyncStorage.getItem(hiddenKey(registryAccountId)));
    if (own) return own;
    return parseIds(await AsyncStorage.getItem(LEGACY_HIDDEN_KEY)) ?? [];
  } catch {
    return [];
  }
}

export async function writeHidden(registryAccountId: string, ids: string[]): Promise<void> {
  await AsyncStorage.setItem(hiddenKey(registryAccountId), JSON.stringify(ids));
}

/** Show every calendar of the account again (signed out, or its server was replaced). */
export async function forgetHidden(registryAccountId: string): Promise<void> {
  await AsyncStorage.removeItem(hiddenKey(registryAccountId));
}

/**
 * Hand the old shared list to every account that has no list of its own yet,
 * then drop it, so each account starts with the view it had. Accounts signed
 * in later start with nothing hidden. Safe to run again: once the shared list
 * is gone it does nothing. With no accounts yet the list is kept for the
 * first one.
 */
export async function migrateLegacyHidden(registryAccountIds: string[]): Promise<void> {
  const legacy = parseIds(await AsyncStorage.getItem(LEGACY_HIDDEN_KEY));
  if (legacy === null) {
    // Unreadable leftovers go too; nothing can be carried over from them.
    if (await AsyncStorage.getItem(LEGACY_HIDDEN_KEY)) await AsyncStorage.removeItem(LEGACY_HIDDEN_KEY);
    return;
  }
  if (registryAccountIds.length === 0) return;
  for (const id of registryAccountIds) {
    if ((await AsyncStorage.getItem(hiddenKey(id))) === null) await writeHidden(id, legacy);
  }
  await AsyncStorage.removeItem(LEGACY_HIDDEN_KEY);
}
