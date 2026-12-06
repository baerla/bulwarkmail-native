import { beforeEach, describe, expect, it, vi } from 'vitest';
import AsyncStorage from '@react-native-async-storage/async-storage';


const openClient = vi.fn();
vi.mock('../jmap', async (orig) => ({ ...(await orig<typeof import('../jmap')>()), openClient: (id: string) => openClient(id) }));

const loadCalendars = vi.fn();
const loadEventsInRange = vi.fn();
vi.mock('../calendar-jmap', () => ({
  supportsCalendars: () => true,
  loadCalendars: (c: unknown) => loadCalendars(c),
  loadEventsInRange: (...args: unknown[]) => loadEventsInRange(...args),
  loadSelfEmails: async () => ['me@example.com'],
}));

import { buildCalendar } from '../build';
import { calendarKey } from '../calendar-selection';
import { emptySnapshot, type EventItem, type WidgetSnapshot } from '../snapshot';
import { writeHidden } from '../../lib/calendar-visibility';

const NOW = new Date('2026-12-06T10:00:00Z').getTime();
const accounts = [{ id: 'work' }, { id: 'personal', displayName: 'Personal' }, { id: 'old' }];

function event(id: string, cal: string, start: string) {
  return { id, '@type': 'Event', uid: `uid-${id}`, title: id, calendarIds: { [cal]: true }, start, duration: 'PT1H', timeZone: 'UTC', status: 'confirmed' };
}

const prevItem = (id: string, accountId: string): EventItem => ({
  id, serverId: id, accountId, calendarKeys: [calendarKey(accountId, 'x')], title: id,
  start: NOW + 3600_000, end: NOW + 7200_000, allDay: false, color: '#000000', calendarName: 'x', participants: [],
});

function previous(): WidgetSnapshot {
  const s = emptySnapshot();
  s.calendar = {
    supported: true,
    events: [prevItem('w-old', 'work'), prevItem('p-old', 'personal'), prevItem('gone', 'removed')],
    invitations: [],
    birthdays: [],
    viewSelection: [calendarKey('personal', 'x')],
    directory: [{ accountId: 'personal', label: 'P', calendars: [{ key: calendarKey('personal', 'x'), name: 'x', color: '#000', shared: false }] }],
  };
  return s;
}

beforeEach(async () => {
  await AsyncStorage.clear();
  openClient.mockReset();
  loadCalendars.mockReset();
  loadEventsInRange.mockReset();
});

describe('buildCalendar across accounts', () => {
  it('loads other accounts, keeps the active one\'s previous events outside the app, and drops removed accounts', async () => {
    openClient.mockImplementation(async (id: string) => (id === 'personal' ? { id } : null));
    loadCalendars.mockResolvedValue([{ id: 'home', name: 'Home', color: '#ff0000' }, { id: 'club', name: 'Club' }]);
    loadEventsInRange.mockResolvedValue([event('dinner', 'home', '2026-12-07T18:00:00')]);
    await writeHidden('personal', ['club']);

    const cal = await buildCalendar(NOW, [], previous(), 'work', accounts as never, false);

    // Only the calendars the personal calendar view shows were asked for.
    expect(loadEventsInRange.mock.calls[0][2]).toEqual(['home']);
    expect(cal.events.map((e) => e.id).sort()).toEqual(['dinner', 'w-old']);
    const dinner = cal.events.find((e) => e.id === 'dinner')!;
    expect(dinner).toMatchObject({ accountId: 'personal', calendarKeys: ['personal|home'], uid: 'uid-dinner', color: '#ff0000' });
    expect(cal.viewSelection).toEqual(['personal|home']);
    expect(cal.directory?.map((d) => [d.accountId, d.label, d.calendars.map((c) => c.key)])).toEqual([
      ['personal', 'Personal', ['personal|home', 'personal|club']],
    ]);
  });

  it('also loads hidden calendars a Custom widget names', async () => {
    openClient.mockImplementation(async (id: string) => (id === 'personal' ? { id } : null));
    loadCalendars.mockResolvedValue([{ id: 'home', name: 'Home' }, { id: 'club', name: 'Club' }]);
    loadEventsInRange.mockResolvedValue([]);
    await writeHidden('personal', ['club', 'home']);
    await AsyncStorage.setItem('widgets:local:7', JSON.stringify({ calendars: { mode: 'custom', calendars: ['personal|club'] } }));

    await buildCalendar(NOW, [], previous(), 'work', accounts as never, false);
    expect(loadEventsInRange.mock.calls[0][2]).toEqual(['club']);
  });

  it('keeps an unreachable account\'s previous events and calendars', async () => {
    openClient.mockResolvedValue(null);
    const cal = await buildCalendar(NOW, [], previous(), 'work', accounts as never, false);
    expect(cal.events.map((e) => e.id).sort()).toEqual(['p-old', 'w-old']);
    expect(cal.viewSelection).toEqual(['personal|x']);
    expect(cal.directory?.[0]).toMatchObject({ accountId: 'personal', label: 'Personal' });
  });
});
