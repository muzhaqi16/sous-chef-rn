package dev.souschef.app

import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

/**
 * Sets the app's language as the phone's per-app language: Android 13+ keeps
 * it and shows it in the system's settings, and AppCompat keeps it below that
 * (`autoStoreLocales` in the manifest).
 */
class AppLanguageModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = NAME

  @ReactMethod
  fun setLanguage(tag: String) {
    // AppCompat applies it to its running activities, from the main thread.
    UiThreadUtil.runOnUiThread {
      AppCompatDelegate.setApplicationLocales(LocaleListCompat.forLanguageTags(tag))
    }
  }

  companion object {
    const val NAME = "AppLanguageModule"
  }
}
