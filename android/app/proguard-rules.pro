# GymQuest phone release (R8 full mode, shrinkResources).
#
# Already covered elsewhere, so NOT repeated here:
#  - Capacitor consumer rules keep every @CapacitorPlugin public class (Gym*Plugin) with its
#    @PluginMethod / @ActivityCallback / @PermissionCallback / @Permission methods, and all Plugin subclasses.
#  - AAPT2 generates keep rules for every class named in AndroidManifest.xml (MainActivity, HealthPrivacyActivity,
#    GymWearListenerService, GymRest*/GymPhase* receivers and services).
#  - proguard-android-optimize.txt keeps @JavascriptInterface methods; Health Connect, Credentials, Firebase,
#    play-services and coroutines ship their own consumer rules.
# The app has no reflection of its own and its JSON contracts (Wear protocol, plugin payloads) use string keys,
# so nothing else needs to be kept.

# Capacitor reads @CapacitorPlugin(name = ...) and the @PluginMethod annotations at run time.
# SourceFile/LineNumberTable + renamed source file: readable crash stack traces via the mapping.txt in the AAB.
-keepattributes *Annotation*,SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
