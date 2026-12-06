# Handoff: per-widget calendar selection across accounts

- **Date:** 2026-12-06
- **Branch:** `feat/widget-calendar-selection`, based on `main` at acd8b246. Not pushed.
- **Plan:** [2026-12-06-widget-calendar-selection-plan.md](2026-12-06-widget-calendar-selection-plan.md). It holds the agreed behaviour checklist and the phase steps; this file says where things stand.
- **Decision record:** [docs/adr/0001-per-widget-calendar-selection-across-accounts.md](../adr/0001-per-widget-calendar-selection-across-accounts.md)
- **Vocabulary:** [GLOSSARY.md](../../GLOSSARY.md): calendar view selection, widget calendar selection, event widget, read-only event view. Use these terms in code comments and UI copy.

## Goal
On Android, each placed event widget shows the calendars the user chose for it. The choice is either **Same as calendar view** (every signed-in account's visible calendars, combined) or **Custom** (an include-list that can span accounts). This is independent of what the app's calendar screen shows. iOS keeps the active account's calendar view.

## Status
**All phases are implemented. What is left is running the device checks in `docs/widgets-verification.md` (section "Per-widget calendar selection"), then ticking the plan's checklist.**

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

## Phase 3 (done in code, not yet run on a device)
- `catalog.json` marks the 12 event widgets `configurable`; `npm run widgets:sync` now emits `android:configure`, `widgetFeatures`, `WidgetConfigurationActivity` and its manifest `<activity>`. `--check` is clean. It also fixes a drift that predated this branch: the script wrote the literal package into the `WIDGET_CLICK` action, but the committed manifest uses `${applicationId}` (the `org.bulwarkmail.mobile` flavor needs that), so the script now emits the placeholder.
- `index.ts` registers `registerWidgetConfigurationScreen` with a lazily `require()`d `src/widgets/config/WidgetCalendarConfigScreen.tsx`. The screen reads the snapshot, registry and a detached client only; it imports no store or `App`, so the second React root can't fight the app's stores.
- Task-only calendars of other accounts: the live refresh only keeps calendars the last snapshot listed (an account never seen before may still show a task-only calendar).
- Empty state: `action('configure')` calls `BulwarkWidgets.openConfigure(widgetId)`. **Check on a device:** Android 14+ may refuse the activity start from the widget's background broadcast (it then does nothing; the launcher's reconfigure action still works).
- Pruning: `account-store.removeAccount` calls `pruneAccountSelections`; the build/draw already ignore unknown keys.
- minSdk is Expo's default; below Android 12 the configure screen is mandatory on placement, and Save with Same as calendar view is a valid answer.
- Not done: a test for the sync script's output (`--check` covers it).

## Phase 4 (done in code, not yet run on a device)
- Widget event links carry `peek=1` and the occurrence (`links.event`). `linking.ts` parses `peek`/`occurrence`; `isReadOnlyPeek` + `handleDeepLink` route another account's event to the new `ReadOnlyEvent` screen without `enterLinkAccount` (`App.tsx` passes `activeAccountId`). The active account's links are unchanged.
- `src/screens/ReadOnlyEventScreen.tsx` loads the event with a detached client (`calendar-jmap.loadEventById`) and reuses `EventDetailSheet` with only `onRsvp` wired. After the sheet closes the screen offers "Open in <account>" (switch + `setPendingCalendarOpen`, the old behaviour) and Close.
- Occurrence: the base event shown with the occurrence's start; recurrence overrides are not applied.
- Actions on another account already route by the item's `accountId`, and every action ends in `refreshSnapshot`, which reloads all accounts, so no separate slice rebuild was needed.
- Tests: link parsing and routing in `linking.test.ts`.

## Phase 5 (done)
Device checklist and release note are in `docs/widgets-verification.md`; the ADR is marked implemented. The plan's behaviour checklist stays unticked until the device run.

## Gotchas learned
- `npm run i18n:harvest` re-sorts unrelated keys in `locales/rn/en.json` (it did so in `server_status`). Add keys by hand, or revert the unrelated churn.
- Mocking `react-native` with `importOriginal` in a test fails to parse (it's Flow source). `src/test-setup.ts` already mocks it, with `Platform.OS = 'android'`.
- Widget `actions.ts` already picks the client by the item's `accountId`, so RSVP on another account's invitation works as long as items carry their ids (they do).
- Event deep links currently switch accounts (`linking.ts` `enterLinkAccount`). That is the behaviour Phase 4 changes for widget taps only.
