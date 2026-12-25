package dev.osatechgpt.widgets

import kotlinx.serialization.json.*
import java.security.PublicKey
import java.security.Signature
import java.time.Instant
import java.time.ZoneId
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

data class Event(val project: String, val instance: String?, val type: String, val detail: String, val at: Long)

/** Written first, told second: a listener that fails or comes late has the log to read. */
class EventBus(private val db: SqlDb, private val now: () -> Long) {
    private val listeners = CopyOnWriteArrayList<Pair<String?, (Event) -> Unit>>()
    /** [project] null: the app itself. A widget subscribes with its own project. */
    fun subscribe(project: String?, listener: (Event) -> Unit): () -> Unit { val e = project to listener; listeners += e; return { listeners -= e } }
    fun publish(project: String, instance: String?, type: String, detail: String = "") {
        val e = Event(project, instance, type, detail.take(500), now())
        db.exec("INSERT INTO events(project, instance, type, detail, at) VALUES(?,?,?,?,?)", e.project, e.instance, e.type, e.detail, e.at)
        listeners.filter { it.first == null || it.first == project }.forEach { runCatching { it.second(e) } }
    }
    fun log(project: String, limit: Int = 50): List<Event> = db.query("SELECT * FROM events WHERE project=? ORDER BY seq DESC LIMIT ?", project, limit)
        .map { Event(it.s("project"), it.sn("instance"), it.s("type"), it.s("detail"), it.l("at")) }
}

/** Gate 0. The private key stays in the Android Keystore, bound to the person's fingerprint or PIN; the engine holds the public half. */
fun interface HumanKey { fun verify(digest: String, signature: ByteArray): Boolean
    companion object { fun of(key: PublicKey) = HumanKey { digest, sig ->
        runCatching { Signature.getInstance("SHA256withECDSA").run { initVerify(key); update(digest.toByteArray()); verify(sig) } }.getOrDefault(false) } }
}

data class Instance(val id: String, val project: String, val manifest: WidgetManifest, val theme: Theme)
data class Approval(val id: String, val project: String, val instance: String, val action: String, val args: Map<String, String>, val digest: String, val created: Long, val expires: Long)
data class StopRow(val project: String, val kind: Runtime, val status: StopStatus, val detail: String, val requested: Long, val answered: Long?)

sealed interface Outcome {
    data class Done(val detail: String) : Outcome
    /** Nothing was done. The person has to sign [approval] in the app. */
    data class NeedsHuman(val approval: Approval) : Outcome
    /** No network. It is kept and sent later. */ data class Queued(val id: String) : Outcome
    /** Sent, and the answer was lost: it can have happened. Never sent again by itself. */ data class Unknown(val detail: String) : Outcome
    data class Rejected(val code: String, val detail: String = "") : Outcome
}

enum class CostVerdict { OK, WARN, OVER, NO_LIMIT, UNKNOWN }
data class CostState(val currency: String, val knownMicros: Long, val unknownEntries: Int, val limitMicros: Long?, val verdict: CostVerdict, val source: String, val observedAt: Long?)

class Engine(private val db: SqlDb, private val http: Http, private val secrets: Secrets, private val human: HumanKey?,
             private val now: () -> Long = System::currentTimeMillis, private val zone: ZoneId = ZoneId.systemDefault()) {
    init { Schema.create(db) }
    val bus = EventBus(db, now)
    /** One at a time: telling runtimes to stop, or to go on. Setting the latch waits for nothing. */
    private val control = ReentrantLock()
    private val delivery = ReentrantLock()

    // ---- set up -------------------------------------------------------------------------------------------------
    fun connect(project: String, cfg: RuntimeConfig) {
        if (!Regex("[A-Za-z0-9._-]{1,80}").matches(project)) fail("PROJECT_INVALID")
        db.exec("INSERT OR REPLACE INTO runtimes(project, kind, base_url, secret_ref, remote_project) VALUES(?,?,?,?,?)", project, cfg.kind.name, cfg.baseUrl, cfg.secretRef, cfg.remoteProject)
        // What the old address said is no proof for the new one.
        for (t in listOf("health", "missions", "agents")) db.exec("DELETE FROM $t WHERE project=? AND kind=?", project, cfg.kind.name)
        bus.publish(project, null, "RUNTIME_CONFIGURED", cfg.kind.name)
    }
    fun runtimes(project: String): List<RuntimeConfig> = db.query("SELECT * FROM runtimes WHERE project=? ORDER BY kind", project)
        .map { RuntimeConfig(Runtime.valueOf(it.s("kind")), it.s("base_url"), it.sn("secret_ref"), it.sn("remote_project")) }
    private fun projects(): List<String> = db.query("SELECT DISTINCT project FROM runtimes UNION SELECT DISTINCT project FROM instances").map { it.s("project") }

    fun place(id: String, project: String, widget: String, theme: Theme): Instance {
        val m = WidgetRegistry.get(widget)
        if (!m.implemented) fail("WIDGET_NOT_IMPLEMENTED", "${m.title}: ${m.phase}")
        if (db.query("SELECT id FROM instances WHERE id=?", id).isNotEmpty()) fail("INSTANCE_EXISTS")
        db.exec("INSERT INTO instances(id, project, widget, theme) VALUES(?,?,?,?)", id, project, widget, theme.name)
        return instance(id)
    }
    fun restyle(id: String, theme: Theme) { instance(id); db.exec("UPDATE instances SET theme=? WHERE id=?", theme.name, id) }
    fun remove(id: String) = db.tx { db.exec("DELETE FROM approvals WHERE instance=?", id); db.exec("DELETE FROM instances WHERE id=?", id) }
    fun instance(id: String): Instance = db.query("SELECT * FROM instances WHERE id=?", id).firstOrNull()
        ?.let { Instance(id, it.s("project"), WidgetRegistry.get(it.s("widget")), Theme.valueOf(it.s("theme"))) } ?: fail("INSTANCE_UNKNOWN")

    // ---- reading ------------------------------------------------------------------------------------------------
    private fun adapter(cfg: RuntimeConfig) = Adapters.open(cfg, http, secrets)
    fun health(project: String, kind: Runtime): Health? = db.query("SELECT * FROM health WHERE project=? AND kind=?", project, kind.name).firstOrNull()
        ?.let { Health(it.ln("last_ok"), it.ln("last_try"), it.sn("failure")?.let(Failure::valueOf), it.s("detail")) }
    private fun mark(project: String, kind: Runtime, failure: Failure?, detail: String) {
        val t = now(); val ok = if (failure == null) t else health(project, kind)?.lastOk
        db.exec("INSERT OR REPLACE INTO health(project, kind, last_ok, last_try, failure, detail) VALUES(?,?,?,?,?,?)", project, kind.name, ok, t, failure?.name, detail.take(300))
    }
    fun refresh(project: String) = runtimes(project).forEach { cfg ->
        try {
            val s = adapter(cfg).snapshot(); val t = now(); val k = cfg.kind.name
            db.tx {
                db.exec("DELETE FROM missions WHERE project=? AND kind=?", project, k); db.exec("DELETE FROM agents WHERE project=? AND kind=?", project, k)
                s.missions.forEach { db.exec("INSERT OR REPLACE INTO missions VALUES(?,?,?,?,?,?,?)", project, k, it.id, it.title.take(200), it.state, it.changedAt, t) }
                s.agents.forEach { db.exec("INSERT OR REPLACE INTO agents VALUES(?,?,?,?,?)", project, k, it.id, it.role, t) }
                mark(project, cfg.kind, null, s.detail)
            }
        } catch (e: AdapterFailure) { mark(project, cfg.kind, e.failure, e.message.orEmpty()); bus.publish(project, null, "RUNTIME_UNREAD", "${cfg.kind}: ${e.failure}") }
    }
    fun missions(project: String): List<Observed<MissionSeen>> = db.query("SELECT * FROM missions WHERE project=? ORDER BY COALESCE(changed_at, 0) DESC, id", project)
        .map { Observed(MissionSeen(it.s("id"), it.s("title"), it.s("state"), it.ln("changed_at")), Runtime.valueOf(it.s("kind")).label, it.l("observed_at")) }
    /** Agent Registry: who the runtimes say is on an open mission. Nobody is entered by hand. */
    fun agents(project: String): List<Observed<AgentSeen>> = db.query("SELECT * FROM agents WHERE project=? ORDER BY id", project)
        .map { Observed(AgentSeen(it.s("id"), it.s("role")), Runtime.valueOf(it.s("kind")).label, it.l("observed_at")) }

    // ---- actions ------------------------------------------------------------------------------------------------
    /** [send] false: STOP only sets the latch, and [sync] tells the runtimes. For a widget's tap, which may not wait for a network. */
    fun dispatch(instanceId: String, action: String, args: Map<String, String> = emptyMap(), send: Boolean = true): Outcome {
        val i = instance(instanceId)
        val spec = i.manifest.action(action) ?: return Outcome.Rejected("ACTION_NOT_DECLARED", "${i.manifest.title}: $action")
        if (args.keys != spec.args || args.values.any { it.isBlank() || it.length > 200 }) return Outcome.Rejected("ARGS_INVALID")
        blocked(i.project, spec)?.let { return it }
        return when (spec.cls) {
            ActionClass.READ -> { refresh(i.project); Outcome.Done("Odczytano") }
            ActionClass.IMMEDIATE -> { val all = latchAll(i.id); if (send) propagate(all); Outcome.Done("STOP wysłany, potwierdzają runtime'y") }
            ActionClass.GATE_0 -> {
                val t = now(); val id = UUID.randomUUID().toString(); val expires = t + APPROVAL_TTL
                val digest = digest(id, i.project, i.id, action, args, expires)
                db.exec("INSERT INTO approvals VALUES(?,?,?,?,?,?,?,?,?)", id, i.project, i.id, action, canonical(args), digest, t, expires, "PENDING")
                bus.publish(i.project, i.id, "APPROVAL_REQUESTED", action)
                Outcome.NeedsHuman(Approval(id, i.project, i.id, action, args, digest, t, expires))
            }
        }
    }
    private fun digest(id: String, project: String, instance: String, action: String, args: Map<String, String>, expires: Long) =
        sha256("osa.gate0.v1\n" + canonical(mapOf("id" to id, "project" to project, "instance" to instance, "action" to action, "args" to canonical(args), "expires" to expires.toString())))
    private fun blocked(project: String, spec: ActionSpec): Outcome.Rejected? {
        if (latched(project) != null && spec.cls == ActionClass.GATE_0 && spec.id != "resume") return Outcome.Rejected("STOPPED", "Działa komenda 0")
        if (spec.id == "resume" && latched(project) == null) return Outcome.Rejected("NOT_STOPPED")
        if (spec.mayCost) {
            val costs = costs(project)
            if (costs.none { it.limitMicros != null }) return Outcome.Rejected("COST_LIMIT_MISSING", "Ustaw limit w CASH GUARD")
            if (costs.any { it.verdict == CostVerdict.OVER }) return Outcome.Rejected("COST_LIMIT_REACHED")
        }
        return null
    }
    fun pending(project: String): List<Approval> = db.query("SELECT * FROM approvals WHERE project=? AND status='PENDING' AND expires>? ORDER BY created", project, now())
        .map { Approval(it.s("id"), project, it.s("instance"), it.s("action"), parseArgs(it.s("args")), it.s("digest"), it.l("created"), it.l("expires")) }
    fun reject(project: String, approvalId: String): Boolean =
        (db.exec("UPDATE approvals SET status='REJECTED' WHERE id=? AND project=? AND status='PENDING'", approvalId, project) == 1).also { if (it) bus.publish(project, null, "APPROVAL_REJECTED", approvalId) }

    fun approve(project: String, approvalId: String, signature: ByteArray): Outcome {
        val a = pending(project).find { it.id == approvalId } ?: return Outcome.Rejected("APPROVAL_NOT_PENDING")
        val key = human ?: return Outcome.Rejected("GATE0_NOT_ENROLLED")
        // The digest is made again from the stored row: a row that was changed no longer fits its signature.
        if (!key.verify(digest(a.id, a.project, a.instance, a.action, a.args, a.expires), signature)) { bus.publish(project, a.instance, "APPROVAL_BAD_SIGNATURE", a.action); return Outcome.Rejected("SIGNATURE_INVALID") }
        val i = instance(a.instance); val spec = i.manifest.action(a.action) ?: return Outcome.Rejected("ACTION_NOT_DECLARED")
        blocked(project, spec)?.let { return it }
        if (db.exec("UPDATE approvals SET status='APPROVED' WHERE id=? AND status='PENDING'", a.id) != 1) return Outcome.Rejected("APPROVAL_NOT_PENDING")
        bus.publish(project, a.instance, "APPROVAL_SIGNED", a.action)
        return perform(a, spec).also { bus.publish(project, a.instance, "ACTION_" + it.javaClass.simpleName.uppercase(), "${a.action}: $it") }
    }
    private fun perform(a: Approval, spec: ActionSpec): Outcome = when (a.action) {
        "set_limit" -> setLimit(a.project, a.args.getValue("currency"), a.args.getValue("micros"))
        "resume" -> resume(a.project)
        else -> send(a.project, a.id, spec, a.args)
    }
    private fun send(project: String, id: String, spec: ActionSpec, args: Map<String, String>): Outcome {
        val cfg = runtimes(project).find { it.kind == Runtime.OSA_PROOF } ?: return Outcome.Rejected("RUNTIME_NOT_CONNECTED", Runtime.OSA_PROOF.label)
        val outcome = try { Outcome.Done(adapter(cfg).act(spec.id, args, id)) }
            catch (e: EngineError) { Outcome.Rejected(e.code, e.message.orEmpty()) }
            catch (e: AdapterFailure) { when {
                e.failure == Failure.NETWORK && spec.queueable -> { db.exec("INSERT OR IGNORE INTO outbox SELECT ?, project, instance, action, args, ?, 0, 'QUEUED', '' FROM approvals WHERE id=?", id, now(), id); Outcome.Queued(id) }
                e.failure == Failure.NETWORK || e.failure == Failure.BAD_RESPONSE -> Outcome.Unknown("Brak odpowiedzi. Sprawdź stan misji, nie ponawiam")
                else -> Outcome.Rejected(e.failure.name, e.message.orEmpty()) } }
        // OSA Proof reports no price for a run, so the guard has to know that something may have been spent.
        if (spec.mayCost && (outcome is Outcome.Done || outcome is Outcome.Unknown)) costs(project).filter { it.limitMicros != null }.forEach { recordCost(project, "run:$id:${it.currency}", null, it.currency, Runtime.OSA_PROOF.label) }
        return outcome
    }

    /** After the network is back: stops first, then what waited, then fresh readings. */
    fun sync() = delivery.withLock {
        projects().filter { latched(it) != null }.let { if (it.isNotEmpty()) propagate(it) }
        for (row in db.query("SELECT * FROM outbox WHERE status='QUEUED' ORDER BY created")) {
            val project = row.s("project"); val id = row.s("id"); val spec = WidgetRegistry.get("yard").action(row.s("action")) ?: continue
            if (latched(project) != null) { settle(id, "DROPPED", "Komenda 0"); continue }
            if (now() - row.l("created") > OUTBOX_TTL) { settle(id, "EXPIRED", "Zgoda starsza niż 24 h"); bus.publish(project, null, "OUTBOX_EXPIRED", spec.id); continue }
            val cfg = runtimes(project).find { it.kind == Runtime.OSA_PROOF } ?: continue
            try { val r = adapter(cfg).act(spec.id, parseArgs(row.s("args")), id); settle(id, "DONE", r); bus.publish(project, null, "OUTBOX_DELIVERED", "${spec.id}: $r") }
            catch (e: AdapterFailure) { if (e.failure == Failure.NETWORK) db.exec("UPDATE outbox SET tries=tries+1 WHERE id=?", id) else { settle(id, "FAILED", e.message.orEmpty()); bus.publish(project, null, "OUTBOX_FAILED", e.message.orEmpty()) } }
            catch (e: EngineError) { settle(id, "FAILED", e.code); bus.publish(project, null, "OUTBOX_FAILED", e.code) }
        }
        projects().forEach(::refresh)
    }
    private fun settle(id: String, status: String, detail: String) = db.exec("UPDATE outbox SET status=?, detail=? WHERE id=?", status, detail, id)
    fun outbox(project: String): List<Pair<String, String>> = db.query("SELECT action, status FROM outbox WHERE project=? ORDER BY created", project).map { it.s("action") to it.s("status") }

    // ---- command 0 ----------------------------------------------------------------------------------------------
    fun latched(project: String): Long? = db.query("SELECT at FROM latches WHERE project=?", project).firstOrNull()?.l("at")
    /** Stops all connected runtimes of all projects. The latch is on before the first request leaves the phone. */
    fun stopAll(instanceId: String?) = propagate(latchAll(instanceId))
    private fun latchAll(instanceId: String?): List<String> {
        val id = UUID.randomUUID().toString(); val t = now(); val list = projects()
        db.tx { for (p in list) {
            db.exec("INSERT OR REPLACE INTO latches VALUES(?,?,?)", p, id, t)
            runtimes(p).forEach { db.exec("INSERT INTO stops VALUES(?,?,?,?,?,?,NULL)", id, p, it.kind.name, StopStatus.REQUESTED.name, "Czeka na wysłanie", t) }
        } }
        list.forEach { bus.publish(it, instanceId, "STOP_REQUESTED", id) }
        return list
    }
    private fun propagate(list: List<String>) = control.withLock {
        val jobs = list.flatMap { p -> val stop = db.query("SELECT stop_id FROM latches WHERE project=?", p).firstOrNull()?.s("stop_id"); if (stop == null) emptyList() else runtimes(p).map { Triple(p, stop, it) } }
        if (jobs.isEmpty()) return@withLock
        val pool = Executors.newFixedThreadPool(minOf(8, jobs.size)) // One slow runtime must not delay the others.
        try { jobs.map { (p, stop, cfg) -> pool.submit {
            val answer = try { adapter(cfg).stop("$stop:${now()}") } catch (e: AdapterFailure) { null to "${e.failure}: ${e.message}" } catch (e: EngineError) { null to e.code }
            db.exec("INSERT OR IGNORE INTO stops VALUES(?,?,?,?,?,?,NULL)", stop, p, cfg.kind.name, StopStatus.REQUESTED.name, "", now())
            if (answer is StopAnswer) { db.exec("UPDATE stops SET status=?, detail=?, answered=? WHERE stop_id=? AND project=? AND kind=?", answer.status.name, answer.detail, now(), stop, p, cfg.kind.name); bus.publish(p, null, "STOP_${answer.status}", "${cfg.kind}: ${answer.detail}") }
            // No answer changes no answer: an old CONFIRMED keeps its own time, and a request stays a request.
            else db.exec("UPDATE stops SET detail=? WHERE stop_id=? AND project=? AND kind=? AND answered IS NULL", (answer as Pair<*, *>).second, stop, p, cfg.kind.name)
        } }.forEach { it.get() } } finally { pool.shutdown() }
    }
    fun stops(project: String): List<StopRow> = db.query("SELECT s.* FROM stops s JOIN latches l ON l.stop_id=s.stop_id AND l.project=s.project WHERE s.project=? ORDER BY s.kind", project)
        .map { StopRow(project, Runtime.valueOf(it.s("kind")), StopStatus.valueOf(it.s("status")), it.s("detail"), it.l("requested"), it.ln("answered")) }
    /** True only when every connected runtime has confirmed by itself. */
    fun fullyStopped(project: String): Boolean = latched(project) != null && stops(project).let { s -> s.isNotEmpty() && s.all { it.status == StopStatus.CONFIRMED } }
    private fun resume(project: String): Outcome = control.withLock {
        val stop = db.query("SELECT stop_id FROM latches WHERE project=?", project).firstOrNull()?.s("stop_id") ?: return Outcome.Rejected("NOT_STOPPED")
        val said = runtimes(project).filter { it.kind == Runtime.NEUROSA }.map { cfg ->
            try { "${cfg.kind.label}: " + adapter(cfg).resume("$stop:resume:${now()}") } catch (e: AdapterFailure) { return Outcome.Rejected("RESUME_FAILED", "${cfg.kind.label}: ${e.message}. STOP zostaje") } }
        // A STOP that came meanwhile has its own id, and stays.
        if (db.exec("DELETE FROM latches WHERE project=? AND stop_id=?", project, stop) != 1) Outcome.Rejected("STOPPED_AGAIN") else Outcome.Done(said.joinToString().ifEmpty { "Blokada zdjęta" })
    }

    // ---- CASH GUARD ---------------------------------------------------------------------------------------------
    private fun setLimit(project: String, currency: String, micros: String): Outcome {
        val value = micros.toLongOrNull()
        if (!Regex("[A-Z]{3}").matches(currency) || value == null || value < 0 || value > 1_000_000_000_000_000) return Outcome.Rejected("LIMIT_INVALID")
        db.exec("INSERT OR REPLACE INTO limits VALUES(?,?,?,?)", project, currency, value, now()); return Outcome.Done("Limit miesięczny: ${money(value)} $currency")
    }
    /** [micros] null: something was spent, or may have been, and nobody said how much. It is never counted as 0. */
    fun recordCost(project: String, id: String, micros: Long?, currency: String, source: String, at: Long = now()) {
        if (micros != null && micros < 0 || !Regex("[A-Z]{3}").matches(currency) || source.isBlank()) fail("COST_INVALID")
        db.exec("INSERT OR IGNORE INTO costs VALUES(?,?,?,?,?,?)", id, project, micros, currency, source, at)
    }
    fun costs(project: String): List<CostState> {
        val month = Instant.ofEpochMilli(now()).atZone(zone).toLocalDate().withDayOfMonth(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val rows = db.query("SELECT * FROM costs WHERE project=? AND at>=? AND at<=?", project, month, now()).groupBy { it.s("currency") }
        val limits = db.query("SELECT * FROM limits WHERE project=?", project).associate { it.s("currency") to it.l("micros") }
        return (rows.keys + limits.keys).sorted().map { c ->
            val list = rows[c].orEmpty(); val known = list.sumOf { it.ln("micros") ?: 0 }; val unknown = list.count { it["micros"] == null }; val limit = limits[c]
            val verdict = when { limit == null -> CostVerdict.NO_LIMIT; list.any { it["micros"] != null } && known >= limit -> CostVerdict.OVER; limit == 0L -> CostVerdict.OVER
                list.isEmpty() || unknown > 0 -> CostVerdict.UNKNOWN; known >= limit * 0.8 -> CostVerdict.WARN; else -> CostVerdict.OK }
            CostState(c, known, unknown, limit, verdict, list.map { it.s("source") }.distinct().sorted().joinToString().ifEmpty { "brak źródła" }, list.maxOfOrNull { it.l("at") })
        }
    }
    companion object { const val APPROVAL_TTL = 5 * 60_000L; const val OUTBOX_TTL = 24 * 3_600_000L
        fun money(micros: Long): String = java.math.BigDecimal.valueOf(micros, 6).setScale(2, java.math.RoundingMode.HALF_UP).toPlainString() }
}
