# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Keep Travel Moods custom Capacitor plugin & MediaSessionService classes intact in release builds
-keep class com.travelmoods.app.AppUpdatePlugin { *; }
-keep class com.travelmoods.app.NativeQueuePlugin { *; }
-keep class com.travelmoods.app.NativeQueueService { *; }
-keep class com.travelmoods.app.NativeQueueService$* { *; }
-keep class com.travelmoods.app.OfflineAudioStore { *; }
-keep class com.travelmoods.app.OfflineAudioStore$* { *; }
-keep class com.travelmoods.app.TravelMoodsWidgetProvider { *; }
-keep class io.capawesome.capacitorjs.plugins.liveupdate.** { *; }

# Keep Media3 / ExoPlayer classes intact for release minification
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**



# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
