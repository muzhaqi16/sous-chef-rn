package dev.souschef.app

import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerClient.InstallReferrerResponse
import com.android.installreferrer.api.InstallReferrerStateListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Google Play's install referrer: the `referrer` the store link carried and when
 * the install began. Resolves null when this Play Store never will say, and
 * rejects when Play cannot say NOW (no Play Store bound yet, Play updating
 * itself, a dropped connection), so the caller asks again on a later launch.
 */
class InstallReferrerModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = NAME

  @ReactMethod
  fun read(promise: Promise) {
    val client = InstallReferrerClient.newBuilder(reactApplicationContext).build()
    // Play may report a disconnect after it answered; only the first settles.
    val settled = AtomicBoolean(false)
    fun settle(answer: () -> Unit) {
      if (settled.compareAndSet(false, true)) {
        answer()
        client.endConnection()
      }
    }
    fun unavailable(reason: String, cause: Throwable? = null) =
      settle { promise.reject(E_UNAVAILABLE, reason, cause) }
    try {
      client.startConnection(object : InstallReferrerStateListener {
        override fun onInstallReferrerSetupFinished(responseCode: Int) {
          when (responseCode) {
            InstallReferrerResponse.OK -> {
              val details = try {
                client.installReferrer
              } catch (e: Exception) {
                unavailable("Play dropped the referrer read", e)
                return
              }
              settle {
                promise.resolve(
                  Arguments.createMap().apply {
                    putString("referrer", details.installReferrer ?: "")
                    putDouble("installBeganAt", details.installBeginTimestampSeconds * 1000.0)
                  },
                )
              }
            }
            InstallReferrerResponse.SERVICE_UNAVAILABLE,
            InstallReferrerResponse.SERVICE_DISCONNECTED ->
              unavailable("Play answered $responseCode")
            // FEATURE_NOT_SUPPORTED, DEVELOPER_ERROR, PERMISSION_ERROR: asking
            // again gets the same answer.
            else -> settle { promise.resolve(null) }
          }
        }

        override fun onInstallReferrerServiceDisconnected() {
          unavailable("Play disconnected")
        }
      })
    } catch (e: Exception) {
      unavailable("Play could not be reached", e)
    }
  }

  companion object {
    const val NAME = "InstallReferrerModule"
    private const val E_UNAVAILABLE = "E_INSTALL_REFERRER_UNAVAILABLE"
  }
}
