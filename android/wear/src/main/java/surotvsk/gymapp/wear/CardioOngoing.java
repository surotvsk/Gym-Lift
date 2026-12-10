package surotvsk.gymapp.wear;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.SystemClock;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.wear.ongoing.OngoingActivity;
import androidx.wear.ongoing.Status;
import org.json.JSONObject;

/** Stopky meria denník; systém vykresľuje čas aj bez bežiaceho procesu. */
final class CardioOngoing {
    static final String OPEN = "surotvsk.gymapp.wear.OPEN_CARDIO";
    /** Extra, ktorým dlaždica otvorí stránku kardia (LaunchAction nemôže nastaviť akciu zámeru). */
    static final String EXTRA_OPEN = "surotvsk.gymapp.wear.OPEN_CARDIO";
    private static final String CHANNEL = "cardio_stopwatch";
    private static final int ID = 23;

    static boolean enabled(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() && (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    static Intent settings(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        Intent intent = manager.areNotificationsEnabled() && manager.getNotificationChannel(CHANNEL) != null
            ? new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL)
            : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        return intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
    }

    static void sync(Context context, WatchJournal journal) {
        CardioComplicationService.refresh(context);
        CardioTileService.refresh(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        JSONObject session = journal.openSession();
        if (WatchJournal.stopwatchOf(session) == null) {
            manager.cancel(ID);
            return;
        }
        if (!enabled(context)) return;

        String title = context.getString(R.string.cardio);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW));
        Intent intent = new Intent(context, WatchActivity.class).setAction(OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(context, ID, intent, PendingIntent.FLAG_IMMUTABLE);
        long elapsed = journal.stopwatchMs(session);
        long now = SystemClock.elapsedRealtime();
        boolean running = WatchJournal.stopwatchRunning(session);
        Status.StopwatchPart time = new Status.StopwatchPart(now - elapsed, running ? -1 : now);
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, CHANNEL)
            .setContentTitle(title).setSmallIcon(R.drawable.ic_cardio_stopwatch).setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_WORKOUT).setOnlyAlertOnce(true).setLocalOnly(true).setOngoing(true);
        Status status;
        if (running) {
            notification.setWhen(System.currentTimeMillis() - elapsed).setShowWhen(true).setUsesChronometer(true);
            status = Status.forPart(time);
        } else {
            String paused = context.getString(R.string.paused);
            notification.setContentText(paused).setShowWhen(false);
            status = new Status.Builder().addTemplate("#paused# · #time#")
                .addPart("paused", new Status.TextPart(paused)).addPart("time", time).build();
        }
        new OngoingActivity.Builder(context, ID, notification).setTitle(title).setStatus(status).build().apply(context);
        try { manager.notify(ID, notification.build()); }
        catch (SecurityException ignored) { /* Povolenie sa mohlo odvolať medzi kontrolou a odoslaním. */ }
    }
}
