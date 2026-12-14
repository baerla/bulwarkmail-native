---
status: accepted (not yet implemented)
---

# WorkManager, not the launcher's timer, keeps Android widgets current

Home-screen widgets update at irregular intervals. Between mail pushes the only scheduled trigger is `updatePeriodMillis="1800000"` in each widget provider. Android treats it as a hint: Doze, battery saver and the launcher's own standby delay or skip it. Mail pushes refresh the widgets, but calendar, tasks, files and the outbox have no push. The refresh run when the app goes to the background is also unreliable (R1 in `docs/widgets-verification.md`), because starting a service from the background can be refused.

So the widget refresh gets its own recurring job: an Android WorkManager `PeriodicWorkRequest` every 30 minutes with a network constraint, scheduled while at least one widget is placed. The launcher's timer stays as a fallback. Leaving the app enqueues one expedited job instead of starting a service. Android allows a running job to start the existing headless JS task, so all JMAP code stays in TypeScript.

## Considered Options

- **Keep `updatePeriodMillis` and fix around it.** Rejected: the launcher decides when it runs, and the app cannot influence it.
- **A foreground service that stays alive.** Rejected: a permanent notification and battery cost for a convenience feature.
- **Exact alarms (`SCHEDULE_EXACT_ALARM`).** Rejected: needs a permission, and widgets that show mail do not need minute precision.
- **Fetch natively in Kotlin inside the worker.** Rejected: a second implementation of sign-in, OAuth refresh, client certificates and snapshot building.
- **A 15-minute interval.** Possible (WorkManager's minimum). Not chosen: 30 minutes matches what the launcher promises and halves battery and server load. Push covers new mail in between.

## Consequences

- 30 minutes is the worst-case staleness for calendar, tasks and files while the app is closed. Widgets that show "in 12 min" can be that much behind until a refresh redraws them. An inexact alarm that redraws at event boundaries is a possible later step, not part of this decision.
- Vendors with aggressive battery management can still delay the worker. Battery optimisation for the app should be off. This is documented, not enforced in the app.
- `androidx.work` is already pulled in by `react-native-android-widget`. We declare it ourselves so its version is not decided by a transitive dependency.
- iOS is unaffected. WidgetKit has its own timeline and no headless task.
- Every widget refresh writes a refresh record with its trigger, so the effect of each mechanism can be seen on a real device.
- If starting the headless task from the worker turns out to be refused on some Android versions, the fallback is a foreground-service type `dataSync` started by the worker. The spike in phase 1 of the plan decides this before more is built.
