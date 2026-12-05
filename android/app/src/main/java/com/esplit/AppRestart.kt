package com.esplit

import com.facebook.react.BaseReactPackage
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

/**
 * Reloads the app so a new layout direction (I18nManager.forceRTL) applies at once.
 * Closing the app is not enough on Android: the React instance outlives the
 * activity, so JS would keep the old direction while native layout reads the new one.
 */
class AppRestartModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = NAME

  @ReactMethod
  fun restart() {
    val app = reactApplicationContext.applicationContext as ReactApplication
    UiThreadUtil.runOnUiThread { app.reactHost?.reload("Layout direction changed") }
  }

  companion object {
    const val NAME = "AppRestart"
  }
}

class AppRestartPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == AppRestartModule.NAME) AppRestartModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf(
      AppRestartModule.NAME to
        ReactModuleInfo(AppRestartModule.NAME, AppRestartModule.NAME, false, false, false, false),
    )
  }
}
