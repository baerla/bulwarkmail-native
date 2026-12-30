import { describe, expect, it } from 'vitest';
import { initialCalendarView } from '../calendar-initial-view';

describe('initialCalendarView', () => {
  it('opens the agenda on a phone while no view was chosen', () => {
    expect(initialCalendarView('month', false, true)).toBe('agenda');
    expect(initialCalendarView('month', false, false)).toBe('month');
  });

  it('opens a chosen month on a phone', () => {
    expect(initialCalendarView('month', true, true)).toBe('month');
  });

  it('opens any other view as set', () => {
    for (const view of ['week', '3day', 'day', 'agenda'] as const) {
      expect(initialCalendarView(view, false, true)).toBe(view);
    }
  });
});
