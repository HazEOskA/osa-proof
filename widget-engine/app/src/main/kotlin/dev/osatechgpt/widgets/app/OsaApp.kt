package dev.osatechgpt.widgets.app

import android.app.Application
import android.content.Context
import androidx.glance.appwidget.updateAll
import androidx.room.Room
import androidx.work.*
import dev.osatechgpt.widgets.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

class OsaApp : Application() {
    val secrets by lazy { KeystoreSecrets(this) }
    val engine by lazy { Engine(RoomSql(Room.databaseBuilder(this, OsaDatabase::class.java, "osa.db").build()), UrlHttp(), secrets, Gate0.key) }
    val views by lazy { Views(engine, System::currentTimeMillis) }
    /** Counts the changes. A widget on the screen and the app both read anew when it moves. */
    val changes = MutableStateFlow(0)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    /** Outside of the broadcast of a tap: a tap that waits would hold back the next one. */
    fun later(ms: Long, block: suspend () -> Unit) { scope.launch { delay(ms); block() } }
    override fun onCreate() {
        super.onCreate()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork("osa.sync", ExistingPeriodicWorkPolicy.KEEP, PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).build())
    }
    suspend fun changed() { changes.update { it + 1 }; YardWidget().updateAll(this); ZeroWidget().updateAll(this); CashWidget().updateAll(this) }
    companion object { const val PROJECT = "osa"; fun of(c: Context) = c.applicationContext as OsaApp }
}

/** STOP first, then what waited, then fresh readings. It also runs with no network, so that OFFLINE gets shown. */
class SyncWorker(c: Context, p: WorkerParameters) : CoroutineWorker(c, p) {
    override suspend fun doWork(): Result {
        val app = OsaApp.of(applicationContext); withContext(Dispatchers.IO) { app.engine.sync() }; app.changed()
        val waiting = withContext(Dispatchers.IO) { app.engine.stops(OsaApp.PROJECT).any { it.answered == null } }
        return if (waiting && inputData.getBoolean("stop", false)) Result.retry() else Result.success()
    }
    companion object {
        fun now(c: Context, stop: Boolean = false) { WorkManager.getInstance(c).enqueueUniqueWork(if (stop) "osa.stop" else "osa.now", ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<SyncWorker>()
            .setInputData(workDataOf("stop" to stop)).setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST).setBackoffCriteria(BackoffPolicy.LINEAR, 10, TimeUnit.SECONDS).build()) }
    }
}
