package dev.osatechgpt.widgets.app

import android.database.Cursor
import androidx.room.*
import androidx.sqlite.db.SupportSQLiteDatabase
import dev.osatechgpt.widgets.SqlDb

// The tables of core/Store.kt as Room knows them: the same names, types and order of columns.
@Entity(tableName = "runtimes", primaryKeys = ["project", "kind"]) data class RuntimeRow(val project: String, val kind: String, val base_url: String, val secret_ref: String?, val remote_project: String?)
@Entity(tableName = "instances") data class InstanceRow(@PrimaryKey val id: String, val project: String, val widget: String, val theme: String)
@Entity(tableName = "health", primaryKeys = ["project", "kind"]) data class HealthRow(val project: String, val kind: String, val last_ok: Long?, val last_try: Long?, val failure: String?, val detail: String)
@Entity(tableName = "missions", primaryKeys = ["project", "kind", "id"]) data class MissionRow(val project: String, val kind: String, val id: String, val title: String, val state: String, val changed_at: Long?, val observed_at: Long)
@Entity(tableName = "agents", primaryKeys = ["project", "kind", "id"]) data class AgentRow(val project: String, val kind: String, val id: String, val role: String, val observed_at: Long)
@Entity(tableName = "events") data class EventRow(@PrimaryKey(autoGenerate = true) val seq: Long, val project: String, val instance: String?, val type: String, val detail: String, val at: Long)
@Entity(tableName = "approvals") data class ApprovalRow(@PrimaryKey val id: String, val project: String, val instance: String, val action: String, val args: String, val digest: String, val created: Long, val expires: Long, val status: String)
@Entity(tableName = "outbox") data class OutboxRow(@PrimaryKey val id: String, val project: String, val instance: String, val action: String, val args: String, val created: Long, val tries: Long, val status: String, val detail: String)
@Entity(tableName = "latches") data class LatchRow(@PrimaryKey val project: String, val stop_id: String, val at: Long)
@Entity(tableName = "stops", primaryKeys = ["stop_id", "project", "kind"]) data class StopEntity(val stop_id: String, val project: String, val kind: String, val status: String, val detail: String, val requested: Long, val answered: Long?)
@Entity(tableName = "costs", primaryKeys = ["project", "id"]) data class CostRow(val id: String, val project: String, val micros: Long?, val currency: String, val source: String, val at: Long)
@Entity(tableName = "limits", primaryKeys = ["project", "currency"]) data class LimitRow(val project: String, val currency: String, val micros: Long, val at: Long)

@Database(entities = [RuntimeRow::class, InstanceRow::class, HealthRow::class, MissionRow::class, AgentRow::class, EventRow::class, ApprovalRow::class, OutboxRow::class, LatchRow::class, StopEntity::class, CostRow::class, LimitRow::class],
    version = 1, exportSchema = false)
abstract class OsaDatabase : RoomDatabase()

/** The engine's own SQL on Room's database. */
class RoomSql(private val room: OsaDatabase) : SqlDb {
    private val db: SupportSQLiteDatabase get() = room.openHelper.writableDatabase
    override fun exec(sql: String, vararg args: Any?): Int {
        if (sql.startsWith("CREATE")) { db.execSQL(sql); return 0 }
        return db.compileStatement(sql).use { s ->
            args.forEachIndexed { i, a -> when (a) { null -> s.bindNull(i + 1); is Long -> s.bindLong(i + 1, a); is Int -> s.bindLong(i + 1, a.toLong()); else -> s.bindString(i + 1, a as String) } }
            s.executeUpdateDelete()
        }
    }
    override fun query(sql: String, vararg args: Any?): List<Map<String, Any?>> = db.query(sql, args).use { c ->
        buildList { while (c.moveToNext()) add((0 until c.columnCount).associate { i -> c.getColumnName(i) to when (c.getType(i)) { Cursor.FIELD_TYPE_NULL -> null; Cursor.FIELD_TYPE_INTEGER -> c.getLong(i); else -> c.getString(i) } }) }
    }
    override fun <T> tx(block: () -> T): T { val d = db; d.beginTransaction(); try { return block().also { d.setTransactionSuccessful() } } finally { d.endTransaction() } }
}
