// Which calendars one placed widget shows: its widget calendar selection
// (GLOSSARY.md, docs/adr/0001). The snapshot holds the events of every
// calendar any widget needs; each widget keeps its own when it is drawn.

import type { WidgetLocalState } from './layouts/types';
import type { EventItem, WidgetSnapshot } from './snapshot';

export type WidgetCalendarSelection =
  | { mode: 'view' }
  | { mode: 'custom'; calendars: string[] };

/** Names one calendar across signed-in accounts: `<registry account>|<store calendar id>`. */
export function calendarKey(registryAccountId: string, storeCalendarId: string): string {
  return `${registryAccountId}|${storeCalendarId}`;
}

export function accountOfKey(key: string): string {
  const bar = key.indexOf('|');
  return bar < 0 ? key : key.slice(0, bar);
}

/** The selection stored in a widget's local state; "Same as calendar view" when it has none. */
export function selectionOf(local: WidgetLocalState | null | undefined): WidgetCalendarSelection {
  const raw = local?.calendars as { mode?: unknown; calendars?: unknown } | undefined;
  if (raw?.mode === 'custom' && Array.isArray(raw.calendars)) {
    return { mode: 'custom', calendars: raw.calendars.filter((k): k is string => typeof k === 'string') };
  }
  return { mode: 'view' };
}

/** Every calendar key any of these widgets' Custom selections name. */
export function customKeysOf(locals: WidgetLocalState[]): Set<string> {
  const keys = new Set<string>();
  for (const local of locals) {
    const selection = selectionOf(local);
    if (selection.mode === 'custom') for (const key of selection.calendars) keys.add(key);
  }
  return keys;
}

function dedupeKey(e: EventItem): string | null {
  if (!e.uid) return null;
  return `${e.uid}|${e.recurrenceId ?? e.start}`;
}

/**
 * The same meeting can reach two of the user's accounts (invited at both
 * addresses, or a calendar shared between them): keep one copy, the active
 * account's, else that of the account first in `accountOrder`.
 */
export function dedupeEvents<T extends EventItem>(events: T[], activeAccountId: string | null, accountOrder: string[]): T[] {
  const rank = (e: T) => {
    if (e.accountId && e.accountId === activeAccountId) return -1;
    const i = e.accountId ? accountOrder.indexOf(e.accountId) : -1;
    return i < 0 ? accountOrder.length : i;
  };
  const best = new Map<string, T>();
  for (const e of events) {
    const key = dedupeKey(e);
    if (!key) continue;
    const kept = best.get(key);
    if (!kept || rank(e) < rank(kept)) best.set(key, e);
  }
  return events.filter((e) => {
    const key = dedupeKey(e);
    return !key || best.get(key) === e;
  });
}

export interface AppliedSelection {
  snapshot: WidgetSnapshot;
  /** A Custom selection none of whose calendars exists (any more). */
  empty: boolean;
}

/** The snapshot as one widget with `selection` sees it: its calendars' events and invitations only. */
export function applySelection(s: WidgetSnapshot, selection: WidgetCalendarSelection): AppliedSelection {
  const { viewSelection, directory } = s.calendar;
  let allowed: Set<string> | null;
  let empty = false;
  if (selection.mode === 'custom') {
    // Calendars deleted, unshared or of a signed-out account count as gone.
    const known = directory ? new Set(directory.flatMap((a) => a.calendars.map((c) => c.key))) : null;
    allowed = new Set(known ? selection.calendars.filter((k) => known.has(k)) : selection.calendars);
    empty = allowed.size === 0;
  } else {
    // A snapshot from before widgets chose calendars was already filtered.
    allowed = viewSelection ? new Set(viewSelection) : null;
  }
  const keep = <T extends EventItem>(e: T) =>
    !allowed || !e.calendarKeys || e.calendarKeys.some((k) => allowed!.has(k));
  const order = s.accounts.map((a) => a.id);
  return {
    snapshot: {
      ...s,
      calendar: {
        ...s.calendar,
        events: dedupeEvents(s.calendar.events.filter(keep), s.activeAccountId, order),
        invitations: dedupeEvents(s.calendar.invitations.filter(keep), s.activeAccountId, order),
      },
    },
    empty,
  };
}
