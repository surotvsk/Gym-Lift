package surotvsk.gymapp.wear;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.concurrent.futures.CallbackToFutureAdapter;
import androidx.wear.protolayout.ActionBuilders;
import androidx.wear.protolayout.ColorBuilders;
import androidx.wear.protolayout.DimensionBuilders;
import androidx.wear.protolayout.LayoutElementBuilders;
import androidx.wear.protolayout.ModifiersBuilders;
import androidx.wear.protolayout.ResourceBuilders;
import androidx.wear.protolayout.TimelineBuilders;
import androidx.wear.protolayout.expression.DynamicBuilders;
import androidx.wear.tiles.RequestBuilders;
import androidx.wear.tiles.TileBuilders;
import androidx.wear.tiles.TileService;
import com.google.common.util.concurrent.ListenableFuture;
import java.time.Instant;
import org.json.JSONObject;

/** Dlaždica: jedno veľké tlačidlo Cardio; pri bežiacich/pozastavených stopkách ich druh a čas (tik rieši systém). */
public final class CardioTileService extends TileService {
    private static final String VERSION = "1";
    private static final String ICON = "cardio";
    private static final int LIME = 0xFFD6F35A;
    private static final int PANEL = 0xFF1A1A1C;

    /** Požiada systém o novú dlaždicu; volá sa pri každej zmene stopiek spolu s komplikáciou. */
    static void refresh(Context context) {
        try { TileService.getUpdater(context).requestUpdate(CardioTileService.class); }
        catch (RuntimeException ignored) { /* dlaždica nemusí byť pridaná; nič sa neaktualizuje */ }
    }

    @NonNull @Override
    protected ListenableFuture<TileBuilders.Tile> onTileRequest(@NonNull RequestBuilders.TileRequest request) {
        return CallbackToFutureAdapter.getFuture(completer -> {
            try {
                LayoutElementBuilders.LayoutElement root = layout();
                completer.set(new TileBuilders.Tile.Builder().setResourcesVersion(VERSION)
                    .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(root)).build());
            } catch (Exception e) {
                completer.setException(e);
            }
            return "cardio-tile";
        });
    }

    @NonNull @Override
    protected ListenableFuture<ResourceBuilders.Resources> onTileResourcesRequest(@NonNull RequestBuilders.ResourcesRequest request) {
        return CallbackToFutureAdapter.getFuture(completer -> {
            completer.set(new ResourceBuilders.Resources.Builder().setVersion(VERSION).addIdToImageMapping(ICON,
                new ResourceBuilders.ImageResource.Builder().setAndroidResourceByResId(
                    new ResourceBuilders.AndroidImageResourceByResId.Builder().setResourceId(R.drawable.ic_cardio_stopwatch).build()).build()).build());
            return "cardio-tile-resources";
        });
    }

    private LayoutElementBuilders.LayoutElement layout() {
        WatchJournal journal = WatchLink.get(this).journal();
        JSONObject session = journal.openSession();
        JSONObject sw = WatchJournal.stopwatchOf(session);
        LayoutElementBuilders.Column.Builder column = new LayoutElementBuilders.Column.Builder()
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .addContent(new LayoutElementBuilders.Image.Builder().setResourceId(ICON)
                .setWidth(DimensionBuilders.dp(36)).setHeight(DimensionBuilders.dp(36))
                .setColorFilter(new LayoutElementBuilders.ColorFilter.Builder().setTint(ColorBuilders.argb(LIME)).build()).build());
        if (sw == null) {
            column.addContent(text(getString(R.string.cardio), 22, null));
        } else {
            String label = sw.optString("label");
            column.addContent(text(label.isEmpty() ? CardioComplicationService.kindName(this, sw.optString("kind")) : label, 14, null));
            long elapsed = journal.stopwatchMs(session);
            if (WatchJournal.stopwatchRunning(session)) {
                // Začiatok sa odvodí z denníka (bez pauz); tik času robí systém, dlaždica sa nemusí obnovovať.
                Instant start = Instant.ofEpochMilli(System.currentTimeMillis() - elapsed);
                DynamicBuilders.DynamicDuration since = DynamicBuilders.DynamicInstant.withSecondsPrecision(start)
                    .durationUntil(DynamicBuilders.DynamicInstant.platformTimeWithSecondsPrecision());
                DynamicBuilders.DynamicInt32.IntFormatter two = new DynamicBuilders.DynamicInt32.IntFormatter.Builder().setMinIntegerDigits(2).build();
                DynamicBuilders.DynamicString dynamic = since.toIntMinutes().format(two)
                    .concat(DynamicBuilders.DynamicString.constant(":")).concat(since.getSecondsPart().format(two));
                column.addContent(text(CardioComplicationService.clock(elapsed / 1000), 28, dynamic));
            } else {
                column.addContent(text(CardioComplicationService.clock(elapsed / 1000), 28, null));
            }
        }
        ModifiersBuilders.Clickable open = new ModifiersBuilders.Clickable.Builder().setId("open")
            .setOnClick(new ActionBuilders.LaunchAction.Builder().setAndroidActivity(
                new ActionBuilders.AndroidActivity.Builder().setPackageName(getPackageName()).setClassName(WatchActivity.class.getName())
                    .addKeyToExtraMapping(CardioOngoing.EXTRA_OPEN, ActionBuilders.booleanExtra(true)).build()).build()).build();
        return new LayoutElementBuilders.Box.Builder()
            .setWidth(DimensionBuilders.expand()).setHeight(DimensionBuilders.expand())
            .setHorizontalAlignment(LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER)
            .setVerticalAlignment(LayoutElementBuilders.VERTICAL_ALIGN_CENTER)
            .setModifiers(new ModifiersBuilders.Modifiers.Builder().setClickable(open)
                .setPadding(new ModifiersBuilders.Padding.Builder().setAll(DimensionBuilders.dp(8)).build())
                .setBackground(new ModifiersBuilders.Background.Builder().setColor(ColorBuilders.argb(PANEL))
                    .setCorner(new ModifiersBuilders.Corner.Builder().setRadius(DimensionBuilders.dp(200)).build()).build()).build())
            .addContent(column.build()).build();
    }

    private LayoutElementBuilders.Text text(String value, int sp, DynamicBuilders.DynamicString dynamic) {
        androidx.wear.protolayout.TypeBuilders.StringProp.Builder prop = new androidx.wear.protolayout.TypeBuilders.StringProp.Builder(value);
        if (dynamic != null) prop.setDynamicValue(dynamic);
        LayoutElementBuilders.Text.Builder builder = new LayoutElementBuilders.Text.Builder().setText(prop.build());
        /* Dynamický text potrebuje rozmer pre rozloženie, inak ho vykresľovač skryje. */
        if (dynamic != null) builder.setLayoutConstraintsForDynamicText(new androidx.wear.protolayout.TypeBuilders.StringLayoutConstraint.Builder("000:00").build());
        return builder
            .setFontStyle(new LayoutElementBuilders.FontStyle.Builder().setSize(DimensionBuilders.sp(sp)).setWeight(LayoutElementBuilders.FONT_WEIGHT_BOLD)
                .setColor(ColorBuilders.argb(0xFFF4F3EF)).build()).build();
    }
}
