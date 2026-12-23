package com.anonymous.bulwarkmobile

import android.app.Application
import android.content.Context
import android.content.res.Configuration

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.config.ReactFeatureFlags
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint

import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // FCM is not autolinkable: it lives in this app module.
          add(BulwarkFcmPackage())
        }
    )
  }

  override fun attachBaseContext(base: Context) {
    super.attachBaseContext(base)
    // Before the content providers start, which run ahead of onCreate and
    // may already open connections.
    PostQuantumTls.install()
  }

  override fun onCreate() {
    super.onCreate()
    HttpConnections.install(this)
    // A mouse pointer over a view reaches JS only as a W3C pointer event
    // (onPointerEnter/onPointerLeave), which React Native sends with this on.
    // The mail rows' hover actions (RowHoverActions) depend on it. It applies
    // to every input: each touch event gets one more hit test, and JS hears
    // only of the views that listen.
    @Suppress("DEPRECATION")
    ReactFeatureFlags.dispatchPointerEvents = true
    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}
