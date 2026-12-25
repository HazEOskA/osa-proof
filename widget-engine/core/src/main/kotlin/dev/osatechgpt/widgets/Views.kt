package dev.osatechgpt.widgets

import kotlinx.serialization.json.*
import java.time.Instant

/** One line of a widget. [source] and [at] go with each: the Android layer shows both. */
data class Line(val label: String, val text: String, val source: String, val at: Long?, val link: Link? = null, val url: String? = null, val alarm: Boolean = false)
data class WidgetView(val title: String, val palette: Palette, val lines: List<Line>, val actions: List<String>)

class Views(private val engine: Engine, private val now: () -> Long) {
    fun of(instanceId: String): WidgetView {
        val i = engine.instance(instanceId)
        val lines = when (i.manifest.id) { "yard" -> yard(i.project); "zero" -> zero(i.project); "cash_guard" -> cash(i.project); else -> fail("WIDGET_NOT_IMPLEMENTED") }
        return WidgetView(i.manifest.title, Themes.palette(i.theme), lines, i.manifest.actions.map { it.id })
    }
    private fun runtimeLines(project: String) = engine.runtimes(project).map { cfg ->
        val h = engine.health(project, cfg.kind); val link = Freshness.link(h, now())
        Line(cfg.kind.label, link.name + (h?.detail?.takeIf { it.isNotEmpty() }?.let { " · $it" } ?: ""), cfg.kind.label, h?.lastOk, link, alarm = link != Link.ONLINE)
    }.ifEmpty { listOf(Line("Runtime", "UNKNOWN · nic nie podłączono. Dotknij, aby podłączyć", "silnik", null, Link.UNKNOWN, alarm = true)) }
    private fun yard(project: String): List<Line> {
        // A mission or an agent is no fresher than the runtime that told of it.
        val link = Freshness.link(engine.health(project, Runtime.OSA_PROOF), now())
        return stopLine(project) + runtimeLines(project) +
            engine.missions(project).map { Line(it.value.id, "${it.value.state} · ${it.value.title}", it.source, it.observedAt, link) } +
            engine.agents(project).map { Line("Agent ${it.value.id}", it.value.role, it.source, it.observedAt, link) }
    }
    private fun stopLine(project: String): List<Line> = engine.latched(project)?.let { at ->
        val s = engine.stops(project)
        listOf(Line("STOP", if (engine.fullyStopped(project)) "Zatrzymane, potwierdziły wszystkie" else "Zlecony, potwierdziło ${s.count { it.status == StopStatus.CONFIRMED }} z ${s.size}", "silnik", at, alarm = true))
    }.orEmpty()
    private fun zero(project: String): List<Line> = stopLine(project).ifEmpty { listOf(Line("STOP", "Nie zlecono", "silnik", now())) } +
        engine.stops(project).map { Line(it.kind.label, "${it.status} · ${it.detail}", if (it.answered == null) "silnik" else it.kind.label, it.answered ?: it.requested, alarm = it.status != StopStatus.CONFIRMED) } +
        engine.pending(project).map { Line("Do zgody", it.action + it.args.values.joinToString("") { v -> " $v" }, "Gate 0", it.created, alarm = true) }
    private fun verdict(v: CostVerdict) = when (v) { CostVerdict.OK -> "W limicie"; CostVerdict.WARN -> "Blisko limitu"; CostVerdict.OVER -> "Limit wykorzystany"; CostVerdict.NO_LIMIT -> "Bez limitu"; CostVerdict.UNKNOWN -> "UNKNOWN" }
    private fun cash(project: String): List<Line> = engine.costs(project).map { c ->
        val spent = when { c.unknownEntries == 0 -> Engine.money(c.knownMicros); c.knownMicros == 0L -> "kwota nieznana"; else -> "co najmniej " + Engine.money(c.knownMicros) }
        Line(c.currency, verdict(c.verdict) + " · " + (if (c.observedAt == null) "brak danych o wydatkach" else spent) + (c.limitMicros?.let { " / " + Engine.money(it) } ?: "") +
            (if (c.unknownEntries > 0) " · bez kwoty: ${c.unknownEntries}" else ""), c.source, c.observedAt, alarm = c.verdict != CostVerdict.OK)
    }.ifEmpty { listOf(Line("Koszty", "UNKNOWN · brak danych i limitu", "brak źródła", null, alarm = true)) }
}

/**
 * The Claude widget "Ostatnie commity / Peron Dolina Krzemowa" as a template: it reads the same data.json, with the same
 * lists, the same 27 hours and the same sites that a tap may open. That widget itself is not touched.
 */
object DolinaKrzemowa {
    const val STALE_AFTER = 27 * 3_600_000L
    private val lists = listOf("karczma" to "Karczma", "szanse" to "Szansa", "darmowe" to "Za darmo", "newsy" to "News")
    private val sites = listOf("github.com", "mail.google.com", "huggingface.co", "dev.to", "nlnet.nl", "jobs.lever.co")
    fun lines(dataJson: String?, now: Long): List<Line> {
        val d = dataJson?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }
        val at = d?.str("at")?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }
        if (d == null || at == null) return listOf(Line("Raport", "UNKNOWN · czeka na raport", "data.json", null, Link.UNKNOWN, alarm = true))
        val link = if (at > now) Link.UNKNOWN else if (now - at > STALE_AFTER) Link.STALE else Link.ONLINE
        return lists.flatMap { (key, label) -> (d[key] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.mapNotNull { e ->
            val title = e.str("title")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            Line(label, listOfNotNull(title, e.str("info")?.takeIf { it.isNotBlank() }).joinToString(" · "), "raport $label", at, link, e.str("link")?.takeIf { u -> sites.any { u.startsWith("https://$it/") } }, alarm = link != Link.ONLINE)
        } }
    }
}
