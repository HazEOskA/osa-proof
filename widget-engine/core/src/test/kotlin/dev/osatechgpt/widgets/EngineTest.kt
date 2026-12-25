package dev.osatechgpt.widgets

import org.junit.Assert.*
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class EngineTest {
    private var now = Instant.parse("2026-12-25T14:00:00Z").toEpochMilli()
    private val net = FakeRuntimes(); private val thumb = Thumb(); private val db = JdbcDb()
    private val engine = open(db)
    private fun open(db: SqlDb) = Engine(db, net, { if (it == "osa") "good" else null }, thumb.key, { now }, ZoneId.of("Europe/Amsterdam"))
    private fun wire(p: String = "osa", secret: String? = "osa") {
        engine.connect(p, RuntimeConfig(Runtime.OSA_PROOF, "http://127.0.0.1:3100", secret, "osa"))
        engine.connect(p, RuntimeConfig(Runtime.NEUROSA, "http://127.0.0.1:3300", secret, "osa"))
    }
    private fun ask(w: String, action: String, vararg args: Pair<String, String>) = (engine.dispatch(w, action, args.toMap()) as Outcome.NeedsHuman).approval
    private fun sign(a: Approval, by: Thumb = thumb) = engine.approve(a.project, a.id, by.sign(a))
    private fun all() { engine.place("y", "osa", "yard", Theme.GRAFFITI); engine.place("z", "osa", "zero", Theme.INDUSTRIAL); engine.place("c", "osa", "cash_guard", Theme.TOKYO) }
    private fun code(block: () -> Unit) = try { block(); null } catch (e: EngineError) { e.code }
    private fun link(k: Runtime = Runtime.OSA_PROOF) = Freshness.link(engine.health("osa", k), now)

    // ---- registry
    @Test fun `ten widgets, three built, the rest cannot be placed`() {
        assertEquals(10, WidgetRegistry.manifests.map { it.id }.toSet().size)
        assertEquals(setOf("yard", "zero", "cash_guard"), WidgetRegistry.manifests.filter { it.implemented }.map { it.id }.toSet())
        assertEquals(WidgetRegistry.manifests.filter { it.phase == Phase.P0 }, WidgetRegistry.manifests.filter { it.implemented })
        WidgetRegistry.manifests.filter { !it.implemented }.forEach { assertEquals("WIDGET_NOT_IMPLEMENTED", code { engine.place("x", "osa", it.id, Theme.TOKYO) }) }
    }
    @Test fun `each theme can be read`() {
        fun lum(c: Int) = listOf(16 to .2126, 8 to .7152, 0 to .0722).sumOf { (s, w) -> val v = (c shr s and 255) / 255.0; w * if (v <= .03928) v / 12.92 else Math.pow((v + .055) / 1.055, 2.4) }
        fun ratio(a: Int, b: Int) = listOf(lum(a), lum(b)).sorted().let { (it[1] + .05) / (it[0] + .05) }
        for (t in Theme.entries) Themes.palette(t).run { for (g in listOf(ground, card)) for (i in listOf(ink, soft, accent, alarm)) assertTrue("$t ${ratio(i, g)}", ratio(i, g) >= 4.5) }
    }

    // ---- status: never a made-up ONLINE
    @Test fun `no contact is UNKNOWN, then ONLINE, STALE, OFFLINE`() {
        wire(); assertEquals(Link.UNKNOWN, link())
        engine.refresh("osa"); assertEquals(Link.ONLINE, link())
        now += Freshness.STALE_AFTER + 1; assertEquals(Link.STALE, link())
        net.offline = true; engine.refresh("osa"); assertEquals(Link.OFFLINE, link())
        assertEquals("what was seen stays, with its old time", 2, engine.missions("osa").size)
        assertTrue(engine.missions("osa").all { it.observedAt!! < now })
        now -= 10 * Freshness.STALE_AFTER; assertEquals("a clock set back", Link.UNKNOWN, link())
    }
    @Test fun `a wrong or missing token is UNKNOWN, not ONLINE`() {
        val bad = Engine(JdbcDb(), net, { "bad" }, thumb.key, { now }); bad.connect("osa", RuntimeConfig(Runtime.OSA_PROOF, "http://127.0.0.1:3100", "x", null)); bad.refresh("osa")
        assertEquals(Link.UNKNOWN, Freshness.link(bad.health("osa", Runtime.OSA_PROOF), now)); assertEquals(Failure.REJECTED, bad.health("osa", Runtime.OSA_PROOF)!!.failure)
        wire(secret = "gone"); engine.refresh("osa"); assertEquals(Failure.NOT_CONFIGURED, engine.health("osa", Runtime.OSA_PROOF)!!.failure)
    }
    @Test fun `MCP Gate is never ONLINE and never called`() {
        engine.connect("osa", RuntimeConfig(Runtime.MCP_GATE, "https://gate.example", null, null)); engine.refresh("osa")
        assertEquals(Link.UNKNOWN, link(Runtime.MCP_GATE)); assertTrue(net.calls.isEmpty())
    }
    @Test fun `each line of each widget has a source, and a time wherever something was seen`() {
        wire(); all(); engine.refresh("osa"); engine.stopAll("z"); ask("z", "resume")
        for (w in listOf("y", "z", "c")) Views(engine) { now }.of(w).lines.also { assertTrue(it.isNotEmpty()) }.forEach { l ->
            assertTrue(l.source.isNotBlank()); if (l.at == null) assertTrue(l.toString(), "UNKNOWN" in l.text) }
    }
    @Test fun `a token goes only over https or loopback`() {
        for (u in listOf("http://10.0.0.2:3100", "http://example.com", "ftp://127.0.0.1", "https://u:p@example.com", "https://example.com?x=1", "nonsense")) assertNotNull(u, code { RuntimeConfig(Runtime.OSA_PROOF, u, null, null) })
        RuntimeConfig(Runtime.OSA_PROOF, "https://proof.example", null, null)
    }

    // ---- Gate 0
    @Test fun `a gated action does nothing until it is signed, and then once`() {
        wire(); all(); val a = ask("y", "cancel_mission", "mission_id" to "m-a")
        assertEquals("CREATED", net.states["m-a"]); assertEquals(1, engine.pending("osa").size)
        assertEquals(Outcome.Done("CANCELLED"), sign(a)); assertEquals("CANCELLED", net.states["m-a"])
        assertEquals("APPROVAL_NOT_PENDING", (sign(a) as Outcome.Rejected).code)
    }
    @Test fun `no other key, no other approval's signature, no changed row, no late signature`() {
        wire(); all(); val a = ask("y", "cancel_mission", "mission_id" to "m-a"); val b = ask("c", "set_limit", "currency" to "EUR", "micros" to "5")
        assertEquals("SIGNATURE_INVALID", (sign(a, Thumb()) as Outcome.Rejected).code)
        assertEquals("SIGNATURE_INVALID", (engine.approve("osa", a.id, thumb.sign(b)) as Outcome.Rejected).code)
        assertEquals("SIGNATURE_INVALID", (engine.approve("osa", a.id, ByteArray(0)) as Outcome.Rejected).code)
        db.exec("UPDATE approvals SET args=? WHERE id=?", """{"mission_id":"m-b"}""", a.id); assertEquals("SIGNATURE_INVALID", (sign(a) as Outcome.Rejected).code)
        now += Engine.APPROVAL_TTL; assertEquals("APPROVAL_NOT_PENDING", (sign(b) as Outcome.Rejected).code)
        assertEquals("CREATED", net.states["m-a"])
    }
    @Test fun `without an enrolled key nothing passes`() { val e = Engine(JdbcDb(), net, { null }, null, { now }); e.place("c", "osa", "cash_guard", Theme.TOKYO)
        val a = (e.dispatch("c", "set_limit", mapOf("currency" to "EUR", "micros" to "1")) as Outcome.NeedsHuman).approval; assertEquals("GATE0_NOT_ENROLLED", (e.approve("osa", a.id, thumb.sign(a)) as Outcome.Rejected).code) }
    @Test fun `a refused approval cannot be signed later`() { all(); val a = ask("c", "set_limit", "currency" to "EUR", "micros" to "1"); assertTrue(engine.reject("osa", a.id)); assertEquals("APPROVAL_NOT_PENDING", (sign(a) as Outcome.Rejected).code) }
    @Test fun `a widget has only its own actions and exact arguments`() {
        all(); assertEquals("ACTION_NOT_DECLARED", (engine.dispatch("c", "stop") as Outcome.Rejected).code); assertEquals("ACTION_NOT_DECLARED", (engine.dispatch("y", "resume") as Outcome.Rejected).code)
        assertEquals("ARGS_INVALID", (engine.dispatch("y", "cancel_mission") as Outcome.Rejected).code); assertEquals("ARGS_INVALID", (engine.dispatch("y", "cancel_mission", mapOf("mission_id" to "a", "x" to "y")) as Outcome.Rejected).code)
    }

    // ---- projects apart
    @Test fun `projects do not see or approve each other`() {
        wire(); all(); engine.place("y2", "other", "yard", Theme.TOKYO); engine.refresh("osa"); engine.recordCost("osa", "1", 5, "EUR", "test")
        assertTrue(engine.missions("other").isEmpty()); assertTrue(engine.agents("other").isEmpty()); assertTrue(engine.costs("other").isEmpty()); assertTrue(engine.bus.log("other").isEmpty())
        val a = ask("y", "cancel_mission", "mission_id" to "m-a"); assertTrue(engine.pending("other").isEmpty())
        assertEquals("APPROVAL_NOT_PENDING", (engine.approve("other", a.id, thumb.sign(a)) as Outcome.Rejected).code); assertFalse(engine.reject("other", a.id))
        assertFalse("other" in Views(engine) { now }.of("y").lines.joinToString()); val heard = mutableListOf<Event>(); engine.bus.subscribe("other") { heard += it }; engine.refresh("osa"); engine.stopAll("z"); assertTrue(heard.all { it.project == "other" })
    }
    @Test fun `a mission of another remote project is not shown and not touched`() {
        net.projects["m-a"] = "foreign"; wire(); all(); engine.refresh("osa"); assertEquals(listOf("m-b"), engine.missions("osa").map { it.value.id })
        assertEquals("MISSION_NOT_FOUND", (sign(ask("y", "cancel_mission", "mission_id" to "m-a")) as Outcome.Rejected).code); engine.stopAll("z"); assertEquals("CREATED", net.states["m-a"])
    }
    @Test fun `an id cannot leave its path`() { wire(); all(); assertEquals("ID_INVALID", (sign(ask("y", "cancel_mission", "mission_id" to "../queue")) as Outcome.Rejected).code) }
    @Test fun `two copies of a widget keep their own theme and approvals`() {
        all(); engine.place("y3", "osa", "yard", Theme.CYBERPUNK); engine.restyle("y3", Theme.TOKYO); assertEquals(Theme.GRAFFITI, engine.instance("y").theme); assertEquals(Theme.TOKYO, engine.instance("y3").theme)
        ask("y3", "cancel_mission", "mission_id" to "m-a"); val keep = ask("y", "cancel_mission", "mission_id" to "m-a"); engine.remove("y3"); assertEquals(listOf(keep.id), engine.pending("osa").map { it.id })
    }

    // ---- command 0
    @Test fun `STOP is confirmed only by the runtime's own state`() {
        wire(); all(); engine.dispatch("z", "stop"); assertTrue(engine.fullyStopped("osa")); assertEquals("CANCELLED", net.states["m-a"]); assertTrue(net.halted)
        val i = net.calls.indexOf("POST /missions/m-a/cancel"); assertTrue("read again after the cancel", net.calls.drop(i + 1).contains("GET /missions"))
    }
    @Test fun `a mission that runs is a refusal, not a stop`() {
        net.states["m-a"] = "EXECUTING"; wire(); all(); engine.dispatch("z", "stop"); assertFalse(engine.fullyStopped("osa"))
        val s = engine.stops("osa").associateBy { it.kind }; assertEquals(StopStatus.REFUSED, s[Runtime.OSA_PROOF]!!.status); assertTrue("EXECUTING" in s[Runtime.OSA_PROOF]!!.detail); assertEquals(StopStatus.CONFIRMED, s[Runtime.NEUROSA]!!.status)
        assertTrue(Views(engine) { now }.of("z").lines.first().text.contains("1 z 2")); net.states["m-a"] = "COMPLETED"; engine.sync(); assertTrue(engine.fullyStopped("osa"))
    }
    @Test fun `APR has no STOP, so the whole is never called stopped`() { wire(); all(); engine.connect("osa", RuntimeConfig(Runtime.APR, "http://127.0.0.1:3200", null, null)); engine.dispatch("z", "stop"); assertFalse(engine.fullyStopped("osa")); assertEquals(StopStatus.UNSUPPORTED, engine.stops("osa").find { it.kind == Runtime.APR }!!.status) }
    @Test fun `STOP with no runtime confirms nothing`() { all(); engine.dispatch("z", "stop"); assertNotNull(engine.latched("osa")); assertFalse(engine.fullyStopped("osa")) }
    @Test fun `STOP offline blocks at once and is sent when the network is back`() {
        wire(); all(); val a = ask("y", "cancel_mission", "mission_id" to "m-a"); net.offline = true; engine.dispatch("z", "stop")
        assertTrue(engine.stops("osa").all { it.status == StopStatus.REQUESTED && it.answered == null }); assertFalse(engine.fullyStopped("osa"))
        assertEquals("STOPPED", (engine.dispatch("y", "cancel_mission", mapOf("mission_id" to "m-a")) as Outcome.Rejected).code); assertEquals("a yes from before the STOP", "STOPPED", (sign(a) as Outcome.Rejected).code)
        net.offline = false; engine.sync(); assertTrue(engine.fullyStopped("osa"))
    }
    @Test fun `a tap on a widget sets the latch without a call, and the worker tells the runtimes`() { wire(); all(); engine.dispatch("z", "stop", send = false); assertTrue(net.calls.isEmpty()); assertNotNull(engine.latched("osa")); assertFalse(engine.fullyStopped("osa")); engine.sync(); assertTrue(engine.fullyStopped("osa")) }
    @Test fun `a lost answer to STOP is asked for again`() { wire(); all(); net.loseReplies = true; engine.dispatch("z", "stop"); assertFalse(engine.fullyStopped("osa")); net.loseReplies = false; engine.sync(); assertTrue(engine.fullyStopped("osa")) }
    @Test fun `STOP survives the death of the app`() {
        val f = java.io.File.createTempFile("osa", ".db"); val d1 = JdbcDb(f.path); val e1 = open(d1); e1.connect("osa", RuntimeConfig(Runtime.NEUROSA, "http://127.0.0.1:3300", "osa", "osa")); net.offline = true; e1.stopAll(null); d1.close()
        net.offline = false; val e2 = open(JdbcDb(f.path)); assertNotNull(e2.latched("osa")); e2.sync(); assertTrue(e2.fullyStopped("osa")); f.delete()
    }
    @Test fun `a runtime woken elsewhere is stopped again while command 0 holds`() { wire(); all(); engine.dispatch("z", "stop"); net.halted = false; net.states["m-new"] = "CREATED"; engine.sync(); assertTrue(net.halted); assertEquals("CANCELLED", net.states["m-new"]) }
    @Test fun `one tap stops the runtimes of all projects`() { wire(); all(); wire("second"); engine.dispatch("z", "stop"); assertTrue(engine.fullyStopped("osa")); assertTrue(engine.fullyStopped("second")) }
    @Test fun `going on needs a signature, and a failure keeps the STOP`() {
        wire(); all(); assertEquals("NOT_STOPPED", (engine.dispatch("z", "resume") as Outcome.Rejected).code); engine.dispatch("z", "stop"); val a = ask("z", "resume"); assertTrue(net.halted)
        net.offline = true; assertEquals("RESUME_FAILED", (sign(a) as Outcome.Rejected).code); assertNotNull(engine.latched("osa")); net.offline = false
        assertTrue(sign(ask("z", "resume")) is Outcome.Done); assertNull(engine.latched("osa")); assertFalse(net.halted); assertEquals("cancelled work does not come back", "CANCELLED", net.states["m-a"])
    }

    // ---- offline and sync
    @Test fun `a signed cancel waits for the network and is delivered once`() {
        wire(); all(); val a = ask("y", "cancel_mission", "mission_id" to "m-a"); net.offline = true; assertEquals(Outcome.Queued(a.id), sign(a)); engine.sync(); assertEquals(listOf("cancel_mission" to "QUEUED"), engine.outbox("osa"))
        net.offline = false; engine.sync(); engine.sync(); assertEquals(listOf("cancel_mission" to "DONE"), engine.outbox("osa")); assertEquals(1, net.calls.count { it.endsWith("/cancel") }); assertEquals(Link.ONLINE, link())
    }
    @Test fun `an old yes is not delivered, and STOP clears what waits`() {
        wire(); all(); net.offline = true; sign(ask("y", "cancel_mission", "mission_id" to "m-a")); now += Engine.OUTBOX_TTL + 1; net.offline = false; engine.sync(); assertEquals("EXPIRED", engine.outbox("osa")[0].second); assertEquals("CREATED", net.states["m-a"])
        net.offline = true; sign(ask("y", "cancel_mission", "mission_id" to "m-a")); engine.dispatch("z", "stop"); engine.sync(); assertEquals("DROPPED", engine.outbox("osa")[1].second)
    }
    @Test fun `a run whose answer was lost is unknown and not sent twice`() {
        wire(); all(); sign(ask("c", "set_limit", "currency" to "EUR", "micros" to "5000000")); net.loseReplies = true; assertTrue(sign(ask("y", "run_mission", "mission_id" to "m-a")) is Outcome.Unknown)
        net.loseReplies = false; engine.sync(); assertEquals(1, net.calls.count { it.endsWith("/run") }); assertTrue(engine.outbox("osa").isEmpty()); assertEquals("CANNOT claim a price", CostVerdict.UNKNOWN, engine.costs("osa")[0].verdict)
    }

    // ---- CASH GUARD
    @Test fun `no data is UNKNOWN, never zero`() { all(); assertTrue("UNKNOWN" in Views(engine) { now }.of("c").lines[0].text); sign(ask("c", "set_limit", "currency" to "EUR", "micros" to "10000000")); assertEquals(CostVerdict.UNKNOWN, engine.costs("osa")[0].verdict); assertFalse("0.00 /" in Views(engine) { now }.of("c").lines[0].text) }
    @Test fun `verdicts, currencies apart, the same bill once, the month starts at local midnight`() {
        all(); sign(ask("c", "set_limit", "currency" to "EUR", "micros" to "10000000")); fun v() = engine.costs("osa").first { it.currency == "EUR" }.verdict
        engine.recordCost("osa", "a", 7_990_000, "EUR", "faktura"); engine.recordCost("osa", "a", 7_990_000, "EUR", "faktura"); engine.recordCost("osa", "u", 99_000_000, "USD", "faktura"); assertEquals(CostVerdict.OK, v())
        engine.recordCost("osa", "b", 10_000, "EUR", "faktura"); assertEquals(CostVerdict.WARN, v()); engine.recordCost("osa", "n", null, "EUR", "OSA Proof"); assertEquals(CostVerdict.UNKNOWN, v()); engine.recordCost("osa", "d", 2_000_000, "EUR", "faktura"); assertEquals(CostVerdict.OVER, v())
        assertEquals(CostVerdict.NO_LIMIT, engine.costs("osa").first { it.currency == "USD" }.verdict); now = Instant.parse("2026-12-31T23:00:00Z").toEpochMilli(); assertEquals(CostVerdict.UNKNOWN, v()); assertEquals(0, engine.costs("osa").first().knownMicros)
    }
    @Test fun `a run needs a limit, and none left means no`() {
        wire(); all(); assertEquals("COST_LIMIT_MISSING", (engine.dispatch("y", "run_mission", mapOf("mission_id" to "m-a")) as Outcome.Rejected).code)
        sign(ask("c", "set_limit", "currency" to "EUR", "micros" to "1000000")); val a = ask("y", "run_mission", "mission_id" to "m-a"); engine.recordCost("osa", "x", 1_000_000, "EUR", "faktura")
        assertEquals("spent between the question and the yes", "COST_LIMIT_REACHED", (sign(a) as Outcome.Rejected).code); assertEquals("CREATED", net.states["m-a"])
    }

    // ---- events and the old widget
    @Test fun `a listener that breaks breaks nothing, and secrets are not in the log`() { val heard = mutableListOf<String>(); engine.bus.subscribe(null) { error("x") }; engine.bus.subscribe("osa") { heard += it.type }; wire(); all(); engine.dispatch("z", "stop"); assertTrue("STOP_CONFIRMED" in heard); assertFalse("good" in engine.bus.log("osa").toString()) }
    @Test fun `Dolina Krzemowa reads the data of the Claude widget`() {
        val text = javaClass.getResource("/dolina-data.json")!!.readText(); val lines = DolinaKrzemowa.lines(text, now); assertEquals(listOf("Karczma", "Karczma", "Szansa"), lines.map { it.label })
        assertEquals("https://github.com/HazEOskA/osa-proof/pulls", lines[0].url); assertNull(lines[1].url); assertTrue(lines.all { it.link == Link.ONLINE && it.at != null })
        assertTrue(DolinaKrzemowa.lines(text, now + DolinaKrzemowa.STALE_AFTER).all { it.link == Link.STALE }); for (bad in listOf(null, "", "{}", "[1]", """{"at":"x"}""")) assertEquals(Link.UNKNOWN, DolinaKrzemowa.lines(bad, now).single().link)
    }
}
