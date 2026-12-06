# Plan: per-widget calendar selection across accounts

- **Status:** Phases 1–2 done (branch `feat/widget-calendar-selection`). Phases 3–5 open.
- **Date:** 2026-12-06
- **Decision:** [ADR 0001](../adr/0001-per-widget-calendar-selection-across-accounts.md)
- **Vocabulary:** [GLOSSARY.md](../../GLOSSARY.md): calendar view selection, widget calendar selection, event widget, read-only event view.

## Goal

Every placed Android event widget gets its own widget calendar selection, in one of two modes:
- **Same as calendar view** (the default): every signed-in account's calendar view selection, combined.
- **Custom**: an include-list that can span accounts.

The selection is chosen in an Android configure activity. The app's calendar screen is not affected. iOS keeps showing the active account's calendar view selection.

## Agreed behaviour (checklist for review)

- [ ] Event widgets (all of them use the selection): Agenda, This week, Month, Today, Next event, Date and next two, Up next, Today overview, Mail and next event, Countdown, Free time, Invitations. Tasks, Task progress and Birthdays are unchanged.
- [ ] Same as calendar view = the union of every signed-in account's calendar view selection.
- [ ] Custom = an include-list of calendars from any accounts.
  - New calendars stay out.
  - The list ignores account switches.
- [ ] The calendar view selection is per account. The old global hidden list is copied to every account once.
- [ ] Existing widgets start out as Same as calendar view. Multi-account users then see other accounts' calendars; this goes in the release notes.
- [ ] Configure screen:
  - It is optional on Android 12+, and opens again on long-press → reconfigure.
  - Top: Same as calendar view / Custom.
  - Custom: calendars grouped by account. Shared calendars sit under the account they reach the user through. Task-only calendars are not listed.
- [ ] Custom with nothing selected (or every selected calendar gone) shows "No calendars selected, tap to choose". The tap opens the configure screen.
- [ ] A signed-out account's calendars, and deleted or unshared calendars, are dropped from selections.
- [ ] An account whose sign-in expired keeps its last known events in the widget.
- [ ] No account marker on event rows.
- [ ] Duplicates (same iCalendar UID and occurrence in two accounts) are shown once. The active account's copy wins, otherwise the account first in registry order.
- [ ] The Invitations widget follows the selection strictly.
- [ ] Widget RSVP and running-late work for any account, as the account that owns the event.
- [ ] Tapping an event of a non-active account opens the read-only event view:
  - details, RSVP, the join link, and "Open in ‹account›";
  - loaded live, falling back to the widget's stored copy when offline.
- [ ] Other accounts refresh on the periodic widget refresh or on a push for that account. There is no live stream per account.

## Current state (facts this plan builds on)

- **Calendar visibility:**
  - `hiddenCalendarIds` is one global AsyncStorage key, `webmail:calendar:hidden:v1` (`src/stores/calendar-store.ts:82`, `persistHidden` :430, `hydrate` :877).
  - Account switches call `reset()`, which leaves it alone (`src/stores/auth-store.ts:1144`).
  - `forgetHiddenCalendars` runs on a server change (`src/lib/server-change.ts:91`).
  - `src/lib/clear-cached-data.ts:18` wipes it.
- **Snapshot loading:**
  - `buildCalendar` (`src/widgets/build.ts:184`) loads only the active account, through the store and `loadEventsInRange`. Both are bound to the singleton.
  - The snapshot is blanked when the active account changes (`build.ts:399`).
  - Other accounts only get inbox previews through detached `openClient` clients (`build.ts:416`, `src/widgets/jmap.ts:27`).
- **Drawing:** each placed widget is drawn from the shared snapshot together with its own `widgets:local:<id>` state (`src/widgets/render.tsx:146-180`, `src/widgets/local-state.ts`). Layouts read `s.calendar.events` / `s.calendar.invitations` directly.
- **Snapshot items:** `EventItem` (`src/widgets/snapshot.ts:93`) carries `accountId` and `jmapAccountId`, but no calendar id and no UID.
- **Actions and links:**
  - Widget actions already choose their client by account (`src/widgets/actions.ts:20`).
  - Event deep links carry `appAccount` and switch accounts (`src/navigation/linking.ts:303-337`).
- **Configure screen:**
  - `react-native-android-widget` ships `registerWidgetConfigurationScreen` and `RNWidgetConfigurationActivity`. They are unused here.
  - The library's config plugin never runs: `scripts/sync-android-widgets.mjs` writes the provider XML, Kotlin providers and manifest entries.
- **Recurrence:** `expandRecurringEvents` (`src/lib/recurrence-expansion.ts`) is pure and reusable.

## Concepts in code

- **Calendar key**: `"<registryAccountId>|<storeCalendarId>"`. The store calendar id is already namespaced as `<jmapAccountId>:<id>` for shared calendars. This is the identity a widget selection stores, unique across app accounts.
- **Selection value** in widget local state:
  ```ts
  type WidgetCalendarSelection = { mode: 'view' } | { mode: 'custom'; calendars: string[] /* calendar keys */ };
  // local.calendars; absent means { mode: 'view' }
  ```

## Phase 1: per-account calendar view selection ✅

Ships on its own and fixes the shared-hidden-list quirk.

As built, with two deviations from the steps below:
- The store follows the active account by subscribing to `account-store`'s `activeAccountId` (set up in `hydrate`), not through calls in `auth-store`.
- "Refresh cached data" forgets only the active account's selection; it used to wipe the shared list.

Also: an account's list is dropped in `account-store.removeAccount`, the single point every sign-out path goes through. `readHidden` falls back to the old shared list until the migration has run, so a widget refresh before the first app start after the update still sees the old view. Deleting a calendar now also persists the shortened list, which it didn't before.

1. Add `src/lib/calendar-visibility.ts` (headless-safe: AsyncStorage only, no store imports):
   - `hiddenKey(registryId)` → `webmail:calendar:hidden:v2:<registryId>`.
   - `readHidden(registryId)`, `writeHidden(registryId, ids)`, `forgetHidden(registryId?)`.
   - `migrateLegacyHidden(registryIds)`. If the v1 key exists, it writes the list to every registry account that has no v2 key yet, then deletes v1. It must be safe to run more than once.
2. `calendar-store`:
   - Keep `hiddenCalendarIds` in state, but read and write it through the module above for the **active** registry account.
   - `hydrate` runs the migration (with the registry from `account-store`) and then reads the active account's list.
   - Account switch (`auth-store` next to the `reset()` calls) re-reads the hidden list for the new account. `reset()` itself must not clear it before the re-read, or the calendar screen flashes.
   - `forgetHiddenCalendars` forgets the list of the account whose server changed.
3. Sign-out or removal of an account deletes its v2 key (in `auth-store`'s per-account cleanup). `clear-cached-data.ts` deletes every v2 key by prefix.
4. `widgets/build.ts`: replace `useCalendarStore.getState().hiddenCalendarIds` with `readHidden(activeAccountId)`. Same behaviour, new source.
5. Tests (`src/lib/__tests__/calendar-visibility.test.ts`, extend `src/stores/__tests__/calendar-store.test.ts`):
   - migration copies v1 to each account exactly once;
   - toggling in account A doesn't affect B;
   - a switch loads B's list;
   - server change forgets only that account's list.

## Phase 2: multi-account snapshot and draw-time filtering ✅

Ships the accepted behaviour change: Same as calendar view across all accounts.

How it was built, where it differs from the steps below:
- The loader is `src/widgets/calendar-jmap.ts`. It always expands recurrences on the device and drops the store's per-session probes. It retries in UTC when the server refuses the user's time zone.
- `mapServerEventToStoreEvent` moved to `src/lib/calendar-store-ids.ts`; the store re-exports it.
- Other accounts load on every refresh, even outside the running app. The active account still loads only with the app; otherwise its previous events stay.
- One client per account per refresh, shared by the mail previews and the calendars (`clientCache` in `build.ts`).
- The snapshot stays `version: 1`. The new fields (`calendarKeys`, `uid`, `recurrenceId`, `viewSelection`, `directory`) are optional; an old snapshot draws unfiltered. Account recency (`accountsAt`) was not needed.
- Invitations are capped at 30 after merging (was 10), since each widget filters them afterwards.
- Task-only calendars are left out of the directory only for the active account (from the store). For other accounts that needs an object scan, so it is left to Phase 3.
- Until Phase 3, the empty-state tap opens the app, and a tap on another account's event still switches accounts (until Phase 4).

1. **Range loader for any account.** Add `src/widgets/calendar-jmap.ts` (or extend `jmap.ts`). It takes a detached `JMAPClient` and is modelled on `loadEventsInRange`:
   - `Calendar/get` over the account's primary and shared calendar accounts. Calendars are namespaced like the store does (reuse `mapServerEventToStoreEvent` and the store's calendar-mapping helper, moved to `src/lib` if they pull in the store). Task-only calendars are dropped (see `src/device-sync/app/collections.ts` for the existing logic).
   - `CalendarEvent/query` with `after`/`before` per account group, then `CalendarEvent/get`.
   - Events are expanded on the device with `expandRecurringEvents`. Server-side synthetic expansion is skipped for now; widget ranges are small.
   - Task-like objects and cancelled events are filtered out.
   - It never touches the singleton or the store. A failing shared account is skipped, as in the store.
2. **Snapshot model** (`src/widgets/snapshot.ts`):
   - `EventItem` gains `calendarKey`, `uid?` and `occurrence` (recurrenceId, or start for single events). `Invitation` inherits them.
   - `calendar` gains:
     - `viewSelection: string[]`: calendar keys visible in each account's calendar view;
     - `directory: { accountId, label, calendars: { key, name, color, shared, ownerLabel? }[] }[]`: input for the configure screen and for pruning;
     - `accountsAt: Record<registryId, number>`: when each account last loaded.
   - Bump `version` and make `emptySnapshot` and readers cope with old snapshots (missing fields → active-account-only behaviour).
3. **Build** (`buildCalendar`):
   - **Which calendars to load:** for each signed-in account, the union of its view-visible calendars (`readHidden` + directory) and every calendar key named by any Custom widget selection. Read selections from every `widgets:local:*` key, through a new `listLocals()` in `local-state.ts`.
   - **Active account:** keep the current store path, which shares the cache and server-side expansion with the app.
   - **Other accounts:** `openClient` plus the new loader, in parallel, as with mail previews.
   - **Per-account failure:** if an account fails (network, auth, `openClient` null), keep that account's events and directory entry from the previous snapshot. This covers the expired-sign-in rule.
   - **Account switch:** stop blanking calendar data. Instead, drop entries whose account is no longer in the registry. The "nothing of another account lingers" comment at `build.ts:399` is narrowed to mail, files, vacation and quota. Calendar data is now deliberately multi-account.
   - **Invitations:** computed per account with that account's `selfEmails`. Its mail section only has the active account's, so fetch identities per other account; there is a small identity call in `jmap.ts` or the mail-section fetch to reuse.
4. **Draw-time filter.** Add `src/widgets/calendar-selection.ts` (pure, unit-tested):
   - `selectionOf(local)`: parses `local.calendars` into a selection, defaulting to `{ mode: 'view' }`.
   - `allowedKeys(snapshot, selection)`: the view keys, or the Custom keys that exist in `directory`.
   - `applySelection(snapshot, selection)` → `{ snapshot, empty }`:
     - filters `events` and `invitations` by key;
     - de-duplicates by `uid + occurrence`, preferring `activeAccountId`, then registry order;
     - `empty` is true when Custom is left with no existing calendar.
   - In `render.tsx` `draw()`, for event-widget names (a `EVENT_WIDGETS` set next to `NEEDS_APP`), run `applySelection` before calling the layout. If `empty`, draw a Placeholder titled "No calendars selected" whose click is a new `OPEN_WIDGET_CONFIG` action (Phase 3; until then it opens the app).
5. **iOS.** `writeIosWidget` gets the snapshot filtered to the active account's view keys. `build.ts` skips loading other accounts when `Platform.OS === 'ios'`.
6. **Freshness.** Toggling a calendar in the calendar screen already changes store state; make sure it triggers the widget sync (check `src/widgets/sync.ts` triggers, add one on `hiddenCalendarIds` change if missing). Pushes for a non-active account that already wake the widget refresh keep doing so; nothing new.
7. Tests:
   - `calendar-selection.test.ts`: view vs custom, unknown keys ignored, empty detection, dedupe preference;
   - loader test with a stubbed client: grouping by account, expansion, task filtering;
   - build test: one account fails → its previous events are kept, a removed account → its events dropped.

## Phase 3: selection storage and the configure screen

1. **Catalog and native wiring:**
   - `catalog.json`: `"configurable": true` on the 12 event widgets.
   - `scripts/sync-android-widgets.mjs`, for configurable widgets:
     - add `android:configure="com.anonymous.bulwarkmobile.widget.WidgetConfigurationActivity"` and `android:widgetFeatures="reconfigurable|configuration_optional"` to the provider XML;
     - emit `class WidgetConfigurationActivity : RNWidgetConfigurationActivity()` into `WidgetProviders.kt`;
     - emit an `<activity>` with the `android.appwidget.action.APPWIDGET_CONFIGURE` intent filter (exported, `excludeFromRecents`, translucent/app theme) between the manifest markers.
   - Mirror what the library's `app.plugin.js:48-90` generates. Run `npm run widgets:sync`; `--check` must pass in CI.
2. **Register the screen** in `index.ts` with `registerWidgetConfigurationScreen`, wrapping a component that `require()`s the real screen lazily. That keeps `index.ts` free of top-level UI imports, as `CLAUDE.md` requires.
3. **The screen** (`src/widgets/config/WidgetCalendarConfigScreen.tsx`):
   - It runs in its own activity and JS root, so it initialises its own dependencies: theme, i18n locale and settings hydration (`useSettingsStore.hydrate`), and the account registry.
   - **Data:**
     - the calendar directory comes from the snapshot first, for an instant display;
     - then it refreshes live per account through the Phase 2 loader's `Calendar/get`;
     - an offline account shows its cached calendars with a note.
   - **UI:**
     - a segmented control, Same as calendar view / Custom;
     - in Custom, a section per account (account label as the header) with checkboxes (calendar colour and name, owner for shared ones);
     - Save / Cancel.
   - **Save:**
     - `saveLocal(widgetId, { ...local, calendars })`;
     - if Custom names calendars not in the snapshot, trigger a snapshot rebuild (`src/widgets/sync.ts`);
     - redraw the widget through `renderWidget`, then `setResult('ok')`.
   - **Cancel:** `setResult('cancel')`. On first placement the launcher drops the widget only when configuration is not optional, so on 12+ cancel keeps a widget on Same as calendar view.
4. **"Tap to choose" from the empty state:**
   - add `openConfigure(widgetId)` to the existing `BulwarkWidgets` native module; it starts `WidgetConfigurationActivity` with `EXTRA_APPWIDGET_ID`;
   - handle the `OPEN_WIDGET_CONFIG` click in `task-handler.tsx` / `actions.ts`.
5. **Pruning:**
   - On sign-out or account removal, remove that account's keys from every `widgets:local:*` selection.
   - At build time, when an account's directory loaded fresh, drop Custom keys of that account that no longer exist.
   - Removing a widget already deletes its local state (`removeLocal`).
6. **i18n:** add the new `t()` keys with English fallbacks (screen labels, empty state, offline note), then run `npm run i18n:harvest`.
7. Tests: selection parsing and pruning (`calendar-selection.test.ts`), and the sync script's output for a configurable widget (snapshot of the generated XML/manifest strings, if the script exposes its builders; otherwise `--check` covers it).

## Phase 4: read-only event view and cross-account actions

1. **Widget links:**
   - `links.event` in `src/widgets/clicks.ts` adds `peek=1`.
   - `linking.ts` parses it into `link.peek`.
   - In `handleDeepLink`, for `calendar` links with `peek` whose `accountId` is not the active account: **don't** call `enterLinkAccount`. Navigate to a new `ReadOnlyEvent` stack screen with `{ appAccountId, jmapAccountId, serverId, occurrence }`.
   - Otherwise the behaviour is unchanged.
2. **`ReadOnlyEvent` screen** (`src/screens/ReadOnlyEventScreen.tsx`):
   - **Loading:** `openClient(appAccountId)` + `CalendarEvent/get`. The occurrence is applied with the recurrence helpers. It falls back to the matching snapshot `EventItem` when offline.
   - **Rendering:** reuse `EventDetailSheet` if it can take an event and callbacks without reaching into `useCalendarStore` (it already gates RSVP on an `onRsvp` prop and `editability`). Pass `editability: 'read-only'` and wire only `onRsvp`. If it is too coupled to the store, extract its presentational body first, as a separate commit.
   - **RSVP:** the existing widget `rsvp` in `src/widgets/jmap.ts` with the detached client; the result goes through `own-writes` if relevant.
   - **"Open in ‹account›":** `enterLinkAccount` + `setPendingCalendarOpen` + navigate to Calendar, the path the old link took.
   - **Account label:** shown in the header area.
3. **Actions:** confirm that every event and invitation item built for another account carries its own `accountId`/`jmapAccountId`. `actions.ts` then routes RSVP and running-late to the right client. After an action on a non-active account, rebuild that account's slice. Today only the singleton path reloads the store (`actions.ts:168`).
4. Tests: link parsing with `peek`; the routing decision (peek + other account → read-only; peek + active account → unchanged) as a pure helper; snapshot items for another account carry its ids.

## Phase 5: docs and release

- Extend `docs/widgets-verification.md` with device checks:
  - place a widget (Android 12+ optional configure, reconfigure);
  - Custom across two accounts; empty state tap;
  - sign out an account; delete a selected calendar;
  - duplicates; read-only tap; RSVP on the other account;
  - iOS unchanged.
- Release notes: widgets can pick their calendars, and multi-account users' existing widgets now include other accounts' calendars.
- Mark the ADR status implemented and tick this plan.

## Risks and things to verify early

- **Android < 12:**
  - `configuration_optional` and reconfigure are unavailable there, so the configure screen is mandatory on placement. Cancel removes the widget.
  - The only way back into it is the empty-state tap, or re-placing the widget.
  - Check the project's minSdk (Expo default) and decide whether to also allow the `OPEN_WIDGET_CONFIG` tap from a small header affordance on older Android. Scope this before Phase 3.
- **Configure activity runtime:** a second React root is started in the same process. Check that hydrating stores there doesn't fight the main app's instance (both may be alive), and that it doesn't trigger the app-wide wiring in `App.tsx`. It must not render `App`.
- **Snapshot size and refresh cost:** several accounts × a ~6-week range. Measure the snapshot JSON size and the refresh time on a device with three accounts. Narrow the range to what the placed widgets need if it hurts.
- **Calendar mapping helpers:** the helper used for namespaced calendars may live inside `calendar-store`. Moving it to `src/lib` must not change the store's behaviour (there are existing tests).
- **`EventDetailSheet` coupling** decides how big Phase 4 is; read it before estimating.
