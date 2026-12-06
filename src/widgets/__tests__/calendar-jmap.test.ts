import { describe, expect, it, vi } from 'vitest';
import type { JMAPClient } from '../../api/jmap-client';
import { loadCalendars, loadEventsInRange, loadSelfEmails } from '../calendar-jmap';

vi.mock('../../lib/calendar-timezone', () => ({ getEffectiveTimeZone: () => 'Europe/Berlin' }));

type Call = [string, Record<string, any>, string];

function fakeClient(answer: (call: Call) => [string, any]): JMAPClient & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    accountId: 'me',
    username: 'me@example.com',
    currentSession: {
      accounts: {
        me: { accountCapabilities: { 'urn:ietf:params:jmap:calendars': {} } },
        team: { accountCapabilities: { 'urn:ietf:params:jmap:calendars': {} } },
        mailOnly: { accountCapabilities: {} },
      },
    },
    getMaxObjectsInGet: () => 50,
    request: vi.fn(async (methodCalls: Call[]) => {
      calls.push(...methodCalls);
      return { methodResponses: methodCalls.map((c) => [...answer(c), c[2]]) };
    }),
  } as unknown as JMAPClient & { calls: Call[] };
}

describe('loadCalendars', () => {
  it('namespaces shared calendars like the store and skips a failing shared account', async () => {
    const client = fakeClient(([method, args]) => {
      if (method !== 'Calendar/get') return ['error', { type: 'unknownMethod' }];
      if (args.accountId === 'me') return [method, { list: [{ id: 'default', name: 'Mine' }] }];
      return [method, { list: [{ id: 'default', name: 'Team' }] }];
    });
    const cals = await loadCalendars(client);
    expect(cals.map((c) => [c.id, c.originalId, c.accountId])).toEqual([
      ['default', undefined, undefined],
      ['team:default', 'default', 'team'],
    ]);

    const failing = fakeClient(([method, args]) =>
      args.accountId === 'me' ? [method, { list: [{ id: 'a', name: 'A' }] }] : ['error', { type: 'forbidden' }]);
    expect((await loadCalendars(failing)).map((c) => c.id)).toEqual(['a']);
  });
});

describe('loadEventsInRange', () => {
  const calendars = [
    { id: 'default', name: 'Mine' },
    { id: 'team:default', originalId: 'default', accountId: 'team', isShared: true, name: 'Team' },
  ] as never[];

  it('queries each JMAP account with its raw ids, maps ids back and drops tasks', async () => {
    const client = fakeClient(([method, args]) => {
      if (method === 'CalendarEvent/query') return [method, { ids: [`${args.accountId}-1`] }];
      if (method === 'CalendarEvent/get' && args.properties.includes('recurrenceOverrides')) return [method, { list: [] }];
      if (method === 'CalendarEvent/get') {
        const id = args.ids[0];
        return [method, { list: [
          { id, '@type': 'Event', uid: id, title: id, calendarIds: { default: true }, start: '2026-12-07T09:00:00', duration: 'PT1H', timeZone: 'Europe/Berlin' },
          ...(args.accountId === 'me' ? [{ id: 'task', '@type': 'Task', calendarIds: { default: true }, due: '2026-12-07T09:00:00' }] : []),
        ] }];
      }
      return ['error', { type: 'unknownMethod' }];
    });
    const events = await loadEventsInRange(client, calendars, ['default', 'team:default'], '2026-12-01T00:00:00.000Z', '2027-01-10T00:00:00.000Z');
    expect(events.map((e) => [e.id, Object.keys(e.calendarIds)[0]])).toEqual([
      ['me-1', 'default'],
      ['team:team-1', 'team:default'],
    ]);
    const queries = client.calls.filter((c) => c[0] === 'CalendarEvent/query');
    expect(queries.map((q) => [q[1].accountId, q[1].filter.conditions[0], q[1].timeZone])).toEqual([
      ['me', { inCalendar: 'default' }, 'Europe/Berlin'],
      ['team', { inCalendar: 'default' }, 'Europe/Berlin'],
    ]);
  });

  it('asks again in UTC when the server does not know the zone', async () => {
    const client = fakeClient(([method, args]) => {
      if (method === 'CalendarEvent/query') {
        return args.timeZone === 'UTC'
          ? [method, { ids: [] }]
          : ['error', { type: 'invalidArguments', description: 'Invalid timeZone "Europe/Berlin"' }];
      }
      return ['error', { type: 'unknownMethod' }];
    });
    await expect(loadEventsInRange(client, calendars, ['default'], '2026-12-01T00:00:00.000Z', '2027-01-10T00:00:00.000Z')).resolves.toEqual([]);
    expect(client.calls.map((c) => c[1].timeZone)).toEqual(['Europe/Berlin', 'UTC']);
  });

  it('throws when the own account fails, skips a failing shared one', async () => {
    const ownFails = fakeClient(([method, args]) =>
      args.accountId === 'me' ? ['error', { type: 'serverFail' }] : [method, { ids: [] }]);
    await expect(loadEventsInRange(ownFails, calendars, ['default'], '2026-12-01T00:00:00.000Z', '2027-01-10T00:00:00.000Z')).rejects.toThrow();
    const sharedFails = fakeClient(([method, args]) =>
      args.accountId === 'team' ? ['error', { type: 'forbidden' }] : [method, { ids: [] }]);
    await expect(loadEventsInRange(sharedFails, calendars, ['default', 'team:default'], '2026-12-01T00:00:00.000Z', '2027-01-10T00:00:00.000Z')).resolves.toEqual([]);
  });
});

describe('loadSelfEmails', () => {
  it('returns the login and the identities, or the login alone', async () => {
    const client = fakeClient(([method]) => [method, { list: [{ email: 'alias@example.com' }] }]);
    expect(await loadSelfEmails(client)).toEqual(['me@example.com', 'alias@example.com']);
    const noSubmission = fakeClient(() => ['error', { type: 'unknownMethod' }]);
    expect(await loadSelfEmails(noSubmission)).toEqual(['me@example.com']);
  });
});
