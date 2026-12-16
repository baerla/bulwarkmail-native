package com.anonymous.bulwarkmobile

import android.appwidget.AppWidgetManager
import android.content.Intent
import com.anonymous.bulwarkmobile.widget.WidgetConfigurationActivity
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/** JS side: src/widgets/refresh-job.ts and src/widgets/sync.ts. */
class BulwarkWidgetsModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "BulwarkWidgets"

    /** Queues the expedited refresh the app asks for when it leaves the screen; resolves false if it could not be queued. */
    @ReactMethod
    fun refreshInBackground(promise: Promise) {
        try {
            BulwarkWidgetRefreshScheduler.refreshInBackground(reactApplicationContext)
            promise.resolve(true)
        } catch (e: RuntimeException) {
            promise.resolve(false)
        }
    }

    /** Keeps the 30-minute refresh job while a widget is placed. */
    @ReactMethod
    fun schedulePeriodic(promise: Promise) {
        try {
            BulwarkWidgetRefreshScheduler.schedulePeriodic(reactApplicationContext)
            promise.resolve(true)
        } catch (e: RuntimeException) {
            promise.resolve(false)
        }
    }

    /** Cancels the 30-minute refresh job once no widget is placed. */
    @ReactMethod
    fun cancelPeriodic(promise: Promise) {
        try {
            BulwarkWidgetRefreshScheduler.cancelPeriodic(reactApplicationContext)
            promise.resolve(true)
        } catch (e: RuntimeException) {
            promise.resolve(false)
        }
    }

    /**
     * Opens the widget's configure screen (the "Tap to choose" of an event
     * widget with no calendars). Resolves false when Android refuses to start
     * an activity from the background, which a widget tap can hit on 14+.
     */
    @ReactMethod
    fun openConfigure(widgetId: Int, promise: Promise) {
        try {
            val intent = Intent(reactApplicationContext, WidgetConfigurationActivity::class.java)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactApplicationContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: RuntimeException) {
            promise.resolve(false)
        }
    }
}
