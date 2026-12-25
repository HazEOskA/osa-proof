package dev.osatechgpt.widgets.app

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.*
import androidx.glance.action.*
import androidx.glance.appwidget.*
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.layout.*
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.*
import androidx.glance.unit.ColorProvider
import dev.osatechgpt.widgets.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import java.text.DateFormat
import java.util.Date

fun color(rgb: Int) = Color(0xFF000000L or rgb.toLong())
private fun paint(rgb: Int) = ColorProvider(color(rgb))
fun clock(at: Long?): String = at?.let { val f = if (System.currentTimeMillis() - it < 20 * 3_600_000) DateFormat.getTimeInstance(DateFormat.SHORT) else DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT); f.format(Date(it)) } ?: "brak odczytu"

/** What a widget shows, read from the engine at one moment. */
data class Shown(val view: WidgetView, val theme: Theme, val at: Long, val armed: Boolean, val latched: Boolean)

sealed class OsaWidget(val kind: String, private val art: Int) : GlanceAppWidget() {
    override val sizeMode = SizeMode.Exact
    private fun read(app: OsaApp, appWidgetId: Int): Shown {
        val id = "w$appWidgetId"
        val i = try { app.engine.instance(id) } catch (e: EngineError) { app.engine.place(id, OsaApp.PROJECT, kind, Theme.GRAFFITI) }
        return Shown(app.views.of(id), i.theme, System.currentTimeMillis(), Arm.isOn(app, id), app.engine.latched(i.project) != null)
    }
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val app = OsaApp.of(context); val n = GlanceAppWidgetManager(context).getAppWidgetId(id); val first = withContext(Dispatchers.IO) { read(app, n) }
        provideContent {
            // A session of Glance outlives one drawing: without this it would go on showing what it read first.
            val change by app.changes.collectAsState()
            var shown by remember { mutableStateOf(first) }; LaunchedEffect(change) { shown = withContext(Dispatchers.IO) { read(app, n) } }
            Frame(context, shown, "w$n")
        }
    }
    @Composable private fun Frame(context: Context, s: Shown, id: String) {
        val p = s.view.palette; val graffiti = s.theme == Theme.GRAFFITI; val open = actionStartActivity(Intent(context, MainActivity::class.java))
        Box(GlanceModifier.fillMaxSize().background(paint(p.ground)).cornerRadius(24.dp)) {
            if (graffiti) Image(ImageProvider(R.drawable.bg_graffiti), null, GlanceModifier.fillMaxSize(), contentScale = ContentScale.Crop)
            Column(GlanceModifier.fillMaxSize().padding(12.dp)) {
                Row(GlanceModifier.fillMaxWidth().height(44.dp).clickable(open), verticalAlignment = Alignment.CenterVertically) {
                    if (graffiti) Row(GlanceModifier.defaultWeight()) { Image(ImageProvider(art), s.view.title, GlanceModifier.height(40.dp), contentScale = ContentScale.Fit) }
                    else Text(s.view.title, GlanceModifier.defaultWeight(), TextStyle(paint(p.accent), 20.sp, FontWeight.Bold), 1)
                    Box(GlanceModifier.size(44.dp).clickable(actionRunCallback<RefreshTap>()).semantics { contentDescription = "Odśwież" }, contentAlignment = Alignment.Center) { Text("↻", style = TextStyle(paint(p.ink), 22.sp, FontWeight.Bold)) }
                }
                if (kind == "zero" && !s.latched) Box(GlanceModifier.fillMaxWidth().height(48.dp).background(paint(p.alarm)).cornerRadius(14.dp).clickable(actionRunCallback<StopTap>(actionParametersOf(StopTap.ID to id))), contentAlignment = Alignment.Center) {
                    Text(if (s.armed) "DOTKNIJ ZNÓW: STOP WSZYSTKO" else "0 · STOP", style = TextStyle(paint(0x190B2E), if (s.armed) 15.sp else 18.sp, FontWeight.Bold), maxLines = 1) }
                LazyColumn(GlanceModifier.fillMaxWidth().defaultWeight().padding(top = 6.dp)) { items(s.view.lines.take(60)) { l -> Column(GlanceModifier.fillMaxWidth()) { Card(l, p, l.url?.let { actionStartActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(it))) } ?: open); Spacer(GlanceModifier.height(6.dp)) } } }
                Text("Widok z ${clock(s.at)}", GlanceModifier.background(paint(p.ground)).padding(horizontal = 6.dp).cornerRadius(6.dp), TextStyle(paint(p.soft), 11.sp), 1)
            }
        }
    }
    @Composable private fun Card(l: Line, p: Palette, tap: androidx.glance.action.Action) = Column(GlanceModifier.fillMaxWidth().background(paint(p.card)).cornerRadius(12.dp).padding(horizontal = 10.dp, vertical = 7.dp).clickable(tap)) {
        Text(l.label, style = TextStyle(paint(if (l.alarm) p.alarm else p.accent), 13.sp, FontWeight.Bold), maxLines = 1)
        Text(l.text, style = TextStyle(paint(p.ink), 14.sp), maxLines = 3)
        Text("${l.source} · ${clock(l.at)}", style = TextStyle(paint(p.soft), 11.sp), maxLines = 1)
    }
}
class YardWidget : OsaWidget("yard", R.drawable.title_yard)
class ZeroWidget : OsaWidget("zero", R.drawable.title_zero)
class CashWidget : OsaWidget("cash_guard", R.drawable.title_cash)

abstract class OsaReceiver(override val glanceAppWidget: OsaWidget) : GlanceAppWidgetReceiver() {
    override fun onDeleted(context: Context, appWidgetIds: IntArray) { super.onDeleted(context, appWidgetIds); val app = OsaApp.of(context); runBlocking(Dispatchers.IO) { appWidgetIds.forEach { app.engine.remove("w$it") } } }
}
class YardReceiver : OsaReceiver(YardWidget())
class ZeroReceiver : OsaReceiver(ZeroWidget())
class CashReceiver : OsaReceiver(CashWidget())

/** STOP cancels work for good, so a touch in a pocket must not be enough: the second tap within 10 seconds counts. */
object Arm {
    private const val FOR = 10_000L
    private fun prefs(c: Context) = c.getSharedPreferences("arm", Context.MODE_PRIVATE)
    fun isOn(c: Context, id: String, now: Long = System.currentTimeMillis()) = now - prefs(c).getLong(id, 0) in 0..FOR
    fun set(c: Context, id: String) { prefs(c).edit().putLong(id, System.currentTimeMillis()).commit() }
    fun clear(c: Context, id: String) { prefs(c).edit().remove(id).commit() }
}
class StopTap : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val app = OsaApp.of(context); val id = parameters[ID] ?: return
        if (!Arm.isOn(app, id)) { Arm.set(app, id); app.changed(); app.later(10_100) { app.changed() }; return }
        Arm.clear(app, id); withContext(Dispatchers.IO) { app.engine.dispatch(id, "stop", send = false) }; SyncWorker.now(app, stop = true); app.changed()
    }
    companion object { val ID = ActionParameters.Key<String>("id") }
}
class RefreshTap : ActionCallback { override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) = SyncWorker.now(context) }
