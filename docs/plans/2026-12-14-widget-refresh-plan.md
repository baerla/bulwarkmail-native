# Plan: reliable Android widget refresh

- **Status:** open, nothing implemented.
- **Date:** 2026-12-14
- **Decision:** [ADR 0002](../adr/0002-workmanager-for-widget-refresh.md)
- **Vocabulary:** [GLOSSARY.md](../../GLOSSARY.md): widget refresh, refresh trigger, refresh record.

## Problem

Widgets refresh at irregular intervals. Today's triggers (`src/widgets/sync.ts`, `task-handler.tsx`, `index.ts`):

| Trigger | Weakness |
|---|---|
| Launcher timer, `updatePeriodMillis=1800000` | A hint only; Doze, battery saver and launcher standby delay or skip it. Skips a fetch when the snapshot is under 5 minutes old (`FRESH_MS`). |
| App open: store changes, at least 45 s apart | Only while the app is open. |
| App to background: `BulwarkWidgetRefreshService` | Service start can be refused. The `run()` fallback stalls because RN pauses timers. |
| Push (FCM data message) | New mail only. None for calendar, tasks, files, outbox. |

## Agreed behaviour (checklist for review)

- [ ] While at least one widget is placed, a recurring WorkManager job runs a widget refresh every 30 minutes with a network constraint, and no battery constraint.
- [ ] The job is scheduled when the first widget is added and cancelled when the last is removed. It survives reboot and app kill.
- [ ] The job runs the existing `BulwarkWidgetRefresh` headless task. No JMAP code is written in Kotlin.
- [ ] Leaving the app enqueues one expedited job (unique, keep-existing) instead of starting a service. `refreshInBackground` returns true once queued. The `run()` fallback in `sync.ts` is removed.
- [ ] `updatePeriodMillis` stays at 1800000 as a fallback. Overlapping refreshes share one run (`inflight` in `build.ts`).
- [ ] `FRESH_MS` in `task-handler.tsx` drops from 5 minutes to 90 seconds.
- [ ] A headless refresh covers every widget's data: mail, calendar, tasks, files, outbox. R2 already fixed calendar and tasks; this plan only checks the rest.
- [ ] Time-dependent widgets (Next event, Up next, Countdown, Free time, Today) are redrawn from the snapshot after every refresh. No alarms yet.
- [ ] Every refresh writes a refresh record (time, trigger, outcome). Settings shows the latest. No text in the widgets themselves.
- [ ] iOS is unchanged.
- [ ] Battery optimisation advice goes into `docs/widgets-verification.md`, not into the app.

## Phase 1: spike on the emulator

Goal: can a periodic and an expedited worker start the `BulwarkWidgetRefresh` headless task with the app in the background, after `kill -9`, and in Doze (`adb shell dumpsys deviceidle force-idle`)? Throwaway code is fine. Result goes into the handoff.

- If yes: continue.
- If no: switch the worker to a `dataSync` foreground service and update the ADR.

## Phase 2: worker and scheduling (Android, `android/` is hand-maintained)

- `BulwarkWidgetRefreshWorker` (Kotlin): starts the headless task and waits for its end, with a timeout.
- `BulwarkWidgetsModule`: `schedulePeriodic()`, `cancelPeriodic()`, and `refreshInBackground()` enqueues the unique expedited job.
- Schedule on `WIDGET_ADDED` (task handler), cancel on `WIDGET_DELETED` when `hasPlacedWidgets` is false. Re-schedule at app start so widgets placed before the update get a job.
- Declare `androidx.work:work-runtime` in `android/app/build.gradle`.
- Remove the `BulwarkWidgetRefreshService` manifest entry if phase 1 shows it is no longer the target.

## Phase 3: refresh behaviour in TypeScript

- `FRESH_MS` to 90 s. Remove the stalling fallback from `handleAppState`.
- Redraw after each refresh already happens via `redrawAll()`; confirm that it re-evaluates "now" for the time-dependent widgets.
- Audit what the headless build skips (files, outbox, scheduled) and add what is missing.

## Phase 4: refresh record and Settings

- New module in `src/widgets/` (AsyncStorage only, headless-safe): `{at, trigger, ok, error?}`.
- `refreshSnapshot` takes a `trigger` argument. Callers: `worker`, `background`, `push`, `foreground`, `launcher`, `widget-added`.
- A row in the settings (info or debug area) shows the record. All text through `t()` with English fallbacks, then `npm run i18n:harvest`.
- Vitest for the record and the trigger plumbing, in `src/widgets/__tests__/`.

## Phase 5: verification and docs

- Add a "Refresh" section to `docs/widgets-verification.md`: worker in Doze, after reboot, after `kill -9`, airplane mode on and off, widget removed (job cancelled).
- Test on the real phone (battery optimisation is off there). Compare the refresh records over a day.
- Tick R1 and the "Back online" row there when verified.

## Out of scope

iOS, exact alarms, a user-chosen interval, text inside the widgets, an in-app battery-optimisation prompt.
