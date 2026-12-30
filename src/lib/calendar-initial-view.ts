import type { CalendarView } from '../stores/settings-store';

/**
 * The view the calendar opens in. 'month' is also the setting's built-in
 * value, and a phone nobody chose a view on opens the agenda instead; a
 * chosen Month (`chosen`, from explicitSettings) opens the month.
 */
export function initialCalendarView(view: CalendarView, chosen: boolean, isPhone: boolean): CalendarView {
  return view === 'month' && !chosen && isPhone ? 'agenda' : view;
}
