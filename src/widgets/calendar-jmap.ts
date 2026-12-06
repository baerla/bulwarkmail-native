// Calendars and events of a signed-in account that is not the active one,
// for the widgets (docs/adr/0001). Like ./jmap.ts this goes through a
// JMAPClient of its own: the api/calendar helpers are bound to the app's
// singleton. It is the plain path of loadEventsInRange (calendar-store):
// query the window per JMAP account, read the events with their overrides,
// expand recurring series on the device. Server-side expansion and the
// store's per-session probes are left out; a widget window is small.

import type { JMAPClient } from '../api/jmap-client';
import { CAPABILITIES, type Calendar, type CalendarEvent } from '../api/types';
import {
  CALENDAR_EVENT_PROPERTIES,
  CALENDAR_PROPERTIES,
  OVERRIDE_PROPERTIES,
  buildInCalendarFilter,
  isTimeZoneRefusal,
  normalizeRecurrenceProperties,
  normalizeTaskProgress,
  placeableLocalBound,
  toLocalDateTime,
  withZeroDurationEnd,
} from '../api/calendar';
import { getEffectiveTimeZone } from '../lib/calendar-timezone';
import { isTaskLikeObject } from '../lib/calendar-component-detection';
import { expandRecurringEvents } from '../lib/recurrence-expansion';
import { mapServerEventToStoreEvent } from '../lib/calendar-store-ids';

const USING = [CAPABILITIES.CORE, CAPABILITIES.CALENDARS];
const QUERY_PAGE_SIZE = 1000;
const QUERY_MAX_PAGES = 20;

type Call = [string, Record<string, unknown>, string];
type Response = { methodResponses: Array<[string, any, string]> };

class MethodError extends Error {
  constructor(readonly type: string | undefined, description: string | undefined) {
    super(description || type || 'JMAP method error');
  }
}

function result(res: Response, callId: string): any {
  const hit = res.methodResponses.find((r) => r[2] === callId);
  if (!hit) throw new MethodError(undefined, `no response to ${callId}`);
  if (hit[0] === 'error') throw new MethodError(hit[1]?.type, hit[1]?.description);
  return hit[1];
}

function userTimeZone(): string | undefined {
  try {
    return getEffectiveTimeZone() || undefined;
  } catch {
    return undefined;
  }
}

/** Run a read in the user's zone, and again in UTC when the server doesn't know it (see api/calendar). */
async function inCalendarTimeZone<T>(read: (timeZone: string | undefined) => Promise<T>): Promise<T> {
  const timeZone = userTimeZone();
  try {
    return await read(timeZone);
  } catch (err) {
    if (!timeZone || timeZone === 'UTC') throw err;
    if (!(err instanceof MethodError) || !isTimeZoneRefusal(err.type, err.message)) throw err;
    return read('UTC');
  }
}

function sharedCalendarAccountIds(client: JMAPClient): string[] {
  const primary = client.accountId;
  return Object.entries(client.currentSession?.accounts ?? {})
    .filter(([id, info]) => id !== primary && !!info.accountCapabilities?.[CAPABILITIES.CALENDARS])
    .map(([id]) => id);
}

export function supportsCalendars(client: JMAPClient): boolean {
  return client.hasAccountCapability(CAPABILITIES.CALENDARS);
}

/**
 * The account's calendars with the store's ids: shared ones namespaced
 * `${jmapAccountId}:${id}` as getCalendars does. A failing shared account is
 * skipped; a failing own account throws.
 */
export async function loadCalendars(client: JMAPClient): Promise<Calendar[]> {
  const own = result(
    await client.request([['Calendar/get', { accountId: client.accountId, properties: CALENDAR_PROPERTIES }, '0']], USING),
    '0',
  ).list as Calendar[] ?? [];
  const shared = await Promise.all(sharedCalendarAccountIds(client).map(async (accountId) => {
    try {
      const list = result(
        await client.request([['Calendar/get', { accountId, properties: CALENDAR_PROPERTIES }, '0']], USING),
        '0',
      ).list as Calendar[] ?? [];
      return list.map((cal) => ({ ...cal, id: `${accountId}:${cal.id}`, originalId: cal.id, accountId, isShared: true }));
    } catch {
      return [];
    }
  }));
  return [...own, ...shared.flat()];
}

async function queryIds(
  client: JMAPClient,
  accountId: string,
  calendarIds: string[],
  after: string,
  before: string,
  timeZone: string | undefined,
): Promise<string[]> {
  const range = {
    after: placeableLocalBound(toLocalDateTime(after, timeZone), timeZone, -1),
    before: placeableLocalBound(toLocalDateTime(before, timeZone), timeZone, 1),
  };
  const filter = { operator: 'AND', conditions: [buildInCalendarFilter(calendarIds), range] };
  const ids: string[] = [];
  for (let page = 0; page < QUERY_MAX_PAGES; page++) {
    const args: Record<string, unknown> = { accountId, filter, limit: QUERY_PAGE_SIZE, position: ids.length };
    if (timeZone) args.timeZone = timeZone;
    const batch = (result(await client.request([['CalendarEvent/query', args, '0']], USING), '0').ids ?? []) as string[];
    ids.push(...batch);
    if (batch.length < QUERY_PAGE_SIZE) break;
  }
  return ids;
}

// Stalwart 1.0 refuses recurrenceOverrides in one get with utcStart/utcEnd,
// so they come from a second get in the same request (see fetchEventsById).
async function getEvents(
  client: JMAPClient,
  accountId: string,
  ids: string[],
  timeZone: string | undefined,
): Promise<CalendarEvent[]> {
  const out: Record<string, unknown>[] = [];
  const size = Math.max(1, client.getMaxObjectsInGet());
  for (let i = 0; i < ids.length; i += size) {
    const args = { accountId, ids: ids.slice(i, i + size), ...(timeZone ? { timeZone } : {}) };
    const calls: Call[] = [
      ['CalendarEvent/get', { ...args, properties: [...CALENDAR_EVENT_PROPERTIES] }, '0'],
      ['CalendarEvent/get', { ...args, properties: [...OVERRIDE_PROPERTIES] }, '1'],
    ];
    const res = await client.request(calls, USING);
    const list = (result(res, '0').list ?? []) as Record<string, unknown>[];
    const overrides = new Map<unknown, unknown>();
    for (const entry of (result(res, '1').list ?? []) as Record<string, unknown>[]) {
      if ('recurrenceOverrides' in entry) overrides.set(entry.id, entry.recurrenceOverrides);
    }
    for (const object of list) {
      if (overrides.has(object.id)) object.recurrenceOverrides = overrides.get(object.id);
    }
    out.push(...list);
  }
  return (out as unknown as CalendarEvent[]).map((e) =>
    withZeroDurationEnd(normalizeTaskProgress(normalizeRecurrenceProperties(e))));
}

/**
 * Events of `calendarIds` (store ids from loadCalendars) overlapping
 * [after, before] (ISO instants), with store ids and recurring series
 * expanded over the window. Tasks are left out. A failing shared account is
 * skipped; a failing own account throws.
 */
export async function loadEventsInRange(
  client: JMAPClient,
  calendars: Calendar[],
  calendarIds: string[],
  after: string,
  before: string,
): Promise<CalendarEvent[]> {
  const byId = new Map(calendars.map((c) => [c.id, c]));
  const groups = new Map<string | undefined, string[]>();
  for (const id of calendarIds) {
    const cal = byId.get(id);
    if (!cal) continue;
    const group = groups.get(cal.accountId);
    if (group) group.push(cal.originalId || cal.id);
    else groups.set(cal.accountId, [cal.originalId || cal.id]);
  }
  const raw: CalendarEvent[] = [];
  for (const [sharedAccountId, ids] of groups) {
    const accountId = sharedAccountId ?? client.accountId;
    try {
      const events = await inCalendarTimeZone(async (timeZone) => {
        const found = await queryIds(client, accountId, ids, after, before, timeZone);
        return found.length > 0 ? getEvents(client, accountId, found, timeZone) : [];
      });
      raw.push(...events.map((e) => mapServerEventToStoreEvent(e, calendars, sharedAccountId)));
    } catch (err) {
      if (!sharedAccountId) throw err;
    }
  }
  const onlyEvents = raw.filter((e) => !isTaskLikeObject(e) && !!e.start);
  return expandRecurringEvents(onlyEvents, after, before);
}

/** The account's own addresses: its login and identities, for "is this me" in invitations. */
export async function loadSelfEmails(client: JMAPClient): Promise<string[]> {
  const emails = [client.username ?? ''];
  try {
    const res = await client.request(
      [['Identity/get', { accountId: client.accountId, properties: ['email'] }, 'i']],
      [CAPABILITIES.CORE, CAPABILITIES.MAIL, CAPABILITIES.SUBMISSION],
    );
    emails.push(...((result(res, 'i').list ?? []) as Array<{ email?: string }>).map((i) => i.email ?? ''));
  } catch {
    // The login is the address on most servers.
  }
  return emails.filter(Boolean);
}

/**
 * One event by its server id, for the read-only event view of another
 * account (a widget tap). `jmapAccountId` is the shared account owning it, if
 * any. Null when the server no longer has it. An occurrence of a series is
 * the base event with that occurrence's start; overrides are not applied.
 */
export async function loadEventById(
  client: JMAPClient,
  calendars: Calendar[],
  serverId: string,
  jmapAccountId?: string,
  occurrence?: string,
): Promise<CalendarEvent | null> {
  const accountId = jmapAccountId ?? client.accountId;
  const [event] = await inCalendarTimeZone((timeZone) => getEvents(client, accountId, [serverId], timeZone));
  if (!event) return null;
  const shown = occurrence && event.recurrenceRules?.length ? { ...event, start: occurrence, recurrenceId: occurrence } : event;
  return mapServerEventToStoreEvent(shown, calendars, accountId === client.accountId ? undefined : accountId);
}
