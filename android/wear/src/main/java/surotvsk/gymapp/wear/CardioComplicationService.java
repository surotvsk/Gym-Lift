package surotvsk.gymapp.wear;

import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.wear.watchface.complications.data.ComplicationData;
import androidx.wear.watchface.complications.data.ComplicationType;
import androidx.wear.watchface.complications.data.CountUpTimeReference;
import androidx.wear.watchface.complications.data.MonochromaticImage;
import androidx.wear.watchface.complications.data.PlainComplicationText;
import androidx.wear.watchface.complications.data.ShortTextComplicationData;
import androidx.wear.watchface.complications.data.TimeDifferenceComplicationText;
import androidx.wear.watchface.complications.data.TimeDifferenceStyle;
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceService;
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester;
import androidx.wear.watchface.complications.datasource.ComplicationRequest;
import java.time.Instant;
import org.json.JSONObject;

/** Komplikácia ciferníka: uplynulý čas kardio stopiek (bežia = systémový stopky text, pozastavené = pevný čas). */
public final class CardioComplicationService extends ComplicationDataSourceService {
    private static final int REQUEST_CODE = 24;

    /** Požiada systém o novú hodnotu komplikácie; volá sa pri každej zmene stopiek. */
    static void refresh(Context context) {
        ComplicationDataSourceUpdateRequester.Companion
            .create(context, new ComponentName(context, CardioComplicationService.class)).requestUpdateAll();
    }

    @Override public void onComplicationRequest(@NonNull ComplicationRequest request, @NonNull ComplicationRequestListener listener) {
        try {
            if (request.getComplicationType() != ComplicationType.SHORT_TEXT) { listener.onComplicationData(null); return; }
            WatchJournal journal = WatchLink.get(this).journal();
            JSONObject session = journal.openSession();
            JSONObject sw = WatchJournal.stopwatchOf(session);
            String cardio = getString(R.string.cardio);
            ShortTextComplicationData.Builder builder;
            if (sw == null) {
                builder = new ShortTextComplicationData.Builder(new PlainComplicationText.Builder(cardio).build(),
                    new PlainComplicationText.Builder(cardio).build());
            } else {
                long elapsed = journal.stopwatchMs(session);
                String description = getString(R.string.cardio);
                if (WatchJournal.stopwatchRunning(session)) {
                    // Začiatok sa odvodí z denníka (uplynulý čas bez pozastavení), takže pauzy sa nezapočítajú.
                    Instant start = Instant.ofEpochMilli(System.currentTimeMillis() - elapsed);
                    builder = new ShortTextComplicationData.Builder(
                        new TimeDifferenceComplicationText.Builder(TimeDifferenceStyle.STOPWATCH, new CountUpTimeReference(start)).build(),
                        new PlainComplicationText.Builder(description).build());
                } else {
                    builder = new ShortTextComplicationData.Builder(new PlainComplicationText.Builder(clock(elapsed / 1000)).build(),
                        new PlainComplicationText.Builder(description).build());
                }
            }
            listener.onComplicationData(builder.setMonochromaticImage(image()).setTapAction(open()).build());
        } catch (Exception e) {
            try { listener.onComplicationData(null); } catch (Exception ignored) { /* spojenie so systémom už neexistuje */ }
        }
    }

    @Nullable @Override public ComplicationData getPreviewData(@NonNull ComplicationType type) {
        if (type != ComplicationType.SHORT_TEXT) return null;
        return new ShortTextComplicationData.Builder(new PlainComplicationText.Builder("12:34").build(),
            new PlainComplicationText.Builder(getString(R.string.cardio)).build()).setMonochromaticImage(image()).build();
    }

    private MonochromaticImage image() {
        return new MonochromaticImage.Builder(Icon.createWithResource(this, R.drawable.ic_cardio_stopwatch)).build();
    }
    private PendingIntent open() {
        Intent intent = new Intent(this, WatchActivity.class).setAction(CardioOngoing.OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, REQUEST_CODE, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private static String clock(long seconds) {
        long h = seconds / 3600, m = seconds / 60 % 60, s = seconds % 60;
        return h > 0 ? String.format(java.util.Locale.ROOT, "%d:%02d:%02d", h, m, s) : String.format(java.util.Locale.ROOT, "%02d:%02d", m, s);
    }
}
