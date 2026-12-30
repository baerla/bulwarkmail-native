package com.anonymous.bulwarkmobile

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inspector.WindowInspector
import com.facebook.react.uimanager.util.ReactFindViewUtil
import java.lang.ref.WeakReference

/**
 * Keeps mail off the screen between leaving the app and the app lock deciding
 * what to show on the way back. JavaScript hears of the return only after the
 * window is drawn again, so the cover has to be native and in place before:
 * it goes onto the activity's windows as they stop and stays until
 * AppLockGate says the app is unlocked. The lock's own window stays bare, so
 * its Unlock button is there to see and tap. The state belongs to the app, not
 * to one screen: an activity that is replaced takes it over. Main thread only.
 */
object AppLockWindowGuard {
    /** nativeID of the lock screen's root view in AppLockGate. */
    private const val LOCK_SCREEN_ID = "app-lock-gate"

    /** The lock is on: cover, and no snapshot for the switcher and its animations. */
    private var enabled = false
    private var color = 0
    private val covers = mutableListOf<WeakReference<View>>()
    private val hidden = mutableListOf<WeakReference<View>>()

    fun update(activity: Activity?, enabledNow: Boolean, coverColor: Int) {
        enabled = enabledNow
        color = coverColor
        activity?.let { applySecure(it) }
    }

    /**
     * Whether the switcher may keep a picture of this activity. The activity
     * asks itself too: there may be none to tell when JavaScript reports.
     */
    fun applySecure(activity: Activity) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.setRecentsScreenshotEnabled(!enabled)
        } else if (enabled) {
            // Older Android has no way to keep only the snapshot back, so
            // screenshots are blocked with it.
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    /** Covers the activity's window and every dialog (React Modal) on it. */
    fun cover(activity: Activity) {
        if (!enabled) return
        val token = activity.window.attributes.token
        val roots = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            WindowInspector.getGlobalWindowViews().filter {
                (it.layoutParams as? WindowManager.LayoutParams)?.token == token
            }
        } else {
            listOf(activity.window.decorView)
        }
        for (root in roots) {
            // Told apart by its content, not by being the newest window: it may
            // not be up yet when the app stops, and a sheet would be taken for it.
            if (root !is ViewGroup || ReactFindViewUtil.findView(root, LOCK_SCREEN_ID) != null) continue
            val cover = View(activity).apply {
                setBackgroundColor(color)
                // Nothing under the cover can be tapped.
                isClickable = true
                elevation = 10_000f
            }
            root.addView(cover, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            covers.add(WeakReference(cover))
            // A dialog can show its last frame once more on the way back, before
            // it has drawn the cover. Its opacity is the window manager's to
            // apply and needs no drawing.
            if (root !== activity.window.decorView) {
                setOpacity(root, 0f)
                hidden.add(WeakReference(root))
            }
        }
    }

    private fun setOpacity(root: View, opacity: Float) {
        // Dismissed in the meantime: there is no window left to change.
        if (!root.isAttachedToWindow) return
        val params = root.layoutParams as? WindowManager.LayoutParams ?: return
        params.alpha = opacity
        root.context.getSystemService(WindowManager::class.java).updateViewLayout(root, params)
    }

    fun reveal() {
        for (ref in covers) {
            val cover = ref.get() ?: continue
            (cover.parent as? ViewGroup)?.removeView(cover)
        }
        covers.clear()
        for (ref in hidden) {
            setOpacity(ref.get() ?: continue, 1f)
        }
        hidden.clear()
    }
}
