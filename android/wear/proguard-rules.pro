# GymQuest watch release (R8 full mode, shrinkResources).
#
# Nothing to keep by hand: AAPT2 keeps every manifest class (WatchActivity, WatchListenerService,
# WatchTimerReceiver), the watch has no reflection or WebView, play-services-wearable ships its own consumer
# rules, and the Wear JSON contracts use string keys.

# Readable crash stack traces via the mapping.txt embedded in the AAB.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
