package dev.osatechgpt.widgets.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.security.keystore.UserNotAuthenticatedException
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import android.view.ViewGroup
import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetHostView
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.os.Bundle
import android.util.SizeF
import android.view.Gravity
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.osatechgpt.widgets.*
import org.junit.Assert.*
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import java.io.File
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread

/** On a real Android: Room, the Keystore, and the widgets as the launcher gets them. The runtimes here are made up; LiveTest in core has the real ones. */
@RunWith(AndroidJUnit4::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class DeviceTest {
    private val context = ApplicationProvider.getApplicationContext<Context>(); private val app get() = OsaApp.of(context)
    private var halted = false; private var offline = false; private val states = mutableMapOf("m-1" to "CREATED", "m-2" to "COMPLETED")
    private fun mission(id: String) = """{"state":"${states[id]}","mission":{"mission_id":"$id","project_id":"osa","objective":"Testowa misja $id"},"team":{"agents":[{"agent_id":"planner","role":"planner"}]},"timeline":[]}"""
    private val http = Http { method, url, _, _ -> if (offline) throw IOException("down"); val path = "/" + url.substringAfter("://").substringAfter("/")
        when { path == "/missions" -> HttpReply(200, states.keys.joinToString(",", "[", "]") { mission(it) }); path.endsWith("/cancel") -> { val id = path.split("/")[2]; states[id] = "CANCELLED"; HttpReply(200, mission(id)) }
            path.endsWith("/stop") && method == "POST" -> { halted = true; HttpReply(200, "{}") }; else -> HttpReply(200, """{"halted":$halted,"epoch":1}""") } }
    private fun shot(name: String, b: Bitmap) = File(context.getExternalFilesDir(null), "$name.jpg").outputStream().use { val soft = b.copy(Bitmap.Config.ARGB_8888, false); Bitmap.createScaledBitmap(soft, soft.width / 2, soft.height / 2, true).compress(Bitmap.CompressFormat.JPEG, 80, it) }
    private fun words(v: View): String = when (v) { is TextView -> v.text.toString() + "\n"; is ViewGroup -> (0 until v.childCount).joinToString("") { words(v.getChildAt(it)) }; else -> "" }

    @Test fun a_engineOnRoom() {
        val room = Room.inMemoryDatabaseBuilder(context, OsaDatabase::class.java).build(); val db = RoomSql(room); val e = Engine(db, http, { "t" }, null)
        e.connect("osa", RuntimeConfig(dev.osatechgpt.widgets.Runtime.OSA_PROOF, "https://a.example", "s", "osa")); e.connect("osa", RuntimeConfig(dev.osatechgpt.widgets.Runtime.NEUROSA, "https://b.example", "s", "osa")); e.place("z", "osa", "zero", Theme.TOKYO); e.place("y", "osa", "yard", Theme.TOKYO)
        e.refresh("osa"); assertEquals(2, e.missions("osa").size); assertEquals(1, e.agents("osa").size); e.recordCost("osa", "1", null, "EUR", "test"); e.recordCost("osa", "1", null, "EUR", "test"); assertEquals(1, e.costs("osa")[0].unknownEntries)
        val a = (e.dispatch("y", "cancel_mission", mapOf("mission_id" to "m-1")) as Outcome.NeedsHuman).approval; assertEquals(listOf(a.id), e.pending("osa").map { it.id }); assertEquals(a.args, e.pending("osa")[0].args); assertTrue(e.reject("osa", a.id)); assertFalse(e.reject("osa", a.id))
        offline = true; e.dispatch("z", "stop"); assertFalse(e.fullyStopped("osa")); assertEquals("CREATED", states["m-1"]); offline = false; e.sync(); assertTrue(e.stops("osa").toString(), e.fullyStopped("osa")); assertEquals("CANCELLED", states["m-1"]); assertTrue(e.bus.log("osa").any { it.type == "STOP_CONFIRMED" })
        assertThrows(IllegalStateException::class.java) { db.tx { db.exec("DELETE FROM missions"); error("x") } }; assertEquals("rolled back", 2, db.query("SELECT * FROM missions").size); room.close()
    }
    /** Needs a screen lock: the workflow sets a PIN first. */
    @Test fun a_gate0KeyDoesNotSignWithoutThePerson() { assertTrue("no screen lock", Gate0.ready(context)); val s = Gate0.signer(); s.update("x".toByteArray())
        try { s.sign(); fail("signed without the person") } catch (e: Exception) { assertTrue(e.toString(), generateSequence<Throwable>(e) { it.cause }.any { it is UserNotAuthenticatedException || it is android.security.KeyStoreException }) }
        assertFalse(Gate0.key.verify("x", ByteArray(70))) }
    @Test fun a_secretsAreEncryptedAndBoundToTheirName() { val s = KeystoreSecrets(context); s.write("a", "tajne-haslo-123"); assertEquals("tajne-haslo-123", s.read("a")); val p = context.getSharedPreferences("secrets", 0); assertFalse("tajne" in p.getString("a", "")!!); p.edit().putString("b", p.getString("a", "")).commit(); assertNull(s.read("b")); assertNull(s.read("none")) }
    /** A widget, bound to a real host as a launcher does it, and updated by its own receiver. */
    private fun <T> bound(receiver: Class<*>, wd: Int, hd: Int, block: (ActivityScenario<MainActivity>, AppWidgetHostView) -> T): T {
        val d = context.resources.displayMetrics.density; val host = AppWidgetHost(context, 77); val n = host.allocateAppWidgetId(); val m = AppWidgetManager.getInstance(context)
        val options = Bundle().apply { putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, wd); putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, wd); putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, hd); putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, hd); putParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, arrayListOf(SizeF(wd.toFloat(), hd.toFloat()))) }
        assertTrue("no right to bind", m.bindAppWidgetIdIfAllowed(n, ComponentName(context, receiver), options))
        try { return ActivityScenario.launch(MainActivity::class.java).use { sc -> lateinit var v: AppWidgetHostView
            sc.onActivity { a -> v = host.createView(context, n, m.getAppWidgetInfo(n)); v.setPadding(0, 0, 0, 0); val f = FrameLayout(a); f.addView(v, FrameLayout.LayoutParams((wd * d).toInt(), (hd * d).toInt(), Gravity.CENTER)); a.setContentView(f); host.startListening() }
            block(sc, v) } } finally { host.deleteAppWidgetId(n); host.stopListening() }
    }
    private fun until(sc: ActivityScenario<MainActivity>, v: AppWidgetHostView, what: String, ok: (String) -> Boolean): String { var t = ""; repeat(60) { sc.onActivity { t = words(v) }; if (ok(t)) return t; Thread.sleep(500) }; sc.onActivity { shot("failed", v) }; throw AssertionError("$what not shown in 30 s: $t") }
    private fun tap(v: View, text: String): Boolean = when { v is TextView && text in v.text -> { var p: View? = v; while (p != null && !p.hasOnClickListeners()) p = p.parent as? View; p?.performClick() ?: false }; v is ViewGroup -> (0 until v.childCount).any { tap(v.getChildAt(it), text) }; else -> false }
    private val all = listOf("yard" to YardReceiver::class.java, "zero" to ZeroReceiver::class.java, "cash" to CashReceiver::class.java)

    @Test fun b1_nothingConnectedIsUnknown() { for ((name, r) in all) bound(r, 360, 290) { sc, v ->
        val t = until(sc, v, name) { "Widok z" in it && (if (name == "zero") "Nie zlecono" else "UNKNOWN") in it }; assertFalse(t, "ONLINE" in t); Thread.sleep(800); sc.onActivity { shot("empty-$name", v) } } }
    @Test fun b2_appOpens() { ActivityScenario.launch(MainActivity::class.java).use { Thread.sleep(4000); shot("app", InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()) } }

    /** A runtime on the phone's own loopback, over real sockets and the app's network rules. */
    private fun serve(): Int { val s = ServerSocket(0, 20, InetAddress.getByName("127.0.0.1")); thread(isDaemon = true) { while (true) s.accept().use { c -> runCatching { val r = c.getInputStream().bufferedReader(); val first = r.readLine().split(" "); var n = 0; while (true) { val l = r.readLine(); if (l.isNullOrEmpty()) break; if (l.lowercase().startsWith("content-length:")) n = l.substringAfter(":").trim().toInt() }; repeat(n) { r.read() }
        val a = http.send(first[0], "http://x" + first[1], emptyMap(), null); val b = a.body.toByteArray(); c.getOutputStream().run { write("HTTP/1.1 ${a.status} OK\r\ncontent-type: application/json\r\ncontent-length: ${b.size}\r\nconnection: close\r\n\r\n".toByteArray()); write(b); flush() } } } }; return s.localPort }
    @Test fun c_connectedThenStopByTwoTaps() {
        val url = "http://127.0.0.1:${serve()}"; val e = app.engine; app.secrets.write("osa/t", "t")
        e.connect("osa", RuntimeConfig(dev.osatechgpt.widgets.Runtime.OSA_PROOF, url, "osa/t", "osa")); e.connect("osa", RuntimeConfig(dev.osatechgpt.widgets.Runtime.NEUROSA, url, "osa/t", "osa")); e.refresh("osa"); e.recordCost("osa", "x", 1_250_000, "EUR", "test")
        for ((name, r) in all) for ((size, w, h) in listOf(Triple("4x3", 360, 290), Triple("2x2", 170, 180))) bound(r, w, h) { sc, v -> val t = until(sc, v, name) { "Widok z" in it && (name != "yard" || "ONLINE" in it) && (name != "cash" || "1.25" in it) }; println("$name $size $t"); Thread.sleep(800); sc.onActivity { shot("live-$name-$size", v) } }
        bound(ZeroReceiver::class.java, 360, 290) { sc, v ->
            until(sc, v, "STOP") { "0 · STOP" in it }; sc.onActivity { assertTrue(tap(v, "0 · STOP")) }; until(sc, v, "second question") { "DOTKNIJ ZNÓW" in it }; assertNull("one tap must not stop", e.latched("osa"))
            sc.onActivity { shot("armed-zero", v); assertTrue(tap(v, "DOTKNIJ ZNÓW")) }; until(sc, v, "latch") { "STOP" in it && "Nie zlecono" !in it && "DOTKNIJ" !in it }; assertNotNull(e.latched("osa"))
            val t = until(sc, v, "confirmation by the runtimes") { "potwierdziły wszystkie" in it }; assertTrue(t, e.fullyStopped("osa")); assertTrue(halted); assertEquals("CANCELLED", states["m-1"]); Thread.sleep(800); sc.onActivity { shot("stopped-zero", v) } }
    }
    private fun shot(name: String, v: View) { val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888); v.draw(Canvas(b)); shot(name, b) }
}
