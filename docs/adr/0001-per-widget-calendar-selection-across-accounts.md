---
status: implemented (device checks pending, docs/widgets-verification.md)
---

# Per-widget calendar selection across accounts, Android only

Users want a home-screen agenda limited to their own calendars while the app's calendar screen keeps showing everything they normally follow. So every placed event widget on Android gets its own widget calendar selection: either *Same as calendar view* (every signed-in account's calendar view selection, combined) or *Custom*, an include-list that can span accounts and ignores account switches. The selection is chosen in an Android widget configure activity, which opens when the widget is placed and again on reconfigure (Android 12+). Configuring is optional. The widget snapshot now loads events for every account any widget needs, not only the active one, and each widget filters that shared snapshot when it is drawn.

## Considered Options

- **One app-wide widget selection.** Simpler: it fits the single shared snapshot and needs no native screen. Rejected because users want differently scoped widgets side by side.
- **An in-app Settings → Widgets screen.** Rejected because placed widgets have no good names to list them by ("Agenda #2"), and Android users look for widget options on the widget itself.
- **iOS parity.** WidgetKit gets one shared snapshot and would need configuration intents written in Swift. iOS widgets keep following the calendar view selection.

## Consequences

- The configure activity, its manifest entry and the provider XML's `android:configure`/`widgetFeatures` are emitted by `scripts/sync-android-widgets.mjs`. `android/` is maintained by hand, so the library's config plugin never runs.
- The calendar view selection became per account (it used to be one global hidden list). It was migrated by copying the old list to every account.
- After the update, existing widgets of multi-account users show other accounts' calendars too. This is accepted and mentioned in the release notes.
- Background calendar range loading needs a client-parameterised loader, because the `src/api/calendar.ts` helpers are bound to the active-account singleton.
- Tapping an event from a non-active account opens a read-only event view without switching accounts. Widget RSVP and other actions run as the account that owns the event.
- Events that reach two accounts are shown once, matched by iCalendar UID and occurrence. The active account's copy wins.
- Other accounts' changes reach widgets on the periodic refresh or on a push for that account; there is no live stream per account.
