package dev.osatechgpt.widgets

import kotlinx.serialization.json.*
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.time.Instant

class HttpReply(val status: Int, val body: String)
fun interface Http { @Throws(IOException::class) fun send(method: String, url: String, headers: Map<String, String>, body: String?): HttpReply }

/** Plain HttpURLConnection: the same class on Android and here. It follows no redirect, since a bearer goes with each call. */
class UrlHttp(private val timeoutMs: Int = 8000, private val maxBytes: Int = 4 * 1024 * 1024) : Http {
    override fun send(method: String, url: String, headers: Map<String, String>, body: String?): HttpReply {
        val c = URI(url).toURL().openConnection() as HttpURLConnection
        try {
            c.requestMethod = method; c.connectTimeout = timeoutMs; c.readTimeout = timeoutMs; c.instanceFollowRedirects = false; c.useCaches = false
            headers.forEach { (k, v) -> c.setRequestProperty(k, v) }
            if (body != null) { c.doOutput = true; c.outputStream.use { it.write(body.toByteArray()) } }
            val status = c.responseCode
            val stream = if (status >= 400) c.errorStream else c.inputStream
            val bytes = stream?.use { input ->
                val out = java.io.ByteArrayOutputStream(); val buffer = ByteArray(16384)
                while (true) { val n = input.read(buffer); if (n < 0) break; out.write(buffer, 0, n); if (out.size() > maxBytes) throw IOException("reply too large") }
                out.toByteArray()
            } ?: ByteArray(0)
            return HttpReply(status, String(bytes))
        } finally { c.disconnect() }
    }
}

/** Reads a secret by its name. The Android layer keeps them under the Keystore; the engine stores only names. */
fun interface Secrets { fun read(ref: String): String? }

data class RuntimeConfig(val kind: Runtime, val baseUrl: String, val secretRef: String?, val remoteProject: String?) {
    init {
        val u = runCatching { URI(baseUrl) }.getOrNull() ?: fail("URL_INVALID")
        val loopback = u.host in setOf("127.0.0.1", "localhost", "[::1]")
        if (u.host == null || u.userInfo != null || u.query != null || u.fragment != null || !(u.scheme == "https" || (u.scheme == "http" && loopback)))
            fail("URL_NOT_ALLOWED", "Wymagane https (http tylko dla loopback)")
    }
}

data class MissionSeen(val id: String, val title: String, val state: String, val changedAt: Long?)
data class AgentSeen(val id: String, val role: String)
data class Snapshot(val missions: List<MissionSeen> = emptyList(), val agents: List<AgentSeen> = emptyList(), val detail: String = "")

enum class StopStatus {
    /** Sent or waiting to be sent. Nothing is known yet. */ REQUESTED,
    /** The runtime itself says that it stands: read back from it after the request. */ CONFIRMED,
    /** The runtime answered, and something still runs. */ REFUSED,
    /** This runtime has no way to be stopped from outside. */ UNSUPPORTED,
}
data class StopAnswer(val status: StopStatus, val detail: String)

class AdapterFailure(val failure: Failure, message: String) : Exception(message)

interface RuntimeAdapter {
    /** The state as the runtime tells it. Throws [AdapterFailure]. */
    fun snapshot(): Snapshot
    fun stop(key: String): StopAnswer
    fun resume(key: String): String = "Bez zmian po stronie runtime'u"
    fun act(action: String, args: Map<String, String>, key: String): String = fail("ACTION_UNSUPPORTED", action)
}

private class Client(private val http: Http, private val cfg: RuntimeConfig, private val token: String?) {
    fun call(method: String, path: String, body: JsonObject? = null, extra: Map<String, String> = emptyMap()): Pair<Int, JsonElement> {
        val headers = buildMap {
            put("accept", "application/json"); if (body != null) put("content-type", "application/json")
            if (token != null) put("authorization", "Bearer $token"); putAll(extra)
        }
        val reply = try { http.send(method, cfg.baseUrl.trimEnd('/') + path, headers, body?.toString()) }
            catch (e: IOException) { throw AdapterFailure(Failure.NETWORK, e.javaClass.simpleName) }
        val json = runCatching { Json.parseToJsonElement(reply.body) }.getOrNull() ?: throw AdapterFailure(Failure.BAD_RESPONSE, "HTTP ${reply.status}, to nie JSON")
        return reply.status to json
    }
    fun ok(method: String, path: String, body: JsonObject? = null, extra: Map<String, String> = emptyMap()): JsonElement {
        val (status, json) = call(method, path, body, extra)
        if (status !in 200..299) throw AdapterFailure(Failure.REJECTED, "HTTP $status " + reason(json))
        return json
    }
    companion object { fun reason(j: JsonElement) = (j as? JsonObject)?.let { it.str("error") ?: it.str("message") ?: it.str("code") }.orEmpty().take(160) }
}
private fun JsonElement.obj() = this as? JsonObject ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Inny kształt odpowiedzi")
private fun segment(id: String) = if (Regex("[A-Za-z0-9._:-]{1,200}").matches(id) && id != "." && id != "..") id else fail("ID_INVALID")

/** HazEOskA/osa-proof, apps/api: GET /missions, POST /missions/:id/cancel, POST /missions/:id/run. */
class OsaProofAdapter(http: Http, private val cfg: RuntimeConfig, token: String?) : RuntimeAdapter {
    private val api = Client(http, cfg, token)
    private val done = setOf("COMPLETED", "FAILED", "CANCELLED")
    private fun records(): List<JsonObject> {
        val list = api.ok("GET", "/missions") as? JsonArray ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Lista misji ma inny kształt")
        return list.map { it.obj() }.filter { cfg.remoteProject == null || it["mission"]?.obj()?.str("project_id") == cfg.remoteProject }
    }
    private fun seen(r: JsonObject): MissionSeen {
        val m = r["mission"]?.obj() ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Misja bez danych")
        val last = (r["timeline"] as? JsonArray)?.lastOrNull() as? JsonObject
        return MissionSeen(m.str("mission_id") ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Misja bez id"), m.str("objective").orEmpty(),
            r.str("state") ?: "UNKNOWN", last?.str("timestamp")?.let { t -> runCatching { Instant.parse(t).toEpochMilli() }.getOrNull() })
    }
    override fun snapshot(): Snapshot {
        val list = records()
        val agents = list.filter { it.str("state") !in done }.flatMap { r -> (r["team"]?.obj()?.get("agents") as? JsonArray).orEmpty().map { it.obj() } }
            .mapNotNull { a -> a.str("agent_id")?.let { AgentSeen(it, a.str("role").orEmpty()) } }.distinctBy { it.id }
        return Snapshot(list.map(::seen), agents)
    }
    /** Cancels each open mission, then reads the list again. Only that second reading can confirm. */
    override fun stop(key: String): StopAnswer {
        val refused = mutableListOf<String>()
        for (m in records().map(::seen).filter { it.state !in done }) {
            val (status, json) = api.call("POST", "/missions/${segment(m.id)}/cancel", JsonObject(emptyMap()))
            if (status !in 200..299) refused += "${m.id}: ${Client.reason(json)}"
        }
        val open = records().map(::seen).filter { it.state !in done }
        return if (open.isEmpty()) StopAnswer(StopStatus.CONFIRMED, "Żadna misja nie jest otwarta")
        else StopAnswer(StopStatus.REFUSED, "Nadal otwarte: " + open.joinToString { "${it.id} (${it.state})" } + refused.joinToString(prefix = ". ").take(300))
    }
    override fun act(action: String, args: Map<String, String>, key: String): String {
        val id = segment(args.getValue("mission_id"))
        // The list is what this project may see: an id from another project is not touched.
        val mission = records().map(::seen).find { it.id == id } ?: fail("MISSION_NOT_FOUND")
        return when (action) {
            // Late or twice, a cancel must end the same way.
            "cancel_mission" -> if (mission.state == "CANCELLED") "CANCELLED" else
                api.ok("POST", "/missions/$id/cancel", JsonObject(emptyMap())).obj().str("state")?.takeIf { it == "CANCELLED" } ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Brak potwierdzenia anulowania")
            "run_mission" -> { if (mission.state in done) fail("MISSION_CLOSED", mission.state)
                api.ok("POST", "/missions/$id/run", JsonObject(emptyMap())).obj().str("verdict") ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Bieg bez werdyktu") }
            else -> super.act(action, args, key)
        }
    }
}

/** HazEOskA/neurosa-human-brain, Brain API v1: /projects/:id/state, /stop, /resume. */
class NeurosaAdapter(http: Http, private val cfg: RuntimeConfig, token: String?) : RuntimeAdapter {
    private val api = Client(http, cfg, token)
    private val path get() = "/api/v1/projects/${segment(cfg.remoteProject ?: throw AdapterFailure(Failure.NOT_CONFIGURED, "Brak projektu NeurOSA"))}"
    private fun state(): Pair<Boolean, Long> { val s = api.ok("GET", "$path/state").obj()
        return (s.bool("halted") ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Stan bez halted")) to (s.long("epoch") ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Stan bez epoch")) }
    override fun snapshot() = state().let { (halted, epoch) -> Snapshot(detail = (if (halted) "HALTED" else "RUNNING") + ", epoch $epoch") }
    override fun stop(key: String): StopAnswer {
        if (!state().first) api.ok("POST", "$path/stop", buildJsonObject { put("reason", "OSA komenda 0") }, mapOf("idempotency-key" to key))
        val (halted, epoch) = state()
        return if (halted) StopAnswer(StopStatus.CONFIRMED, "halted, epoch $epoch") else StopAnswer(StopStatus.REFUSED, "Projekt nadal działa")
    }
    override fun resume(key: String): String {
        val (halted, epoch) = state(); if (!halted) return "RUNNING, epoch $epoch"
        api.ok("POST", "$path/resume", buildJsonObject { put("reason", "OSA Gate 0"); put("epoch", epoch) }, mapOf("idempotency-key" to key))
        return state().let { (h, e) -> if (h) throw AdapterFailure(Failure.BAD_RESPONSE, "Projekt nadal zatrzymany") else "RUNNING, epoch $e" }
    }
}

/** HazEOskA/agent-proof-runtime, Mission Control: GET /api/state. It has no route that stops a run. */
class AprAdapter(http: Http, cfg: RuntimeConfig, token: String?) : RuntimeAdapter {
    private val api = Client(http, cfg, token)
    override fun snapshot(): Snapshot {
        val s = api.ok("GET", "/api/state").obj()
        if (s.bool("ok") != true) throw AdapterFailure(Failure.BAD_RESPONSE, "Stan bez ok")
        val runs = s["runs"] as? JsonArray ?: throw AdapterFailure(Failure.BAD_RESPONSE, "Stan bez runs")
        return Snapshot(detail = "Biegi: ${runs.size}, sandbox " + if (s["doctor"]?.obj()?.bool("available") == true) "gotowy" else "niedostępny")
    }
    override fun stop(key: String) = StopAnswer(StopStatus.UNSUPPORTED, "Mission Control 0.3.0 nie ma STOP")
}

/** The repo is private and its contract was not read. Until it is, this adapter says so and calls nothing. */
class McpGateAdapter : RuntimeAdapter {
    override fun snapshot(): Snapshot = throw AdapterFailure(Failure.NOT_CONFIGURED, "Kontrakt MCP Gate niepotwierdzony")
    override fun stop(key: String) = StopAnswer(StopStatus.UNSUPPORTED, "Kontrakt MCP Gate niepotwierdzony")
}

object Adapters {
    fun open(cfg: RuntimeConfig, http: Http, secrets: Secrets): RuntimeAdapter {
        val token = cfg.secretRef?.let { secrets.read(it) ?: throw AdapterFailure(Failure.NOT_CONFIGURED, "Brak sekretu w Keystore") }
        return when (cfg.kind) {
            Runtime.OSA_PROOF -> OsaProofAdapter(http, cfg, token)
            Runtime.NEUROSA -> NeurosaAdapter(http, cfg, token)
            Runtime.APR -> AprAdapter(http, cfg, token)
            Runtime.MCP_GATE -> McpGateAdapter()
        }
    }
}
