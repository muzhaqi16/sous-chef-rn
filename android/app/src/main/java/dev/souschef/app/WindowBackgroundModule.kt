package dev.souschef.app

import android.app.UiModeManager
import android.graphics.Color
import android.os.Build
import androidx.core.view.WindowCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Points the navigation bar's buttons at the app's theme rather than the
 * system's. React Native's `StatusBar` covers the status bar only, and its
 * edge-to-edge setup reads the system theme once, at launch. From Android 12,
 * also records the app's night mode, which the system keeps and draws the next
 * launch's splash screen in.
 */
class WindowBackgroundModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = NAME

  @Suppress("DEPRECATION")
  @ReactMethod
  fun setTheme(theme: String, followsSystem: Boolean) {
    val activity = reactApplicationContext.currentActivity ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      // AUTO sets no night mode of the app's own, so the system's applies.
      activity.getSystemService(UiModeManager::class.java)?.setApplicationNightMode(
        when {
          followsSystem -> UiModeManager.MODE_NIGHT_AUTO
          theme == "dark" -> UiModeManager.MODE_NIGHT_YES
          else -> UiModeManager.MODE_NIGHT_NO
        },
      )
    }
    activity.runOnUiThread {
      val window = activity.window
      // Edge-to-edge paints a scrim below API 29. Button colour is settable from
      // API 26 only, so below that the scrim stays to keep the buttons legible.
      when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ->
          window.isNavigationBarContrastEnforced = false
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ->
          window.navigationBarColor = Color.TRANSPARENT
      }
      WindowCompat.getInsetsController(window, window.decorView)
        .isAppearanceLightNavigationBars = theme != "dark"
    }
  }

  companion object {
    const val NAME = "WindowBackgroundModule"
  }
}
