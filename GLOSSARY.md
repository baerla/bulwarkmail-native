# Glossary

## Calendar

**Calendar view selection**: The calendars the user has toggled visible in the app's calendar screen, kept separately for each account. Governs what the calendar screen shows, and what widgets set to *Same as calendar view* show.

**3-day view**: Three consecutive days side by side, on every screen size. The one you get by setting the calendar to open in *3 days*.

**Multi-day view**: The calendar view picked from the view list that shows as many days as fit the screen: three, five or seven. On a narrow screen it looks the same as the *3-day view*.

**Read-only event view**: The event screen as it opens for an event from an account that is not the active one: details, RSVP and join link, plus a way to switch to that account to edit. Opening it does not switch accounts.

**Widget calendar selection**: The calendars whose events one placed home-screen widget shows. Each placed widget has its own. It is either *Same as calendar view* (the calendar view selection of every signed-in account, combined) or *Custom* (an explicit list of included calendars, possibly spanning several accounts). In Custom, calendars the user has never chosen stay out.
_Avoid_: widget filter, hidden widget calendars

**Event widget**: Any home-screen widget that shows calendar events: Agenda, This week, Month, Today, Next event, Date and next two, Up next, Today overview, Mail and next event, Countdown, Free time, Invitations. Every event widget has a widget calendar selection.

## Widgets

**Widget refresh**: One run that fetches the data the placed widgets show, stores it as the widget snapshot and redraws every placed widget. Several requests that arrive close together share one run.

**Refresh trigger**: What started a widget refresh. One of: *worker* (the recurring background job), *background* (the app left the screen), *push* (a push message arrived), *foreground* (the app saw a change while open), *launcher* (Android's own periodic widget update, the fallback), *widget added*. The latest refresh and its trigger are shown in Settings.

**Refresh record**: The last widget refresh's time, trigger and outcome, kept so the user can see which trigger is keeping their widgets current.
