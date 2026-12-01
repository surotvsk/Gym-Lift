package surotvsk.gymapp.wear;

import android.app.Application;
import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Lokálna ukážka v samostatnom APK; nikdy nevytvára skutočnú telefónnu väzbu. */
public final class DemoApplication extends Application implements Application.ActivityLifecycleCallbacks {
    @Override public void onCreate() {
        super.onCreate();
        try (InputStream input = getAssets().open("demo-default-workouts.json")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream(input.available());
            byte[] buffer = new byte[4096];
            for (int n; (n = input.read(buffer)) != -1;) bytes.write(buffer, 0, n);
            JSONObject pack = new JSONObject(bytes.toString(StandardCharsets.UTF_8.name()));
            long now = System.currentTimeMillis();
            pack.put("createdAt", now).put("expiresAt", now + 7L * 24 * 3600 * 1000);
            WatchJournal journal = WatchLink.get(this).journal();
            // Obnovenie platnosti nemení dokončené série ani rozbehnutý tréning.
            journal.bind(pack.getString("epoch"), pack.getString("workspace"));
            journal.acceptPack(pack);
        } catch (Exception e) {
            throw new IllegalStateException("demo_workouts_unavailable", e);
        }
        registerActivityLifecycleCallbacks(this);
    }

    // Iba lokálna ukážka zostáva viditeľná; skutočná aplikácia naďalej šetrí batériu.
    @Override public void onActivityResumed(Activity activity) {
        activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
    @Override public void onActivityCreated(Activity activity, Bundle state) {}
    @Override public void onActivityStarted(Activity activity) {}
    @Override public void onActivityPaused(Activity activity) {}
    @Override public void onActivityStopped(Activity activity) {}
    @Override public void onActivitySaveInstanceState(Activity activity, Bundle state) {}
    @Override public void onActivityDestroyed(Activity activity) {}
}
