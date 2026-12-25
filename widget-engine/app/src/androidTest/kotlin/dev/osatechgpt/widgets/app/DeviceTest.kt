package dev.osatechgpt.widgets.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.security.keystore.UserNotAuthenticatedException
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import android.view.ViewGroup
import android.app.Activity
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.compose
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.osatechgpt.widgets.*
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.IOException

/** On a real Android: Room, the Keystore, and the widgets as the launcher gets them. The runtimes here are made up; LiveTest in core has the real ones. */
@RunWith(AndroidJUnit4::class)
class DeviceTest {
    private val context = ApplicationProvider.getApplicationContext<Context>(); private val app get() = OsaApp.of(context)
    private var halted = false; private var offline = false; private val states = mutableMapOf("m-1" to "CREATED", "m-2" to "COMPLETED")
    private fun mission(id: String) = """{"state":"${states[id]}","mission":{"mission_id":"$id","project_id":"osa","objective":"Testowa misja $id"},"team":{"agents":[{"agent_id":"planner","role":"planner"}]},"timeline":[]}"""
    private val http = Http { method, url, _, _ -> if (offline) throw IOException("down"); val path = "/" + url.substringAfter("://").substringAfter("/")
        when { path == "/missions" -> HttpReply(200, states.keys.joinToString(",", "[", "]") { mission(it) }); path.endsWith("/cancel") -> { val id = path.split("/")[2]; states[id] = "CANCELLED"; HttpReply(200, mission(id)) }
            path.endsWith("/stop") && method == "POST" -> { halted = true; HttpReply(200, "{}") }; else -> HttpReply(200, """{"halted":$halted,"epoch":1}""") } }
    private fun shot(name: String, b: Bitmap) = File(context.getExternalFilesDir(null), "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    private fun words(v: View): String = when (v) { is TextView -> v.text.toString() + "\n"; is ViewGroup -> (0 until v.childCount).joinToString("") { words(v.getChildAt(it)) }; else -> "" }

    @Test fun engineOnRoom() {
        val room = Room.inMemoryDatabaseBuilder(context, OsaDatabase::class.java).build(); val db = RoomSql(room); val e = Engine(db, http, { "t" }, null)
        e.connect("osa", RuntimeConfig(dev.osatechgpt.widgets.Runtime.OSA_PROOF, "https://a.example", "s", "osa")); e.connect("osa", RuntimeConfig(dev.osatechgpt.widgets.Runtime.NEUROSA, "https://b.example", "s", "osa")); e.place("z", "osa", "zero", Theme.TOKYO); e.place("y", "osa", "yard", Theme.TOKYO)
        e.refresh("osa"); assertEquals(2, e.missions("osa").size); assertEquals(1, e.agents("osa").size); e.recordCost("osa", "1", null, "EUR", "test"); e.recordCost("osa", "1", null, "EUR", "test"); assertEquals(1, e.costs("osa")[0].unknownEntries)
        val a = (e.dispatch("y", "cancel_mission", mapOf("mission_id" to "m-1")) as Outcome.NeedsHuman).approval; assertEquals(listOf(a.id), e.pending("osa").map { it.id }); assertEquals(a.args, e.pending("osa")[0].args); assertTrue(e.reject("osa", a.id)); assertFalse(e.reject("osa", a.id))
        offline = true; e.dispatch("z", "stop"); assertFalse(e.fullyStopped("osa")); assertEquals("CREATED", states["m-1"]); offline = false; e.sync(); assertTrue(e.stops("osa").toString(), e.fullyStopped("osa")); assertEquals("CANCELLED", states["m-1"]); assertTrue(e.bus.log("osa").any { it.type == "STOP_CONFIRMED" })
        assertThrows(IllegalStateException::class.java) { db.tx { db.exec("DELETE FROM missions"); error("x") } }; assertEquals("rolled back", 2, db.query("SELECT * FROM missions").size); room.close()
    }
    /** Needs a screen lock: the workflow sets a PIN first. */
    @Test fun gate0KeyDoesNotSignWithoutThePerson() { assertTrue("no screen lock", Gate0.ready(context)); val s = Gate0.signer(); s.update("x".toByteArray())
        try { s.sign(); fail("signed without the person") } catch (e: Exception) { assertTrue(e.toString(), generateSequence<Throwable>(e) { it.cause }.any { it is UserNotAuthenticatedException || it is android.security.KeyStoreException }) }
        assertFalse(Gate0.key.verify("x", ByteArray(70))) }
    @Test fun secretsAreEncryptedAndBoundToTheirName() { val s = KeystoreSecrets(context); s.write("a", "tajne-haslo-123"); assertEquals("tajne-haslo-123", s.read("a")); val p = context.getSharedPreferences("secrets", 0); assertFalse("tajne" in p.getString("a", "")!!); p.edit().putString("b", p.getString("a", "")).commit(); assertNull(s.read("b")); assertNull(s.read("none")) }
    @Test fun widgetsAsTheLauncherGetsThem() {
        for ((name, w) in listOf("yard" to YardWidget(), "zero" to ZeroWidget(), "cash" to CashWidget())) for ((size, wd, hd) in listOf(Triple("4x3", 360, 290), Triple("2x2", 170, 180))) {
            val remote = runBlocking { w.compose(context, size = DpSize(wd.dp, hd.dp)) }; val d = context.resources.displayMetrics.density; val px = (wd * d).toInt(); val py = (hd * d).toInt(); lateinit var host: FrameLayout
            ActivityScenario.launch(MainActivity::class.java).use { sc ->
                sc.onActivity { a: Activity -> host = FrameLayout(a); a.setContentView(host, ViewGroup.LayoutParams(px, py)); host.addView(remote.apply(a, host)) }; InstrumentationRegistry.getInstrumentation().waitForIdleSync(); Thread.sleep(1500)
                sc.onActivity { val b = Bitmap.createBitmap(px, py, Bitmap.Config.ARGB_8888); host.draw(Canvas(b)); shot("widget-$name-$size", b); val t = words(host); println("$name $size: $t")
                    assertTrue(t, "Widok z" in t); if (name != "zero") assertTrue(t, "UNKNOWN" in t); if (name == "zero") assertTrue(t, "STOP" in t); assertFalse(t, "ONLINE" in t) } }
        }
    }
    @Test fun appOpens() { ActivityScenario.launch(MainActivity::class.java).use { Thread.sleep(4000); shot("app", InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()) } }
}
