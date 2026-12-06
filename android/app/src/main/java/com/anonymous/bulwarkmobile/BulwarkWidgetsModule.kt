package com.anonymous.bulwarkmobile

import android.appwidget.AppWidgetManager
import android.content.Intent
import com.anonymous.bulwarkmobile.widget.WidgetConfigurationActivity
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/** JS side: src/widgets/sync.ts. */
class BulwarkWidgetsModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "BulwarkWidgets"

    /** Starts BulwarkWidgetRefreshService; resolves false when Android refuses the start. */
    @ReactMethod
    fun refreshInBackground(promise: Promise) {
        try {
            reactApplicationContext.startService(Intent(reactApplicationContext, BulwarkWidgetRefreshService::class.java))
            promise.resolve(true)
        } catch (e: IllegalStateException) {
            // Background start limits (the app left the foreground too long ago).
            promise.resolve(false)
        } catch (e: SecurityException) {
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
