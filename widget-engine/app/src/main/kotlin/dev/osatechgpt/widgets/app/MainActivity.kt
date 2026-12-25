package dev.osatechgpt.widgets.app

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.lifecycle.lifecycleScope
import dev.osatechgpt.widgets.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val pal = Themes.palette(Theme.GRAFFITI)
private val INK = color(pal.ink); private val SOFT = color(pal.soft); private val LIME = color(pal.accent); private val PINK = color(pal.alarm); private val CARD = color(pal.card); private val GROUND = Color(0xFF170A2C); private val DARK = Color(0xFF190B2E)
private const val P = OsaApp.PROJECT

@Composable fun OsaTheme(content: @Composable () -> Unit) = MaterialTheme(darkColorScheme(primary = LIME, onPrimary = DARK, secondary = PINK, onSecondary = DARK, background = GROUND, surface = CARD, surfaceContainerHigh = CARD, onBackground = INK, onSurface = INK, onSurfaceVariant = SOFT, outline = SOFT, error = PINK), content = content)

private data class Screen(val latched: Long?, val full: Boolean, val stops: List<StopRow>, val pending: List<Approval>, val runtimes: Map<Runtime, Pair<RuntimeConfig, Health?>>, val missions: List<Observed<MissionSeen>>, val costs: List<Line>)

class MainActivity : ComponentActivity() {
    private val app by lazy { OsaApp.of(this) }
    private var message by mutableStateOf<String?>(null)
    private var busy by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { OsaTheme { Surface(color = GROUND) { val change by app.changes.collectAsState(); var s by remember { mutableStateOf<Screen?>(null) }; LaunchedEffect(change) { s = withContext(Dispatchers.IO) { load() } }; s?.let { Main(it) } } } }
    }
    override fun onResume() { super.onResume(); SyncWorker.now(this) }

    private fun load(): Screen { val e = app.engine
        // The app acts through instances of its own, under the same manifests as the widgets.
        for (w in listOf("yard", "zero", "cash_guard")) runCatching { e.instance("app-$w") }.onFailure { e.place("app-$w", P, w, Theme.GRAFFITI) }
        return Screen(e.latched(P), e.fullyStopped(P), e.stops(P), e.pending(P), e.runtimes(P).associate { it.kind to (it to e.health(P, it.kind)) }, e.missions(P), app.views.of("app-cash_guard").lines) }

    private fun work(block: () -> String?) = lifecycleScope.launch { busy = true; message = try { withContext(Dispatchers.IO) { block() } } catch (e: EngineError) { say(Outcome.Rejected(e.code, e.message.orEmpty())) } finally { busy = false }; app.changed() }
    private fun act(widget: String, action: String, vararg args: Pair<String, String>) { lifecycleScope.launch {
        val o = withContext(Dispatchers.IO) { app.engine.dispatch("app-$widget", action, args.toMap()) }
        if (o is Outcome.NeedsHuman) sign(o.approval) else message = say(o); app.changed() } }
    private fun sign(a: Approval) = Gate0.ask(this, title(a), a.digest) { signature, error -> if (signature == null) { message = error; lifecycleScope.launch { app.changed() } } else work { say(app.engine.approve(P, a.id, signature)) } }
    private fun title(a: Approval) = when (a.action) { "cancel_mission" -> "Anuluj misję ${a.args["mission_id"]}"; "run_mission" -> "Uruchom misję ${a.args["mission_id"]}"; "resume" -> "Zdejmij STOP i wznów"; "set_limit" -> "Limit ${Engine.money(a.args.getValue("micros").toLongOrNull() ?: 0)} ${a.args["currency"]} na miesiąc"; else -> a.action }
    private fun say(o: Outcome) = when (o) {
        is Outcome.Done -> "Zrobione: ${o.detail}"; is Outcome.Queued -> "Brak sieci. Wyślę, gdy wróci"; is Outcome.Unknown -> o.detail; is Outcome.NeedsHuman -> "Czeka na zgodę"
        is Outcome.Rejected -> when (o.code) { "COST_LIMIT_MISSING" -> "Najpierw ustaw limit kosztów"; "COST_LIMIT_REACHED" -> "Limit kosztów wykorzystany"; "STOPPED" -> "Działa STOP. Najpierw wznów"; "RUNTIME_NOT_CONNECTED" -> "Podłącz najpierw OSA Proof"
            "URL_NOT_ALLOWED", "URL_INVALID" -> "Adres musi zaczynać się od https:// (http tylko dla 127.0.0.1)"; "APPROVAL_NOT_PENDING" -> "Ta zgoda wygasła"; else -> "Odmowa: ${o.detail.ifEmpty { o.code }}" } }

    @Composable private fun Main(s: Screen) {
        var ask by remember { mutableStateOf(false) }
        LazyColumn(Modifier.fillMaxSize().safeDrawingPadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { Text("OSA Widgets", fontSize = 28.sp, fontWeight = FontWeight.Black, color = LIME) }
            message?.let { m -> item { Box(CARD, m, PINK) { TextButton({ message = null }) { Text("OK") } } } }
            if (busy) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
            if (s.pending.isNotEmpty()) { item { Head("Czeka na Twoją zgodę") }
                items(s.pending, key = { it.id }) { a -> Panel { Text(title(a), fontWeight = FontWeight.Bold); Small("Zlecono ${clock(a.created)}, wygasa ${clock(a.expires)}")
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Button({ sign(a) }) { Text("Zatwierdź") }; OutlinedButton({ work { app.engine.reject(P, a.id); "Odrzucone" } }) { Text("Odrzuć") } } } } }
            item { Head("Widgety na ekran") }
            items(listOf(Triple("yard", R.drawable.title_yard, YardReceiver::class.java), Triple("zero", R.drawable.title_zero, ZeroReceiver::class.java), Triple("cash_guard", R.drawable.title_cash, CashReceiver::class.java))) { (id, art, receiver) -> Panel {
                Image(painterResource(art), WidgetRegistry.get(id).title, Modifier.height(44.dp)); Small(WidgetRegistry.get(id).purpose)
                Button({ lifecycleScope.launch { if (!GlanceAppWidgetManager(this@MainActivity).requestPinGlanceAppWidget(receiver)) message = "Twój ekran główny nie przyjmuje widgetów z aplikacji. Przytrzymaj ekran główny i wybierz Widżety" } }, Modifier.fillMaxWidth()) { Text("Dodaj na ekran") } } }
            item { Small("Jeszcze niezbudowane: " + WidgetRegistry.manifests.filter { !it.implemented }.joinToString { "${it.title} (${it.phase})" }) }
            item { Head("Połączenia") }
            items(listOf(Runtime.OSA_PROOF, Runtime.NEUROSA, Runtime.APR), key = { it.name }) { k -> Connection(k, s.runtimes[k]) }
            item { Small("MCP Gate: UNKNOWN, kontrakt niepotwierdzony") }
            item { Head("CASH GUARD") }; items(s.costs) { l -> Panel { Text(l.label, color = if (l.alarm) PINK else LIME, fontWeight = FontWeight.Bold); Text(l.text); Small("${l.source} · ${clock(l.at)}") } }; item { Limit() }
            if (s.missions.isNotEmpty()) { item { Head("Misje") }; items(s.missions, key = { it.value.id }) { m -> Panel { Text(m.value.title.ifEmpty { m.value.id }, fontWeight = FontWeight.Bold); Small("${m.value.state} · ${m.source} · ${clock(m.observedAt)}")
                if (m.value.state in setOf("CREATED", "PLANNED")) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Button({ act("yard", "run_mission", "mission_id" to m.value.id) }) { Text("Uruchom") }; OutlinedButton({ act("yard", "cancel_mission", "mission_id" to m.value.id) }) { Text("Anuluj") } } } } }
            item { Head("Komenda 0") }
            item { Panel {
                if (s.latched == null) { Text("Zatrzymuje wszystkie podłączone runtime'y i anuluje otwarte misje. Anulowana misja nie wróci."); Button({ ask = true }, Modifier.fillMaxWidth().height(56.dp), colors = ButtonDefaults.buttonColors(PINK, DARK)) { Text("0 · STOP", fontSize = 18.sp, fontWeight = FontWeight.Black) } }
                else { Text(if (s.full) "Zatrzymane. Potwierdziły wszystkie runtime'y" else "STOP zlecony ${clock(s.latched)}. Nie wszystkie potwierdziły", color = if (s.full) LIME else PINK, fontWeight = FontWeight.Bold)
                    s.stops.forEach { Text("${it.kind.label}: ${it.status}"); Small("${it.detail} · ${clock(it.answered ?: it.requested)}") }; Button({ act("zero", "resume") }) { Text("Wznów (Gate 0)") } } } }
        }
        if (ask) AlertDialog({ ask = false }, title = { Text("Zatrzymać wszystko?") }, text = { Text("Otwarte misje zostaną anulowane na stałe.") },
            confirmButton = { Button({ ask = false; work { say(app.engine.dispatch("app-zero", "stop", send = false)).also { SyncWorker.now(this, stop = true) } } }, colors = ButtonDefaults.buttonColors(PINK, DARK)) { Text("STOP") } }, dismissButton = { TextButton({ ask = false }) { Text("Nie") } })
    }
    @Composable private fun Connection(k: Runtime, now: Pair<RuntimeConfig, Health?>?) {
        var open by remember { mutableStateOf(false) }; val link = Freshness.link(now?.second, System.currentTimeMillis())
        Panel { Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text(k.label, fontWeight = FontWeight.Bold); Text(if (now == null) "Niepodłączony" else link.name, color = if (link == Link.ONLINE) LIME else PINK)
                if (now != null) Small(listOf(now.second?.detail.orEmpty(), "ostatnia odpowiedź: ${clock(now.second?.lastOk)}").filter { it.isNotEmpty() }.joinToString(" · ")) }
                OutlinedButton({ open = !open }) { Text(if (open) "Zwiń" else if (now == null) "Podłącz" else "Zmień") } }
            if (open) { var url by remember { mutableStateOf(now?.first?.baseUrl.orEmpty()) }; var token by remember { mutableStateOf("") }; var remote by remember { mutableStateOf(now?.first?.remoteProject ?: "") }
                Field("Adres, np. https://…", url) { url = it }; if (k != Runtime.APR) { Field("Token (zostaje w telefonie)", token, true) { token = it }; Field(if (k == Runtime.NEUROSA) "Projekt NeurOSA" else "Projekt (puste: wszystkie)", remote) { remote = it } }
                Button({ open = false; val ref = "$P/${k.name}"; val same = now?.first?.baseUrl == url.trim(); work {
                    val cfg = RuntimeConfig(k, url.trim(), if (token.isNotBlank() || (same && now?.first?.secretRef != null)) ref else null, remote.trim().ifEmpty { null })
                    if (token.isNotBlank()) app.secrets.write(ref, token.trim()); app.engine.connect(P, cfg); app.engine.refresh(P)
                    app.engine.health(P, k).let { h -> "${k.label}: ${Freshness.link(h, System.currentTimeMillis())}" + (h?.detail?.takeIf { it.isNotEmpty() }?.let { " · $it" } ?: "") } } }, Modifier.fillMaxWidth(), enabled = url.isNotBlank()) { Text("Połącz i sprawdź") } } }
    }
    @Composable private fun Limit() { var amount by remember { mutableStateOf("") }; val micros = amount.trim().replace(',', '.').toBigDecimalOrNull()?.movePointRight(6)?.toBigInteger()?.takeIf { it.signum() >= 0 }
        Panel { Field("Miesięczny limit w EUR", amount, number = true) { amount = it }; Button({ act("cash_guard", "set_limit", "currency" to "EUR", "micros" to micros.toString()) }, Modifier.fillMaxWidth(), enabled = micros != null) { Text("Ustaw limit (Gate 0)") } } }
}

@Composable private fun Head(t: String) = Text(t, fontSize = 20.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
@Composable private fun Small(t: String) = Text(t, fontSize = 13.sp, color = SOFT)
@Composable private fun Panel(content: @Composable ColumnScope.() -> Unit) = Card(Modifier.fillMaxWidth(), RoundedCornerShape(16.dp), CardDefaults.cardColors(CARD, INK)) { Column(Modifier.padding(14.dp), Arrangement.spacedBy(8.dp), content = content) }
@Composable private fun Box(ground: Color, text: String, rim: Color, end: @Composable () -> Unit) = Card(Modifier.fillMaxWidth(), RoundedCornerShape(16.dp), CardDefaults.cardColors(ground, INK), border = BorderStroke(2.dp, rim)) { Row(Modifier.padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) { Text(text, Modifier.weight(1f).padding(vertical = 10.dp)); end() } }
@Composable private fun Field(label: String, value: String, secret: Boolean = false, number: Boolean = false, set: (String) -> Unit) = OutlinedTextField(value, set, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true,
    visualTransformation = if (secret) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None, keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, keyboardType = if (secret) KeyboardType.Password else if (number) KeyboardType.Decimal else KeyboardType.Uri))

/** The look of one widget: touch and hold it on the Home screen, then Settings. */
class ConfigActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val n = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID); val result = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, n); setResult(RESULT_CANCELED, result)
        val app = OsaApp.of(this); val provider = AppWidgetManager.getInstance(this).getAppWidgetInfo(n)?.provider
        val kind = when (provider?.className) { YardReceiver::class.java.name -> "yard"; ZeroReceiver::class.java.name -> "zero"; CashReceiver::class.java.name -> "cash_guard"; else -> return finish() }
        setContent { OsaTheme { Surface(Modifier.fillMaxSize(), color = GROUND) { Column(Modifier.safeDrawingPadding().padding(16.dp), Arrangement.spacedBy(12.dp)) {
            Head("Wygląd widgetu"); Column(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) { for (t in Theme.entries) { val p = Themes.palette(t)
                Button({ lifecycleScope.launch { withContext(Dispatchers.IO) { try { app.engine.restyle("w$n", t) } catch (e: EngineError) { app.engine.place("w$n", OsaApp.PROJECT, kind, t) } }; app.changed(); setResult(RESULT_OK, result); finish() } },
                    Modifier.width(280.dp).height(56.dp), shape = RoundedCornerShape(16.dp), colors = ButtonDefaults.buttonColors(color(p.card), color(p.accent)), border = BorderStroke(2.dp, color(p.accent))) { Text(t.name.lowercase().replaceFirstChar { it.uppercase() }, fontWeight = FontWeight.Bold) } } } } } } }
    }
}
