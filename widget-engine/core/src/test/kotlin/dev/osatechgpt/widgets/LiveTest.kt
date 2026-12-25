package dev.osatechgpt.widgets

import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** Against the real OSA Proof API, NeurOSA Brain API and APR Mission Control on loopback. README.md says how to start them. */
class LiveTest {
    private val http = UrlHttp(); private val osa = "http://127.0.0.1:3100"; private val thumb = Thumb()
    private var token = ""
    private fun post(path: String, body: String) = http.send("POST", osa + path, mapOf("content-type" to "application/json", "authorization" to "Bearer $token"), body)
    private fun mission(id: String) = assertEquals(201, post("/missions", """{"organization_id":"org_dev_local","project_id":"osa","team_id":"tl","team_version":"1","entry_agent_id":"planner","input":{},"mission_id":"$id","objective":"Misja $id","requirements":[{"requirement_id":"built","type":"evidence_field_equals","evidence_kind":"artifact","field":"status","expected":"built"}]}""").status)
    @Test fun live() {
        token = Json.parseToJsonElement(post("/auth/dev-login", """{"display_name":"OSA"}""").body).jsonObject["session"]!!.jsonObject.str("token")!!
        post("/teams", """{"organization_id":"org_dev_local","project_id":"osa","team_id":"tl","version":"1","agents":[{"agent_id":"planner","role":"planner","executor_ref":"dev.planner.v1"},{"agent_id":"builder","role":"builder","executor_ref":"dev.builder.v1"}],"edges":[{"edge_id":"h","from_agent_id":"planner","to_agent_id":"builder","kind":"handoff"}]}""")
        val n = System.currentTimeMillis(); val (a, b, c) = listOf("live-a-$n", "live-b-$n", "live-c-$n"); listOf(a, b, c).forEach(::mission)
        val e = Engine(JdbcDb(), http, { if (it == "osa") token else System.getenv("NEUROSA_API_TOKEN") }, thumb.key)
        e.connect("osa", RuntimeConfig(Runtime.OSA_PROOF, osa, "osa", "osa")); e.connect("osa", RuntimeConfig(Runtime.NEUROSA, "http://127.0.0.1:3300", "n", "osa")); e.connect("osa", RuntimeConfig(Runtime.APR, "http://127.0.0.1:3200", null, null))
        e.place("y", "osa", "yard", Theme.GRAFFITI); e.place("z", "osa", "zero", Theme.INDUSTRIAL); e.place("c", "osa", "cash_guard", Theme.TOKYO)
        fun state(id: String) = e.missions("osa").first { it.value.id == id }.value.state
        fun go(w: String, act: String, vararg x: Pair<String, String>) = (e.dispatch(w, act, x.toMap()) as Outcome.NeedsHuman).approval.let { e.approve("osa", it.id, thumb.sign(it)) }
        e.refresh("osa"); Runtime.entries.filter { it != Runtime.MCP_GATE }.forEach { assertEquals(it.name + e.health("osa", it), Link.ONLINE, Freshness.link(e.health("osa", it), System.currentTimeMillis())) }
        assertEquals("CREATED", state(a)); assertEquals(setOf("planner", "builder"), e.agents("osa").map { it.value.id }.toSet())
        assertEquals(Outcome.Done("CANCELLED"), go("y", "cancel_mission", "mission_id" to a))
        assertTrue(go("c", "set_limit", "currency" to "EUR", "micros" to "10000000") is Outcome.Done); assertEquals(Outcome.Done("VERIFIED"), go("y", "run_mission", "mission_id" to b))
        e.dispatch("z", "stop"); val s = e.stops("osa").associate { it.kind to it.status }
        assertEquals(mapOf(Runtime.OSA_PROOF to StopStatus.CONFIRMED, Runtime.NEUROSA to StopStatus.CONFIRMED, Runtime.APR to StopStatus.UNSUPPORTED), s); assertFalse(e.fullyStopped("osa"))
        e.refresh("osa"); assertEquals(listOf("CANCELLED", "COMPLETED", "CANCELLED"), listOf(a, b, c).map(::state)); assertTrue(e.health("osa", Runtime.NEUROSA)!!.detail.startsWith("HALTED"))
        val v = Views(e) { System.currentTimeMillis() }; for (w in listOf("y", "z", "c")) v.of(w).lines.forEach { println("  $w | ${it.label} | ${it.text.replace(n.toString(), "N")} | ${it.source}") }
        assertTrue(go("z", "resume") is Outcome.Done); e.refresh("osa"); assertTrue(e.health("osa", Runtime.NEUROSA)!!.detail.startsWith("RUNNING"))
        System.getenv("DOLINA_DATA")?.let { val l = DolinaKrzemowa.lines(File(it).readText(), System.currentTimeMillis()); println("  dolina | ${l.size} wierszy, ${l.first().link}, ${l.count { x -> x.url != null }} z linkiem"); assertTrue(l.size > 4) }
    }
}
