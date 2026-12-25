package dev.osatechgpt.widgets

import kotlinx.serialization.json.*
import java.security.MessageDigest

/** Where a value comes from and when it was seen. No status leaves the engine without both. */
data class Observed<T>(val value: T, val source: String, val observedAt: Long?)

enum class Link { ONLINE, STALE, OFFLINE, UNKNOWN }

/** The last contact with a runtime, as it was. [failure] is null when the last attempt succeeded. */
data class Health(val lastOk: Long?, val lastTry: Long?, val failure: Failure?, val detail: String = "")
enum class Failure { NETWORK, REJECTED, BAD_RESPONSE, NOT_CONFIGURED }

object Freshness {
    const val STALE_AFTER = 30 * 60_000L
    /** ONLINE only after a successful answer that is young. A clock that ran backwards proves nothing. */
    fun link(h: Health?, now: Long, staleAfter: Long = STALE_AFTER): Link = when {
        h?.lastTry == null -> Link.UNKNOWN
        h.lastTry > now || (h.lastOk ?: 0) > now -> Link.UNKNOWN
        h.failure == Failure.NETWORK -> Link.OFFLINE
        h.failure != null || h.lastOk == null -> Link.UNKNOWN
        now - h.lastOk > staleAfter -> Link.STALE
        else -> Link.ONLINE
    }
}

/** Every row of data belongs to one project, and what a widget keeps to one instance of it. */
data class Scope(val project: String, val instance: String)

enum class ActionClass {
    /** Reads only. */ READ,
    /** Takes effect at once, from a person's tap. Used only for STOP: it must never wait. */ IMMEDIATE,
    /** Gate 0: waits for a signature that the phone makes only after the person authenticated in the app. */ GATE_0,
}
data class ActionSpec(
    val id: String, val cls: ActionClass, val args: Set<String> = emptySet(),
    /** Can it wait for the network? Only actions that are safe to deliver late and twice. */ val queueable: Boolean = false,
    /** Can it cause costs? CASH GUARD then has a say. */ val mayCost: Boolean = false,
)

class EngineError(val code: String, message: String = code) : Exception(message)
fun fail(code: String, message: String = code): Nothing = throw EngineError(code, message)

internal fun sha256(text: String): String =
    MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }

/** One spelling for one set of arguments: keys sorted, so that a digest binds what the person saw. */
internal fun canonical(args: Map<String, String>): String =
    JsonObject(args.toSortedMap().mapValues { JsonPrimitive(it.value) }).toString()
internal fun parseArgs(text: String): Map<String, String> =
    Json.parseToJsonElement(text).jsonObject.mapValues { it.value.jsonPrimitive.content }

internal fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
internal fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull
internal fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull
