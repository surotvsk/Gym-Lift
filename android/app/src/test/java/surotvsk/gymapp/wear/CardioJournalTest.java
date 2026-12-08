package surotvsk.gymapp.wear;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import java.util.LinkedHashSet;
import java.util.UUID;

/** Kardio: tvar balíka/operácie, dôkazy o podpore na telefóne, prehrávanie a stav stopiek na hodinkách. */
public class CardioJournalTest {
    private static final String EPOCH = "epoch-1", WS = "ws-1", NODE = "phone-1", CARDIO_REV = "cardio-rev-1";
    private OfflineJournalTest.Env env; private OfflineJournalTest.MemoryStore watchStore, phoneStore;
    private WatchJournal watch; private PhoneInbox inbox; private JSONObject config;

    @Before public void setUp() throws Exception {
        env = new OfflineJournalTest.Env(); watchStore = new OfflineJournalTest.MemoryStore(); phoneStore = new OfflineJournalTest.MemoryStore();
        watch = new WatchJournal(watchStore, env); inbox = new PhoneInbox(phoneStore, env);
        config = new JSONObject().put("enabled", true).put("epoch", EPOCH).put("workspace", WS).put("peer", NODE).put("label", "Phone");
        watch.bind(EPOCH, WS);
    }

    /* ---------- pomocné tvary ---------- */
    static JSONObject cardioPlan(String rev) throws Exception {
        return new JSONObject().put("planId", "cardio").put("planRev", rev).put("name", "Cardio").put("slots", new JSONArray());
    }
    static JSONObject cardioTemplate() throws Exception {
        return new JSONObject().put("v", 1).put("plan", new JSONObject().put("id", "cardio")).put("rows", new JSONArray());
    }
    JSONObject pack(String rev, JSONObject active, boolean cardio) throws Exception {
        JSONObject p = new JSONObject().put("v", 1).put("epoch", EPOCH).put("workspace", WS).put("packRev", rev).put("createdAt", env.now)
            .put("expiresAt", env.now + 7L * 24 * 3600 * 1000).put("plans", new JSONArray().put(OfflineJournalTest.plan("plan-1", "rev-1")))
            .put("active", active == null ? JSONObject.NULL : active).put("truncated", false);
        if (cardio) p.put("cardioPlan", cardioPlan(CARDIO_REV));
        return p;
    }
    static JSONObject templates(boolean active, boolean cardio) throws Exception {
        JSONObject t = new JSONObject().put("rev-1", new JSONObject().put("canonical", "original-template"));
        if (active) t.put("active", new JSONObject().put("canonical", "active-template"));
        if (cardio) t.put(CARDIO_REV, cardioTemplate());
        return t;
    }
    void publish(String rev, JSONObject active, boolean cardio) throws Exception {
        JSONObject sent = inbox.publishPack(config, pack(rev, active, cardio), templates(active != null, cardio));
        assertTrue(watch.acceptPack(sent));
    }
    int sync() {
        int acks = 0;
        for (JSONObject batch : watch.pendingBatches(null)) {
            PhoneInbox.Accepted a = inbox.accept(config, NODE, batch);
            if (a.ack != null) { watch.ack(a.ack); acks++; }
        }
        return acks;
    }
    /** Jedna dokončená kardio doba: stopky bežia `ms` milisekúnd monotónnych hodín. */
    int cardio(String session, String kind, long ms) {
        String sw = watch.startStopwatch(session, kind);
        env.mono += ms; env.now += ms;
        return watch.saveStopwatch(session, sw);
    }
    static JSONObject cardioOp(long seq, String kind, Object seconds) throws Exception {
        return new JSONObject().put("opId", new UUID(0x77, seq).toString()).put("seq", seq).put("type", "cardio")
            .put("at", 1_700_000_000_000L).put("cardio", new JSONObject().put("kind", kind).put("seconds", seconds));
    }
    static JSONObject plainOp(long seq, String type) throws Exception {
        return new JSONObject().put("opId", new UUID(0x55, seq).toString()).put("seq", seq).put("type", type).put("at", 1_700_000_000_000L);
    }
    static String code(Runnable r) { return assertThrows(JournalError.class, r::run).code; }
    static String reason(JSONObject op) {
        try { JournalRules.op(op); return null; } catch (JSONException e) { return e.getMessage(); }
    }
    JSONObject header(JSONObject session, long fromSeq) throws Exception {
        return new JSONObject().put("v", 1).put("epoch", EPOCH).put("workspace", WS).put("sessionId", session.getString("sessionId"))
            .put("planId", session.getString("planId")).put("planRev", session.getString("planRev")).put("packRev", session.getString("packRev"))
            .put("baselineRevision", session.get("baselineRevision")).put("startedAt", session.getLong("startedAt")).put("fromSeq", fromSeq);
    }

    /* ---------- tvar zmluvy ---------- */
    @Test public void packExtensionIsOptionalStrictAndReserved() throws Exception {
        JournalRules.pack(pack("p", null, false), env.now, 60000);              // starý v1 dokument bez rozšírenia
        JournalRules.pack(pack("p", null, true), env.now, 60000);
        JSONObject bad = pack("p", null, true);
        bad.getJSONObject("cardioPlan").put("slots", new JSONArray().put(1));
        assertThrows(JSONException.class, () -> JournalRules.pack(bad, env.now, 60000));
        JSONObject other = pack("p", null, true); other.getJSONObject("cardioPlan").put("planId", "run");
        assertThrows(JSONException.class, () -> JournalRules.pack(other, env.now, 60000));
        JSONObject extra = pack("p", null, true); extra.getJSONObject("cardioPlan").put("rows", new JSONArray());
        assertThrows(JSONException.class, () -> JournalRules.pack(extra, env.now, 60000));
        JSONObject nul = pack("p", null, false).put("cardioPlan", JSONObject.NULL);
        assertThrows(JSONException.class, () -> JournalRules.pack(nul, env.now, 60000));
        // Používateľský plán s rezervovaným ID sa nikdy neprijme.
        JSONObject reserved = pack("p", null, false);
        reserved.getJSONArray("plans").put(OfflineJournalTest.plan("cardio", "rev-9"));
        assertThrows(JSONException.class, () -> JournalRules.pack(reserved, env.now, 60000));
    }

    @Test public void seedCardioCountIsOptionalIntegerZeroToForty() throws Exception {
        JSONObject seed = new JSONObject().put("sessionId", "mk3j9x0a7b2").put("planId", "plan-1").put("planRev", "rev-1")
            .put("baselineRevision", "b").put("startedAt", env.now).put("plan", OfflineJournalTest.plan("plan-1", "rev-1"))
            .put("completedSets", new JSONObject());
        JournalRules.seed(seed);
        for (int ok : new int[]{0, 1, 40}) JournalRules.seed(new JSONObject(seed.toString()).put("cardioCount", ok));
        for (Object bad : new Object[]{-1, 41, 1.5, "3", JSONObject.NULL})
            assertThrows(JSONException.class, () -> JournalRules.seed(new JSONObject(seed.toString()).put("cardioCount", bad)));
    }

    @Test public void cardioOpHasExactShapeWithSevenKindsAndBoundedIntegerSeconds() throws Exception {
        assertEquals(7, JournalRules.CARDIO_KINDS.size());
        for (String kind : JournalRules.CARDIO_KINDS) assertNull(kind, reason(cardioOp(2, kind, 1)));
        assertNull(reason(cardioOp(2, "run", 86400)));
        assertEquals("cardio_seconds", reason(cardioOp(2, "run", 0)));
        assertEquals("cardio_seconds", reason(cardioOp(2, "run", 86401)));
        assertEquals("seconds", reason(cardioOp(2, "run", 1.5)));
        assertEquals("cardio_kind", reason(cardioOp(2, "swim", 60)));
        assertEquals("op_field", reason(cardioOp(2, "custom", 60).put("name", "x")));
        assertEquals("op_key", reason(cardioOp(2, "custom", 60).put("setKey", "k")));
        JSONObject named = cardioOp(2, "custom", 60); named.getJSONObject("cardio").put("name", "Yoga");
        assertEquals("op_cardio", reason(named));
        JSONObject metrics = cardioOp(2, "run", 60); metrics.getJSONObject("cardio").put("distance", 5);
        assertEquals("op_cardio", reason(metrics));
        JSONObject missing = cardioOp(2, "run", 60); missing.remove("cardio");
        assertNotNull(reason(missing));
        JSONObject stray = plainOp(2, "finish").put("cardio", new JSONObject().put("kind", "run").put("seconds", 5));
        assertEquals("op_cardio", reason(stray));
    }

    @Test public void replayCapsCardioAtFortyIncludingBaselineAndNeedsEvidence() throws Exception {
        JSONObject start = plainOp(1, "start");
        JournalRules.Replay full = new JournalRules.Replay(new LinkedHashSet<String>(), 39, true);
        full.apply(start, new LinkedHashSet<String>());
        full.apply(cardioOp(2, "run", 60), new LinkedHashSet<String>());
        assertEquals("cardio_full", assertThrows(JSONException.class, () -> full.apply(cardioOp(3, "run", 60), new LinkedHashSet<String>())).getMessage());
        JournalRules.Replay unsupported = new JournalRules.Replay(new LinkedHashSet<String>(), 0, false);
        unsupported.apply(start, new LinkedHashSet<String>());
        assertEquals("cardio_unsupported", assertThrows(JSONException.class, () -> unsupported.apply(cardioOp(2, "run", 60), new LinkedHashSet<String>())).getMessage());
        // finish: značky, kardio z východiska alebo kardio z operácií; inak prázdny tréning nie.
        JournalRules.Replay base = new JournalRules.Replay(new LinkedHashSet<String>(), 2, true);
        base.apply(start, new LinkedHashSet<String>());
        base.apply(plainOp(2, "finish"), new LinkedHashSet<String>());
        assertEquals("finished", base.state);
        JournalRules.Replay none = new JournalRules.Replay(new LinkedHashSet<String>(), 0, true);
        none.apply(start, new LinkedHashSet<String>());
        assertEquals("op_empty", assertThrows(JSONException.class, () -> none.apply(plainOp(2, "finish"), new LinkedHashSet<String>())).getMessage());
    }

    /* ---------- telefón: dôkazy, archív, odvolanie ---------- */
    @Test public void standaloneCardioFlowsThroughRetainedTemplateAndImportsExactlyOnce() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        JSONObject s = watch.session(id);
        assertEquals("cardio", s.getString("planId")); assertEquals(0, WatchJournal.totalKeys(s));
        assertEquals(1800, cardio(id, "run", 1_800_500));
        assertEquals(600, cardio(id, "custom", 600_000));
        watch.finish(id);
        assertEquals(1, sync());
        assertEquals(0, sync());                                     // opakovanie nič nezdvojí
        JSONObject record = inbox.drain(config).getJSONObject(0);
        assertEquals("cardio", record.getString("planId")); assertEquals(CARDIO_REV, record.getString("planRev"));
        assertEquals("cardio", record.getJSONObject("template").getJSONObject("plan").getString("id"));
        assertEquals(0, record.getJSONObject("template").getJSONArray("rows").length());
        JSONArray ops = record.getJSONArray("ops");
        assertEquals(4, ops.length());                               // start, 2x cardio, finish
        assertEquals(1800, ops.getJSONObject(1).getJSONObject("cardio").getInt("seconds"));
        assertEquals("custom", ops.getJSONObject(2).getJSONObject("cardio").getString("kind"));
        assertFalse(ops.getJSONObject(2).getJSONObject("cardio").has("name"));
        inbox.result(config, OfflineJournalTest.result(id, "imported", record.getLong("ackSeq")));
        assertEquals(0, inbox.drain(config).length());
        assertTrue(watch.phoneStatuses(inbox.snapshotJournal(config)));
        assertEquals(0, watch.sessions().size());
    }

    @Test public void startWithoutCardioEvidenceIsRefusedOnWatchAndPhone() throws Exception {
        publish("pack-1", null, false);
        assertEquals("cardio_unsupported", code(() -> watch.startCardio()));
        String id = watch.startPlan("plan-1");                      // sila bez kardia ostáva
        assertEquals("cardio_unsupported", code(() -> watch.startStopwatch(id, "run")));
        // Telefón: vymyslený samostatný kardio štart bez zachovaného kardio balíka sa neprijme.
        JSONObject forged = new JSONObject().put("v", 1).put("epoch", EPOCH).put("workspace", WS).put("sessionId", new UUID(5, 5).toString())
            .put("planId", "cardio").put("planRev", CARDIO_REV).put("packRev", "pack-1").put("baselineRevision", JSONObject.NULL)
            .put("startedAt", env.now).put("fromSeq", 1).put("ops", new JSONArray().put(plainOp(1, "start")));
        assertEquals("unknown_plan", inbox.accept(config, NODE, forged).ack.getString("error"));
        // Cardio operácia v relácii bez dôkazu sa odmietne a nič nezostane uložené.
        JSONObject start = watch.pendingBatches(null).get(0);
        assertEquals("staged", inbox.accept(config, NODE, start).ack.getString("status"));
        JSONObject batch = new JSONObject(start.toString()).put("fromSeq", 2).put("ops", new JSONArray().put(cardioOp(2, "run", 60)));
        JSONObject ack = inbox.accept(config, NODE, batch).ack;
        assertEquals("rejected", ack.getString("status")); assertEquals("cardio_unsupported", ack.getString("error"));
        assertEquals(1, inbox.drain(config).getJSONObject(0).getJSONArray("ops").length());
    }

    @Test public void capabilityComesFromOriginatingPackNotTheCurrentOne() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startPlan("plan-1");
        assertEquals(1, sync());
        // Novší balík už kardio nenesie: relácia z pôvodného balíka ho ďalej smie posielať.
        inbox.publishPack(config, pack("pack-2", null, false), templates(false, false));
        cardio(id, "walk", 90_000);
        assertEquals(1, sync());
        assertEquals("cardio", inbox.drain(config).getJSONObject(0).getJSONArray("ops").getJSONObject(1).getString("type"));
    }

    @Test public void sessionFromPackWithoutCardioDoesNotGainItWhenCurrentPackHasIt() throws Exception {
        publish("pack-1", null, false);
        watch.startPlan("plan-1");
        JSONObject start = watch.pendingBatches(null).get(0);
        assertEquals("staged", inbox.accept(config, NODE, start).ack.getString("status"));
        inbox.publishPack(config, pack("pack-2", null, true), templates(false, true));
        JSONObject batch = new JSONObject(start.toString()).put("fromSeq", 2).put("ops", new JSONArray().put(cardioOp(2, "run", 60)));
        assertEquals("cardio_unsupported", inbox.accept(config, NODE, batch).ack.getString("error"));
    }

    @Test public void cardioTemplateMustBeTrustedEmptyCardioShapeAndSamePackRevCannotChangeEvidence() throws Exception {
        JSONObject p = pack("pack-1", null, true), noTemplate = templates(false, false);
        assertEquals("template_missing", code(() -> inbox.publishPack(config, p, noTemplate)));
        JSONObject rows = templates(false, true); rows.getJSONObject(CARDIO_REV).put("rows", new JSONArray().put(new JSONObject()));
        assertEquals("template_invalid", code(() -> inbox.publishPack(config, p, rows)));
        JSONObject wrongId = templates(false, true); wrongId.getJSONObject(CARDIO_REV).put("plan", new JSONObject().put("id", "plan-1"));
        assertEquals("template_invalid", code(() -> inbox.publishPack(config, p, wrongId)));
        assertEquals(0, phoneStore.writes);                         // nič sa nezapísalo
        inbox.publishPack(config, p, templates(false, true));
        JSONObject stripped = pack("pack-1", null, false);
        assertEquals("pack_rev_conflict", code(() -> inbox.publishPack(config, stripped, noTemplate)));
    }

    @Test public void revokedScopeDropsCardioEvidenceAndLateStandaloneWorkIsRejected() throws Exception {
        publish("pack-1", null, true);
        watch.startCardio();
        JSONObject start = watch.pendingBatches(null).get(0);
        assertEquals("staged", inbox.accept(config, NODE, start).ack.getString("status"));
        inbox.ensureScope(new JSONObject().put("enabled", true).put("epoch", "epoch-2").put("workspace", WS).put("peer", NODE).put("label", "Phone"));
        assertEquals(0, inbox.drain(config).length());
        inbox.publishPack(config, pack("pack-9", null, false), templates(false, false));
        assertEquals("unknown_plan", inbox.accept(config, NODE, start).ack.getString("error"));
    }

    @Test public void seedBaselineCardioCountCountsTowardCapAndCanFinishAlone() throws Exception {
        String legacy = "mk3j9x0a7b2";
        JSONObject seed = new JSONObject().put("sessionId", legacy).put("planId", "plan-1").put("planRev", "rev-1")
            .put("baselineRevision", "base-9").put("startedAt", env.now - 600000).put("plan", OfflineJournalTest.plan("plan-1", "rev-1"))
            .put("completedSets", new JSONObject()).put("cardioCount", 39);
        publish("pack-1", seed, true);
        String id = watch.continueActive();
        assertEquals(39, WatchJournal.cardioCount(watch.session(id)));
        cardio(id, "run", 60_000);
        assertEquals(40, WatchJournal.cardioCount(watch.session(id)));
        assertEquals("cardio_full", code(() -> watch.startStopwatch(id, "row")));
        watch.finish(id);                                            // len kardio (základ + operácia) stačí na dokončenie
        assertEquals(1, sync());
        JSONObject record = inbox.drain(config).getJSONObject(0);
        assertEquals("finished", record.getString("status"));
        assertEquals("active-template", record.getJSONObject("template").getString("canonical"));
    }

    @Test public void continuationCardioRequiresThePackThatContainedItsSeed() throws Exception {
        JSONObject seed = new JSONObject().put("sessionId", "phone-session").put("planId", "plan-1").put("planRev", "rev-1")
            .put("baselineRevision", "base-1").put("startedAt", env.now - 600000).put("plan", OfflineJournalTest.plan("plan-1", "rev-1"))
            .put("completedSets", new JSONObject()).put("cardioCount", 0);
        publish("pack-1", seed, true);
        String id = watch.continueActive();
        cardio(id, "run", 2000);
        inbox.publishPack(config, pack("other-cardio-pack", null, true), templates(false, true));

        JSONObject batch = watch.pendingBatches(null).get(0);
        JSONObject wrongPack = new JSONObject(batch.toString()).put("packRev", "other-cardio-pack");
        assertEquals("unknown_plan", inbox.accept(config, NODE, wrongPack).ack.getString("error"));
        assertEquals(0, inbox.drain(config).length());
        assertEquals(2, inbox.accept(config, NODE, batch).ack.getLong("ackSeq"));
        assertEquals(2, inbox.drain(config).getJSONObject(0).getJSONArray("ops").length());
    }

    @Test public void repeatingACardioIdAtANewSequenceDoesNotAdvanceTheDurableAck() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        cardio(id, "cycle", 2000);
        JSONObject prefix = watch.pendingBatches(null).get(0);
        assertEquals(2, inbox.accept(config, NODE, prefix).ack.getLong("ackSeq"));
        assertEquals(2, inbox.accept(config, NODE, prefix).ack.getLong("ackSeq"));

        JSONObject repeated = new JSONObject(prefix.getJSONArray("ops").getJSONObject(1).toString()).put("seq", 3);
        JSONObject replay = header(watch.session(id), 3).put("ops", new JSONArray().put(repeated));
        JSONObject rejected = inbox.accept(config, NODE, replay).ack;
        assertEquals("op_id_reused", rejected.getString("error"));
        assertEquals(2, rejected.getLong("ackSeq"));
        inbox = new PhoneInbox(phoneStore, env);
        assertEquals(2, inbox.drain(config).getJSONObject(0).getJSONArray("ops").length());
    }

    @Test public void phoneAcceptsExactlyFortyCardioRejectsMismatchedReplayAndMarksInStandalone() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        for (int i = 0; i < JournalRules.MAX_CARDIO; i++) cardio(id, "stairs", 5_000);
        assertEquals("cardio_full", code(() -> watch.startStopwatch(id, "stairs")));
        assertEquals(1, sync());
        assertTrue(watch.pendingBatches(null).isEmpty());
        JSONArray stored = inbox.drain(config).getJSONObject(0).getJSONArray("ops");
        assertEquals(41, stored.length());
        JSONObject header = header(watch.session(id), 2);
        // Rovnaká poradová operácia s inou dobou nie je opakovanie, ale konflikt; verná kópia je len opakovanie.
        JSONObject changed = new JSONObject(stored.getJSONObject(1).toString()); changed.getJSONObject("cardio").put("seconds", 99);
        assertEquals("op_mismatch", inbox.accept(config, NODE, new JSONObject(header.toString()).put("ops", new JSONArray().put(changed))).ack.getString("error"));
        JSONObject same = new JSONObject(stored.getJSONObject(1).toString());
        assertEquals("staged", inbox.accept(config, NODE, new JSONObject(header.toString()).put("ops", new JSONArray().put(same))).ack.getString("status"));
        // Samostatné kardio nemá žiadny set, takže značka sa odmietne.
        JSONObject mark = plainOp(42, "mark").put("setKey", "k-b0");
        JSONObject refused = inbox.accept(config, NODE, new JSONObject(header.toString()).put("fromSeq", 42).put("ops", new JSONArray().put(mark))).ack;
        assertEquals("rejected", refused.getString("status"));
        // Štyridsiate prvé kardio by presiahlo strop aj pri priamom doručení.
        JSONObject extra = cardioOp(42, "run", 60);
        assertEquals("cardio_full", inbox.accept(config, NODE, new JSONObject(header.toString()).put("fromSeq", 42).put("ops", new JSONArray().put(extra))).ack.getString("error"));
    }

    /* ---------- hodinky: stav stopiek ---------- */
    @Test public void stopwatchFollowsMonotonicClockPausesAndSavesFlooredSeconds() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        String sw = watch.startStopwatch(id, "cycle");
        env.mono += 61_500; env.now -= 3_600_000;                     // zmena nástenných hodín nič nemení
        assertEquals(61_500, watch.stopwatchMs(watch.session(id)));
        watch.pauseStopwatch(id, sw);
        env.mono += 99_999; env.now += 99_999;
        assertEquals(61_500, watch.stopwatchMs(watch.session(id)));
        int writes = watchStore.writes;
        watch.pauseStopwatch(id, sw);                                  // opakovaná pauza je bez zmeny
        assertEquals(writes, watchStore.writes);
        watch.resumeStopwatch(id, sw);
        env.mono += 1_000;
        assertEquals(62_500, watch.stopwatchMs(watch.session(id)));
        assertEquals(62, watch.saveStopwatch(id, sw));
        assertNull(WatchJournal.stopwatchOf(watch.session(id)));
        assertEquals(1, WatchJournal.cardioEntries(watch.session(id)).size());
    }

    @Test public void stopwatchSurvivesRebootUsingWallClockOnceThenMonotonic() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        String sw = watch.startStopwatch(id, "run");
        env.mono += 10_000; env.now += 10_000;
        env.boot = 8; env.mono = 500; env.now += 30_000;              // reštart: monotónne hodiny začali odznova
        WatchJournal rebooted = new WatchJournal(watchStore, env);    // nový proces nad rovnakým súborom
        assertEquals(40_000, rebooted.stopwatchMs(rebooted.session(id)));
        assertTrue(rebooted.reconcileStopwatch());
        assertFalse(rebooted.reconcileStopwatch());
        assertTrue(WatchJournal.stopwatchOf(rebooted.session(id)).getBoolean("restored"));
        env.now -= 7_200_000; env.mono += 2_000;                       // ďalej už len monotónne
        assertEquals(42_000, rebooted.stopwatchMs(rebooted.session(id)));
        assertEquals(42, rebooted.saveStopwatch(id, sw));
        // Posun nástenných hodín dozadu po ďalšom reštarte nikdy nedá zápornú dobu.
        rebooted.startStopwatch(id, "walk");
        env.now -= 999_999_999L; env.boot = 9;
        assertEquals(0, rebooted.stopwatchMs(rebooted.session(id)));
    }

    @Test public void saveIsExactlyOnceAtomicAndTooShortKeepsTimer() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        String sw = watch.startStopwatch(id, "row");
        env.mono += 900;
        assertEquals("cardio_too_short", code(() -> watch.saveStopwatch(id, sw)));
        assertNotNull(WatchJournal.stopwatchOf(watch.session(id)));
        env.mono += 60_000;
        watchStore.failWrites = true;
        assertEquals("storage", code(() -> watch.saveStopwatch(id, sw)));
        assertNotNull(WatchJournal.stopwatchOf(watch.session(id)));   // stopky ani operácia sa nezmenili
        assertEquals(0, WatchJournal.cardioCount(watch.session(id)));
        watchStore.failWrites = false;
        assertEquals(60, watch.saveStopwatch(id, sw));
        assertEquals("stopwatch_stale", code(() -> watch.saveStopwatch(id, sw)));       // dvojité ťuknutie
        assertEquals("stopwatch_stale", code(() -> watch.discardStopwatch(id, sw)));
        assertEquals(1, WatchJournal.cardioCount(watch.session(id)));
        // Oneskorené ťuknutie so starým ID nezasiahne nové stopky.
        watch.startStopwatch(id, "row");
        assertEquals("stopwatch_stale", code(() -> watch.pauseStopwatch(id, sw)));
        assertEquals("stopwatch_exists", code(() -> watch.startStopwatch(id, "run")));
    }

    @Test public void finishNeedsExplicitSaveOrDiscardAndDiscardNeverAddsAnOperation() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        cardio(id, "run", 30_000);
        String sw = watch.startStopwatch(id, "walk");
        assertEquals("stopwatch_active", code(() -> watch.finish(id)));
        int ops = watch.session(id).getJSONArray("ops").length();
        watch.discardStopwatch(id, sw);
        assertEquals(ops, watch.session(id).getJSONArray("ops").length());
        watch.finish(id);
        assertEquals("finished", watch.session(id).getString("state"));
        // Samostatný tréning bez uloženého kardia sa dokončiť nedá (len zahodiť).
        WatchJournal fresh = new WatchJournal(new OfflineJournalTest.MemoryStore(), env); fresh.bind(EPOCH, WS);
        assertTrue(fresh.acceptPack(pack("pack-1", null, true)));
        String empty = fresh.startCardio();
        assertEquals("nothing_done", code(() -> fresh.finish(empty)));
        fresh.discard(empty);
        assertNull(fresh.session(empty));
    }

    @Test public void runningTimerReservesRoomSoItCanAlwaysBeSavedAndFinishStillFits() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startPlan("plan-1");
        String sw = watch.startStopwatch(id, "run");
        boolean full = false;
        for (int i = 0; i < 1000 && !full; i++) {
            try { watch.toggle(id, "k-b0"); } catch (JournalError e) { assertEquals("journal_full", e.code); full = true; }
        }
        assertTrue(full);
        env.mono += 5_000;
        assertEquals(5, watch.saveStopwatch(id, sw));
        watch.finish(id);                                              // vyhradená rezerva pre záverečnú operáciu ostala
        assertEquals("finished", watch.session(id).getString("state"));
    }

    @Test public void timerStateSurvivesRestartAndNeverLeavesWatchBeforeSaveAndDiscardClearsIt() throws Exception {
        publish("pack-1", null, true);
        String id = watch.startCardio();
        watch.startStopwatch(id, "elliptical");
        assertEquals(1, sync());                                       // na telefón ide len `start`, nie stav stopiek
        JSONObject record = inbox.drain(config).getJSONObject(0);
        assertEquals(1, record.getJSONArray("ops").length());
        assertFalse(record.toString().contains("stopwatch") || record.toString().contains("elliptical"));
        WatchJournal again = new WatchJournal(watchStore, env);
        assertEquals("elliptical", WatchJournal.stopwatchOf(again.session(id)).getString("kind"));
        assertTrue(WatchJournal.stopwatchRunning(again.session(id)));
        // Zahodenie tréningu zahodí aj bežiace stopky; telefón dostane terminálnu operáciu.
        again.discard(id);
        assertNull(WatchJournal.stopwatchOf(again.session(id)));
        assertEquals("discarded", again.session(id).getString("state"));
    }

    /* ---------- pomenované vlastné kardio ---------- */
    void publishNamed(String rev, JSONArray names) throws Exception {
        JSONObject p = pack(rev, null, true);
        if (names != null) p.put("cardioNames", names);
        assertTrue(watch.acceptPack(inbox.publishPack(config, p, templates(false, true))));
    }
    static JSONObject labelOp(Object kind, Object label) throws Exception {
        JSONObject op = cardioOp(2, "custom", 60);
        op.getJSONObject("cardio").put("kind", kind).put("label", label);
        return op;
    }

    @Test public void cardioLabelIsOptionalCustomOnlyAndBounded() throws Exception {
        assertNull(reason(cardioOp(2, "custom", 60)));                                       // starý tvar bez názvu
        assertNull(reason(labelOp("custom", "Yoga")));
        assertNull(reason(labelOp("custom", "x".repeat(40))));
        assertEquals("cardio_label", reason(labelOp("custom", "x".repeat(41))));
        assertEquals("cardio_label", reason(labelOp("custom", "")));
        assertEquals("cardio_label", reason(labelOp("custom", " Yoga")));
        assertEquals("cardio_label", reason(labelOp("custom", "Yo\nga")));
        assertEquals("cardio_label", reason(labelOp("custom", 5)));
        assertEquals("cardio_label", reason(labelOp("run", "Yoga")));
        assertEquals("op_cardio", reason(cardioOp(2, "custom", 60).put("cardio",
            new JSONObject().put("kind", "custom").put("seconds", 60).put("label", "Yoga").put("name", "x"))));
    }

    @Test public void cardioNamesPackFieldIsValidatedAndOptional() throws Exception {
        JournalRules.pack(pack("p", null, true), env.now, 60000);                              // chýba = starý telefón
        JournalRules.pack(pack("p", null, true).put("cardioNames", new JSONArray()), env.now, 60000);
        JSONArray eight = new JSONArray(); for (int i = 0; i < 8; i++) eight.put("n" + i);
        JournalRules.pack(pack("p", null, true).put("cardioNames", eight), env.now, 60000);
        Object[] bad = {eight.put("n8"), new JSONArray().put("Yoga").put("yoga"), new JSONArray().put(" Yoga"), new JSONArray().put(""),
            new JSONArray().put("x".repeat(41)), new JSONArray().put("a\tb"), new JSONArray().put(1), "Yoga", JSONObject.NULL};
        for (Object value : bad)
            assertThrows(String.valueOf(value), JSONException.class, () -> JournalRules.pack(pack("p", null, true).put("cardioNames", value), env.now, 60000));
    }

    @Test public void labelRoundTripsThroughWatchJournalAndPhoneReplay() throws Exception {
        publishNamed("pack-1", new JSONArray().put("Yoga"));
        String id = watch.startCardio();
        env.mono += 0; String sw = watch.startStopwatch(id, "custom", "Yoga");
        assertEquals("Yoga", WatchJournal.stopwatchOf(watch.session(id)).getString("label"));
        env.mono += 90_000; env.now += 90_000;
        assertEquals(90, watch.saveStopwatch(id, sw));
        assertEquals("Yoga", WatchJournal.cardioEntries(watch.session(id)).get(0).getString("label"));
        String plain = watch.startStopwatch(id, "custom");
        env.mono += 5_000; env.now += 5_000; watch.saveStopwatch(id, plain);
        assertFalse(WatchJournal.cardioEntries(watch.session(id)).get(1).has("label"));
        watch.finish(id);
        assertEquals(1, sync());
        JSONArray ops = inbox.drain(config).getJSONObject(0).getJSONArray("ops");
        assertEquals("Yoga", ops.getJSONObject(1).getJSONObject("cardio").getString("label"));
        assertFalse(ops.getJSONObject(2).getJSONObject("cardio").has("label"));
    }

    @Test public void oldPhonePackWithoutCardioNamesNeverReceivesLabel() throws Exception {
        publishNamed("pack-1", null);
        String id = watch.startCardio();
        String sw = watch.startStopwatch(id, "custom", "Yoga");
        assertFalse(WatchJournal.stopwatchOf(watch.session(id)).has("label"));
        env.mono += 10_000; env.now += 10_000; watch.saveStopwatch(id, sw);
        assertFalse(WatchJournal.cardioEntries(watch.session(id)).get(0).has("label"));
        assertEquals("cardio_label", code(() -> watch.startStopwatch(id, "run", "Yoga")));
    }
}
