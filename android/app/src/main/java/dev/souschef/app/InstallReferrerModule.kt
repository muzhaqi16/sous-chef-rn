package dev.souschef.app

import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Google Play's install referrer: the `referrer` the store link carried and when
 * the install began. Resolves null, never rejects, when Play cannot say (an
 * install Play did not make, an old Play Store, a dropped connection).
 */
class InstallReferrerModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = NAME

  @ReactMethod
  fun read(promise: Promise) {
    val client = InstallReferrerClient.newBuilder(reactApplicationContext).build()
    // Play may report a disconnect after it answered; only the first settles.
    val settled = AtomicBoolean(false)
    fun settle(value: Any?) {
      if (settled.compareAndSet(false, true)) {
        promise.resolve(value)
        client.endConnection()
      }
    }
    try {
      client.startConnection(object : InstallReferrerStateListener {
        override fun onInstallReferrerSetupFinished(responseCode: Int) {
          if (responseCode != InstallReferrerClient.InstallReferrerResponse.OK) {
            settle(null)
            return
          }
          val details = try {
            client.installReferrer
          } catch (e: Exception) {
            null
          }
          settle(
            details?.let {
              Arguments.createMap().apply {
                putString("referrer", it.installReferrer ?: "")
                putDouble("installBeganAt", it.installBeginTimestampSeconds * 1000.0)
              }
            },
          )
        }

        override fun onInstallReferrerServiceDisconnected() {
          settle(null)
        }
      })
    } catch (e: Exception) {
      settle(null)
    }
  }

  companion object {
    const val NAME = "InstallReferrerModule"
  }
}
