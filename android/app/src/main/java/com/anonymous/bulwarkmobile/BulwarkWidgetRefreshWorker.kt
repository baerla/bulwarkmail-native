package com.anonymous.bulwarkmobile

import android.app.Application
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * One widget refresh, run by WorkManager (docs/adr/0002): starts the
 * BulwarkWidgetRefresh headless task and holds the job until the task ends.
 * All JMAP code stays in TypeScript (src/widgets/sync.ts); this only gives
 * the task a process and a JS runtime to run in, from a job Android allows to
 * run in the background. The trigger ('worker' or 'background') goes to the
 * task as data, so the refresh record says which one ran it.
 */
class BulwarkWidgetRefreshWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result {
        val trigger = inputData.getString(BulwarkWidgetRefreshScheduler.KEY_TRIGGER) ?: "worker"
        val done = CountDownLatch(1)
        // Set on the UI thread when the task starts; its finish callback comes after that, on the same thread.
        val startedId = AtomicInteger(-1)
        val config = HeadlessJsTaskConfig(
            TASK_KEY,
            Arguments.createMap().apply { putString("trigger", trigger) },
            TASK_TIMEOUT_MS,
            true,
        )
        Handler(Looper.getMainLooper()).post {
            HeadlessJs.withReadyReactContext(applicationContext as Application) { reactContext ->
                val tasks = HeadlessJsTaskContext.getInstance(reactContext)
                val listener = object : HeadlessJsTaskEventListener {
                    override fun onHeadlessJsTaskStart(taskId: Int) = Unit

                    override fun onHeadlessJsTaskFinish(taskId: Int) {
                        if (taskId != startedId.get()) return
                        tasks.removeTaskEventListener(this)
                        done.countDown()
                    }
                }
                tasks.addTaskEventListener(listener)
                HeadlessJs.startTask(
                    tasks,
                    config,
                    onStarted = { id -> startedId.set(id) },
                    onRefused = { e ->
                        Log.i(TAG, "Widget refresh ($trigger) refused: ${e.message}")
                        tasks.removeTaskEventListener(listener)
                        done.countDown()
                    },
                )
            }
        }
        if (!done.await(WAIT_MS, TimeUnit.MILLISECONDS)) {
            Log.w(TAG, "Widget refresh ($trigger) did not finish within $WAIT_MS ms")
        }
        // A refusal or a timeout is not retried: the next job (or the launcher's update) comes soon enough.
        return Result.success()
    }

    companion object {
        private const val TAG = "BulwarkWidgetRefresh"
        const val TASK_KEY = "BulwarkWidgetRefresh"

        /** The JS task's own limit; the worker waits a little longer so the task can end first. */
        private const val TASK_TIMEOUT_MS = 120_000L
        private const val WAIT_MS = 150_000L
    }
}
