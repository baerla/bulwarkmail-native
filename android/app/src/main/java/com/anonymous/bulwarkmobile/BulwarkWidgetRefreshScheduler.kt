package com.anonymous.bulwarkmobile

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.Data
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/**
 * Queues the widget refresh jobs (docs/adr/0002). JS side: src/widgets/refresh-job.ts,
 * through BulwarkWidgetsModule.
 *
 * - The periodic job runs every 30 minutes while a widget is placed, with a
 *   network constraint and no battery constraint. It survives reboot and app
 *   kill; WorkManager re-runs it on its own schedule.
 * - The expedited job is queued when the app leaves the screen. Unique and
 *   keep-existing, so several background transitions share one run. Where
 *   the expedited quota is spent it runs as a regular job.
 */
object BulwarkWidgetRefreshScheduler {
    const val KEY_TRIGGER = "trigger"

    private const val PERIODIC_NAME = "bulwark-widget-refresh-periodic"
    private const val NOW_NAME = "bulwark-widget-refresh-background"
    private const val INTERVAL_MINUTES = 30L

    /** Input data for the worker: which trigger the refresh record names. */
    private fun trigger(value: String): Data =
        Data.Builder().putString(KEY_TRIGGER, value).build()

    private fun networkConstraints(): Constraints =
        Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Keeps the periodic job; an existing one keeps its schedule. */
    fun schedulePeriodic(context: Context) {
        val request = PeriodicWorkRequestBuilder<BulwarkWidgetRefreshWorker>(INTERVAL_MINUTES, TimeUnit.MINUTES)
            .setConstraints(networkConstraints())
            .setInputData(trigger("worker"))
            .build()
        WorkManager.getInstance(context)
            .enqueueUniquePeriodicWork(PERIODIC_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    fun cancelPeriodic(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(PERIODIC_NAME)
    }

    /** Queues one refresh for the app leaving the screen; a queued or running one is kept. */
    fun refreshInBackground(context: Context) {
        val request = OneTimeWorkRequestBuilder<BulwarkWidgetRefreshWorker>()
            .setConstraints(networkConstraints())
            .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            .setInputData(trigger("background"))
            .build()
        WorkManager.getInstance(context)
            .enqueueUniqueWork(NOW_NAME, ExistingWorkPolicy.KEEP, request)
    }
}
