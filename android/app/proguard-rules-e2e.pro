# localRelease only: Detox's test APK brings kotlin-reflect into the app's
# process, and kotlin.jvm.internal.Reflection then switches the app to it.
# The test APK's Kotlin reads stdlib members the app never uses (kotlin.Result,
# kotlin.ranges, …), which R8 strips, so the launch dies with
# NoClassDefFoundError. Detox's own proguard-rules-app.pro keeps only a subset.
-keep class kotlin.** { *; }
