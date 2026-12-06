# Handoff: per-widget calendar selection across accounts

- **Date:** 2026-12-06
- **Branch:** `feat/widget-calendar-selection`, based on `main` at acd8b246. Not pushed.
- **Plan:** [2026-12-06-widget-calendar-selection-plan.md](2026-12-06-widget-calendar-selection-plan.md). It holds the agreed behaviour checklist and the phase steps; this file says where things stand.
- **Decision record:** [docs/adr/0001-per-widget-calendar-selection-across-accounts.md](../adr/0001-per-widget-calendar-selection-across-accounts.md)
- **Vocabulary:** [GLOSSARY.md](../../GLOSSARY.md): calendar view selection, widget calendar selection, event widget, read-only event view. Use these terms in code comments and UI copy.

## Goal
On Android, each placed event widget shows the calendars the user chose for it. The choice is either **Same as calendar view** (every signed-in account's visible calendars, combined) or **Custom** (an include-list that can span accounts). This is independent of what the app's calendar screen shows. iOS keeps the active account's calendar view.

## Status
**Phases 1 and 2 are done and committed. Phases 3–5 are open.**

| Commit | What |
|---|---|
| 9a4215de | docs: glossary, ADR, plan |
| 8c4a6abe | Phase 1: calendar view selection per account |
| 5133c014 | Phase 2: widgets load every account's calendars, filter per widget, dedupe |

- `npm run typecheck` is clean.
- `npm test`: everything passes except `src/lib/__tests__/single-byte-text-decoder.test.ts`. It fails the same way on `main` (a Node ICU difference), so it is unrelated.
- Nothing has been tried on a device yet.

## What's in place (don't rebuild)

**Per-account calendar view selection (Phase 1).**
- `src/lib/calendar-visibility.ts` is headless-safe (AsyncStorage only).
  - Key: `webmail:calendar:hidden:v2:<registryId>`.
  - `readHidden` falls back to the old v1 list until `migrateLegacyHidden` has run.
- `calendar-store`:
  - Its `hydrate` migrates the old list, then loads the active account's list.
  - It subscribes to `useAccountStore`'s `activeAccountId` to reload on account switch. Its state for this: `hiddenOwner` / `hiddenLoad`.
  - `forgetHiddenCalendars(accountId)` now takes the account.
- `account-store.removeAccount` deletes the account's list.
- "Refresh cached data" forgets only the active account's list.

**Multi-account snapshot (Phase 2).**
- `src/widgets/calendar-jmap.ts`: background loader for a non-active account with a detached client.
  - `loadCalendars` (shared calendars namespaced like the store), `loadEventsInRange` (expansion on the device, retry in UTC when the time zone is refused), `loadSelfEmails`.
  - It reuses the newly exported helpers in `src/api/calendar.ts` (property lists, `buildInCalendarFilter`, `placeableLocalBound`, `isTimeZoneRefusal`).
- `src/lib/calendar-store-ids.ts`: `mapServerEventToStoreEvent`, moved out of the store and re-exported from it.
- `src/widgets/build.ts` `buildCalendar(now, selfEmails, previous, activeAccountId, accounts, live, open)`:
  - **Active account:** loaded through the store, and only when `live`.
  - **Other accounts:** through `calendar-jmap`.
  - **Failed account:** keeps its previous events, directory entry and view keys.
  - **Which calendars:** the view-visible ones plus those named by a Custom widget (`customKeysOf(listLocals())`).
  - **iOS:** loads only the active account.
  - `clientCache()` shares one detached client per account across a refresh.
  - On an account switch, only birthdays are blanked.
- Snapshot (`src/widgets/snapshot.ts`), still `version: 1`; the new fields are optional:
  - `EventItem.calendarKeys`, `uid`, `recurrenceId`;
  - `calendar.viewSelection` (calendar keys) and `calendar.directory` (accounts → calendars, for the configure screen).
- `src/widgets/calendar-selection.ts` (pure, tested):
  - calendar key format `"<registryId>|<storeCalendarId>"`, plus `accountOfKey`;
  - `selectionOf(local)` reads `local.calendars`: `{mode:'view'}` or `{mode:'custom', calendars: string[]}`;
  - `applySelection` (filter + `empty` flag) and `dedupeEvents` (active account wins, then registry order).
- `src/widgets/render.tsx`:
  - `EVENT_WIDGETS` lists the 12 widget names;
  - `draw()` applies the widget's selection;
  - an empty Custom selection draws the "No calendars selected / Tap to choose" placeholder, which for now just does `OPEN_APP`;
  - iOS gets the snapshot filtered with `{mode:'view'}`.
- `src/widgets/local-state.ts` `listLocals()` reads every `widgets:local:*` entry.
- `src/widgets/sync.ts` schedules a refresh when `hiddenCalendarIds` changes.

**Tests:**
- `src/lib/__tests__/calendar-visibility.test.ts`
- `src/stores/__tests__/calendar-store-visibility.test.ts`
- `src/widgets/__tests__/calendar-selection.test.ts`
- `src/widgets/__tests__/calendar-jmap.test.ts`
- `src/widgets/__tests__/build-calendar.test.ts` (`buildCalendar` is exported for it)

## Next: Phase 3 (configure screen)
Full steps are in the plan. In short:

1. **`catalog.json`:** `"configurable": true` on the 12 event widgets.
2. **`scripts/sync-android-widgets.mjs`:** emit what the library's `app.plugin.js:48-90` would generate. That plugin never runs, because `android/` is maintained by hand.
   - provider XML: `android:configure` + `android:widgetFeatures="reconfigurable|configuration_optional"`;
   - `WidgetConfigurationActivity : RNWidgetConfigurationActivity()` in `WidgetProviders.kt`;
   - a manifest `<activity>` with the `APPWIDGET_CONFIGURE` intent filter.
   - Run `npm run widgets:sync`; `--check` must stay clean.
3. **`index.ts`:** `registerWidgetConfigurationScreen` with a lazily `require()`d component. No top-level UI imports there (see `CLAUDE.md`).
4. **The screen:**
   - It runs in its own activity and JS root, so it hydrates settings/i18n/theme itself.
   - It shows the directory from the snapshot first, then refreshes live through `calendar-jmap.loadCalendars` per account.
   - On save, it writes `local.calendars` with `saveLocal`, triggers a snapshot refresh if Custom names unloaded calendars, then calls `renderWidget` and `setResult('ok')`.
5. **Task-only calendars of other accounts** must not be listed. Only the active account is filtered today (store `taskOnlyCalendarIds`). Options: `findTasksOnlyCalendarIds` over a scan, or just hide calendars that hold no events.
6. **Empty-state tap:** a native `BulwarkWidgets.openConfigure(widgetId)` plus an `OPEN_WIDGET_CONFIG` click action.
7. **Pruning:** on sign-out, remove that account's keys from every `widgets:local:*` selection.

**Check before starting Phase 3:**
- **Android < 12:** the configure screen is mandatory there and can't be reopened. Find the app's minSdk (it comes from `rootProject.ext.minSdkVersion`, Expo's default) and decide whether that's acceptable.
- **Second React root:** confirm the configure activity's second React root doesn't run `App.tsx` wiring or fight the live app's stores.

## After that
- **Phase 4:** read-only event view.
  - Widget event links get `peek=1`.
  - `handleDeepLink` routes a non-active account's event to a new `ReadOnlyEvent` screen without switching accounts.
  - Reuse `EventDetailSheet` if it works without `useCalendarStore`.
- **Phase 5:**
  - device checks in `docs/widgets-verification.md`;
  - release note: multi-account users' existing widgets now include other accounts' calendars;
  - mark the ADR implemented.

## Gotchas learned
- `npm run i18n:harvest` re-sorts unrelated keys in `locales/rn/en.json` (it did so in `server_status`). Add keys by hand, or revert the unrelated churn.
- Mocking `react-native` with `importOriginal` in a test fails to parse (it's Flow source). `src/test-setup.ts` already mocks it, with `Platform.OS = 'android'`.
- Widget `actions.ts` already picks the client by the item's `accountId`, so RSVP on another account's invitation works as long as items carry their ids (they do).
- Event deep links currently switch accounts (`linking.ts` `enterLinkAccount`). That is the behaviour Phase 4 changes for widget taps only.
