package surotvsk.gymapp.wear;

import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.wear.protolayout.expression.DynamicBuilders.DynamicFloat;
import androidx.wear.protolayout.expression.DynamicBuilders.DynamicInstant;
import androidx.wear.watchface.complications.data.ComplicationData;
import androidx.wear.watchface.complications.data.ComplicationText;
import androidx.wear.watchface.complications.data.ComplicationType;
import androidx.wear.watchface.complications.data.CountUpTimeReference;
import androidx.wear.watchface.complications.data.LongTextComplicationData;
import androidx.wear.watchface.complications.data.MonochromaticImage;
import androidx.wear.watchface.complications.data.PlainComplicationText;
import androidx.wear.watchface.complications.data.RangedValueComplicationData;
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
    /** Pevný cieľ prstenca: 30 minút. */
    private static final float GOAL_SECONDS = 1800f;

    /** Požiada systém o novú hodnotu komplikácie; volá sa pri každej zmene stopiek. */
    static void refresh(Context context) {
        ComplicationDataSourceUpdateRequester.Companion
            .create(context, new ComponentName(context, CardioComplicationService.class)).requestUpdateAll();
    }

    @Override public void onComplicationRequest(@NonNull ComplicationRequest request, @NonNull ComplicationRequestListener listener) {
        try {
            ComplicationType type = request.getComplicationType();
            if (type != ComplicationType.SHORT_TEXT && type != ComplicationType.LONG_TEXT && type != ComplicationType.RANGED_VALUE) { listener.onComplicationData(null); return; }
            WatchJournal journal = WatchLink.get(this).journal();
            JSONObject session = journal.openSession();
            JSONObject sw = WatchJournal.stopwatchOf(session);
            String cardio = getString(R.string.cardio);
            ComplicationText title = new PlainComplicationText.Builder(cardio).build();
            ComplicationText time = title;
            String description = cardio;
            long elapsedMs = 0;
            Instant runningStart = null;
            if (sw != null) {
                elapsedMs = journal.stopwatchMs(session);
                String label = sw.optString("label");
                description = label.isEmpty() ? kindName(sw.optString("kind")) : label;
                title = new PlainComplicationText.Builder(description).build();
                if (WatchJournal.stopwatchRunning(session)) {
                    // Začiatok sa odvodí z denníka (uplynulý čas bez pozastavení), takže pauzy sa nezapočítajú.
                    runningStart = Instant.ofEpochMilli(System.currentTimeMillis() - elapsedMs);
                    time = new TimeDifferenceComplicationText.Builder(TimeDifferenceStyle.STOPWATCH, new CountUpTimeReference(runningStart)).build();
                } else {
                    time = new PlainComplicationText.Builder(clock(elapsedMs / 1000)).build();
                }
            }
            ComplicationText desc = new PlainComplicationText.Builder(description).build();
            ComplicationData data;
            if (type == ComplicationType.LONG_TEXT) {
                data = new LongTextComplicationData.Builder(time, desc).setTitle(title)
                    .setMonochromaticImage(image()).setTapAction(open()).build();
            } else if (type == ComplicationType.RANGED_VALUE) {
                float fallback = Math.min(GOAL_SECONDS, elapsedMs / 1000f);
                RangedValueComplicationData.Builder ring;
                if (runningStart != null && Build.VERSION.SDK_INT >= 33) {
                    // Dynamické hodnoty vyžadujú Wear OS 4 (API 33); staršie hodinky dostanú pevnú hodnotu a obnovu každých 5 minút.
                    // Systém sám posúva prstenec podľa platformového času; aplikácia ho neprepisuje.
                    DynamicFloat raw = DynamicInstant.withSecondsPrecision(runningStart)
                        .durationUntil(DynamicInstant.platformTimeWithSecondsPrecision()).toIntSeconds().asFloat();
                    DynamicFloat low = DynamicFloat.onCondition(raw.lt(0f)).use(0f).elseUse(raw);
                    DynamicFloat value = DynamicFloat.onCondition(low.gt(GOAL_SECONDS)).use(GOAL_SECONDS).elseUse(low);
                    ring = new RangedValueComplicationData.Builder(value, fallback, 0f, GOAL_SECONDS, desc);
                } else {
                    ring = new RangedValueComplicationData.Builder(fallback, 0f, GOAL_SECONDS, desc);
                }
                data = ring.setText(time).setMonochromaticImage(image()).setTapAction(open()).build();
            } else {
                data = new ShortTextComplicationData.Builder(time, desc).setMonochromaticImage(image()).setTapAction(open()).build();
            }
            listener.onComplicationData(data);
        } catch (Exception e) {
            try { listener.onComplicationData(null); } catch (Exception ignored) { /* spojenie so systémom už neexistuje */ }
        }
    }

    @Nullable @Override public ComplicationData getPreviewData(@NonNull ComplicationType type) {
        ComplicationText time = new PlainComplicationText.Builder("12:34").build();
        ComplicationText cardio = new PlainComplicationText.Builder(getString(R.string.cardio)).build();
        if (type == ComplicationType.LONG_TEXT) {
            return new LongTextComplicationData.Builder(time, cardio).setTitle(cardio).setMonochromaticImage(image()).build();
        }
        if (type == ComplicationType.RANGED_VALUE) {
            return new RangedValueComplicationData.Builder(754f, 0f, GOAL_SECONDS, cardio)
                .setText(time).setMonochromaticImage(image()).build();
        }
        if (type != ComplicationType.SHORT_TEXT) return null;
        return new ShortTextComplicationData.Builder(time, cardio).setMonochromaticImage(image()).build();
    }

    /** Názov druhu kardia v jazyku hodiniek (pre stopky bez vlastného názvu). */
    static String kindName(Context context, String kind) {
        switch (kind) {
            case "run": return context.getString(R.string.cardio_kind_run);
            case "walk": return context.getString(R.string.cardio_kind_walk);
            case "cycle": return context.getString(R.string.cardio_kind_cycle);
            case "row": return context.getString(R.string.cardio_kind_row);
            case "elliptical": return context.getString(R.string.cardio_kind_elliptical);
            case "stairs": return context.getString(R.string.cardio_kind_stairs);
            default: return context.getString(R.string.cardio_kind_custom);
        }
    }
    private String kindName(String kind) { return kindName(this, kind); }

    private MonochromaticImage image() {
        return new MonochromaticImage.Builder(Icon.createWithResource(this, R.drawable.ic_cardio_stopwatch)).build();
    }
    private PendingIntent open() {
        Intent intent = new Intent(this, WatchActivity.class).setAction(CardioOngoing.OPEN)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, REQUEST_CODE, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    static String clock(long seconds) {
        long h = seconds / 3600, m = seconds / 60 % 60, s = seconds % 60;
        return h > 0 ? String.format(java.util.Locale.ROOT, "%d:%02d:%02d", h, m, s) : String.format(java.util.Locale.ROOT, "%02d:%02d", m, s);
    }
}
