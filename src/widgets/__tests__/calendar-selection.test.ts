import { describe, expect, it } from 'vitest';
import {
  accountOfKey,
  applySelection,
  calendarKey,
  customKeysOf,
  dedupeEvents,
  selectionOf,
} from '../calendar-selection';
import { emptySnapshot, type EventItem, type WidgetSnapshot } from '../snapshot';

const ev = (id: string, accountId: string, cal: string, extra: Partial<EventItem> = {}): EventItem => ({
  id,
  serverId: id,
  accountId,
  calendarKeys: [calendarKey(accountId, cal)],
  title: id,
  start: 1000,
  end: 2000,
  allDay: false,
  color: '#000000',
  calendarName: cal,
  participants: [],
  ...extra,
});

function snapshot(events: EventItem[], over: Partial<WidgetSnapshot['calendar']> = {}): WidgetSnapshot {
  const s = emptySnapshot();
  s.signedIn = true;
  s.activeAccountId = 'work';
  s.accounts = [
    { id: 'personal', label: 'P', color: '#000', unread: 0 },
    { id: 'work', label: 'W', color: '#000', unread: 0 },
  ];
  s.calendar = {
    supported: true,
    events,
    invitations: [],
    birthdays: [],
    viewSelection: [calendarKey('work', 'team'), calendarKey('personal', 'mine')],
    directory: [
      { accountId: 'work', label: 'W', calendars: [
        { key: calendarKey('work', 'team'), name: 'team', color: '#000', shared: false },
        { key: calendarKey('work', 'boss'), name: 'boss', color: '#000', shared: true },
      ] },
      { accountId: 'personal', label: 'P', calendars: [
        { key: calendarKey('personal', 'mine'), name: 'mine', color: '#000', shared: false },
      ] },
    ],
    ...over,
  };
  return s;
}

describe('calendar keys', () => {
  it('names the account, also for namespaced shared calendars', () => {
    const key = calendarKey('user@host', 'b:default');
    expect(key).toBe('user@host|b:default');
    expect(accountOfKey(key)).toBe('user@host');
  });
});

describe('selectionOf', () => {
  it('defaults to the calendar view and reads a Custom list', () => {
    expect(selectionOf({})).toEqual({ mode: 'view' });
    expect(selectionOf({ calendars: { mode: 'custom' } })).toEqual({ mode: 'view' });
    expect(selectionOf({ calendars: { mode: 'custom', calendars: ['a|x', 3] } })).toEqual({ mode: 'custom', calendars: ['a|x'] });
  });

  it('collects every key Custom widgets name', () => {
    const keys = customKeysOf([
      { calendars: { mode: 'custom', calendars: ['a|x', 'b|y'] } },
      { calendars: { mode: 'view' } },
      { triage: 1 },
      { calendars: { mode: 'custom', calendars: ['a|x'] } },
    ]);
    expect([...keys].sort()).toEqual(['a|x', 'b|y']);
  });
});

describe('applySelection', () => {
  const events = [ev('t', 'work', 'team'), ev('b', 'work', 'boss'), ev('m', 'personal', 'mine')];

  it('shows every account\'s calendar view by default', () => {
    const { snapshot: s, empty } = applySelection(snapshot(events), { mode: 'view' });
    expect(s.calendar.events.map((e) => e.id)).toEqual(['t', 'm']);
    expect(empty).toBe(false);
  });

  it('shows only the Custom calendars, across accounts', () => {
    const { snapshot: s } = applySelection(snapshot(events), { mode: 'custom', calendars: [calendarKey('work', 'boss'), calendarKey('personal', 'mine')] });
    expect(s.calendar.events.map((e) => e.id)).toEqual(['b', 'm']);
  });

  it('filters invitations the same way', () => {
    const base = snapshot(events);
    base.calendar.invitations = [{ ...ev('i1', 'work', 'boss'), participantId: 'p' }, { ...ev('i2', 'personal', 'mine'), participantId: 'p' }];
    const { snapshot: s } = applySelection(base, { mode: 'custom', calendars: [calendarKey('personal', 'mine')] });
    expect(s.calendar.invitations.map((e) => e.id)).toEqual(['i2']);
  });

  it('is empty when none of the Custom calendars exists any more', () => {
    const result = applySelection(snapshot(events), { mode: 'custom', calendars: ['gone|cal'] });
    expect(result.empty).toBe(true);
    expect(result.snapshot.calendar.events).toEqual([]);
    expect(applySelection(snapshot(events), { mode: 'custom', calendars: [] }).empty).toBe(true);
  });

  it('leaves a snapshot from before calendar keys alone', () => {
    const old = snapshot([{ ...ev('x', 'work', 'team'), calendarKeys: undefined }], { viewSelection: undefined, directory: undefined });
    expect(applySelection(old, { mode: 'view' }).snapshot.calendar.events.map((e) => e.id)).toEqual(['x']);
  });
});

describe('dedupeEvents', () => {
  it('keeps the active account\'s copy of an event reaching two accounts', () => {
    const a = ev('a', 'personal', 'mine', { uid: 'u1' });
    const b = ev('b', 'work', 'team', { uid: 'u1' });
    expect(dedupeEvents([a, b], 'work', ['personal', 'work']).map((e) => e.id)).toEqual(['b']);
  });

  it('falls back to account order, and keeps occurrences and uid-less events apart', () => {
    const a = ev('a', 'work', 'team', { uid: 'u1' });
    const b = ev('b', 'personal', 'mine', { uid: 'u1' });
    const c = ev('c', 'personal', 'mine', { uid: 'u1', recurrenceId: '2026-12-07T09:00:00' });
    const d = ev('d', 'personal', 'mine');
    const e = ev('e', 'work', 'team');
    expect(dedupeEvents([a, b, c, d, e], 'other', ['personal', 'work']).map((x) => x.id)).toEqual(['b', 'c', 'd', 'e']);
  });
});
