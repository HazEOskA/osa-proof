package dev.osatechgpt.widgets

import java.io.IOException
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.sql.Connection
import java.sql.DriverManager

/** Real SQLite, not a stand-in for it. */
class JdbcDb(path: String = ":memory:") : SqlDb {
    private val c: Connection = DriverManager.getConnection("jdbc:sqlite:$path")
    @Synchronized override fun exec(sql: String, vararg args: Any?): Int = c.prepareStatement(sql).use { s -> args.forEachIndexed { i, a -> s.setObject(i + 1, a) }; s.executeUpdate() }
    @Synchronized override fun query(sql: String, vararg args: Any?): List<Map<String, Any?>> = c.prepareStatement(sql).use { s ->
        args.forEachIndexed { i, a -> s.setObject(i + 1, a) }
        s.executeQuery().use { r -> buildList { while (r.next()) add((1..r.metaData.columnCount).associate { r.metaData.getColumnLabel(it) to r.getObject(it) }) } } }
    @Synchronized override fun <T> tx(block: () -> T): T { if (!c.autoCommit) return block()
        c.autoCommit = false; try { return block().also { c.commit() } } catch (e: Throwable) { c.rollback(); throw e } finally { c.autoCommit = true } }
    fun close() = c.close()
}

/** The person's thumb: the key that on the phone lives in the Keystore. */
class Thumb { private val pair: KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    val key = HumanKey.of(pair.public)
    fun sign(a: Approval): ByteArray = Signature.getInstance("SHA256withECDSA").run { initSign(pair.private); update(a.digest.toByteArray()); sign() } }

/** Answers in the shapes that the three live runtimes gave on 2026-12-25. LiveTest checks them against the runtimes themselves. */
class FakeRuntimes : Http {
    @Volatile var offline = false; @Volatile var loseReplies = false
    val states = linkedMapOf("m-a" to "CREATED", "m-b" to "COMPLETED"); val projects = mutableMapOf<String, String>()
    var halted = false; var epoch = 0; val calls = java.util.Collections.synchronizedList(mutableListOf<String>())
    @Synchronized override fun send(method: String, url: String, headers: Map<String, String>, body: String?): HttpReply {
        if (offline) throw IOException("down")
        val path = url.substringAfter("://").substringAfter("/").let { "/$it" }; calls += "$method $path"
        if (headers["authorization"] != "Bearer good" && ":32" !in url) return HttpReply(401, """{"error":"session required"}""")
        val reply = route(method, path); if (loseReplies && method == "POST") throw IOException("lost"); return reply
    }
    private fun route(method: String, path: String): HttpReply {
        Regex("/missions/([^/]+)/(cancel|run)").matchEntire(path)?.let { m -> val (id, op) = m.destructured; val s = states.getValue(id)
            if (op == "run") { states[id] = "COMPLETED"; return HttpReply(201, """{"verdict":"VERIFIED"}""") }
            return if (s in setOf("CREATED", "PLANNED")) { states[id] = "CANCELLED"; HttpReply(200, mission(id)) } else HttpReply(409, """{"error":"illegal mission transition $s -> CANCELLED"}""") }
        return when (path) {
            "/missions" -> HttpReply(200, states.keys.joinToString(",", "[", "]") { mission(it) })
            "/api/v1/projects/osa/state" -> HttpReply(200, state())
            "/api/v1/projects/osa/stop" -> { halted = true; epoch++; HttpReply(200, state()) }
            "/api/v1/projects/osa/resume" -> { halted = false; epoch++; HttpReply(200, state()) }
            "/api/state" -> HttpReply(200, """{"ok":true,"runs":[],"doctor":{"available":false}}""")
            else -> HttpReply(404, """{"error":"not found"}""")
        }
    }
    private fun state() = """{"halted":$halted,"epoch":$epoch,"eventId":null}"""
    private fun mission(id: String) = """{"schema":"osa.mission.v1","state":"${states[id]}","mission":{"mission_id":"$id","project_id":"${projects[id] ?: "osa"}","objective":"Misja $id"},"team":{"agents":[{"agent_id":"planner","role":"planner"}]},"timeline":[{"timestamp":"2026-12-25T13:56:06.194Z"}]}"""
}
