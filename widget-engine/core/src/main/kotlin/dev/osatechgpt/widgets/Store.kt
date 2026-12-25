package dev.osatechgpt.widgets

/** The door to SQLite. On Android it opens on Room's database, in the tests on JDBC: the SQL is the same. */
interface SqlDb {
    fun exec(sql: String, vararg args: Any?): Int
    fun query(sql: String, vararg args: Any?): List<Map<String, Any?>>
    /** All or nothing, and one at a time. */
    fun <T> tx(block: () -> T): T
}

object Schema {
    const val VERSION = 1
    val tables = listOf(
        "CREATE TABLE IF NOT EXISTS runtimes(project TEXT NOT NULL, kind TEXT NOT NULL, base_url TEXT NOT NULL, secret_ref TEXT, remote_project TEXT, PRIMARY KEY(project, kind))",
        "CREATE TABLE IF NOT EXISTS instances(id TEXT PRIMARY KEY NOT NULL, project TEXT NOT NULL, widget TEXT NOT NULL, theme TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS health(project TEXT NOT NULL, kind TEXT NOT NULL, last_ok INTEGER, last_try INTEGER, failure TEXT, detail TEXT NOT NULL, PRIMARY KEY(project, kind))",
        "CREATE TABLE IF NOT EXISTS missions(project TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, state TEXT NOT NULL, changed_at INTEGER, observed_at INTEGER NOT NULL, PRIMARY KEY(project, kind, id))",
        "CREATE TABLE IF NOT EXISTS agents(project TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, role TEXT NOT NULL, observed_at INTEGER NOT NULL, PRIMARY KEY(project, kind, id))",
        "CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT, project TEXT NOT NULL, instance TEXT, type TEXT NOT NULL, detail TEXT NOT NULL, at INTEGER NOT NULL)",
        "CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY NOT NULL, project TEXT NOT NULL, instance TEXT NOT NULL, action TEXT NOT NULL, args TEXT NOT NULL, digest TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, status TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY NOT NULL, project TEXT NOT NULL, instance TEXT NOT NULL, action TEXT NOT NULL, args TEXT NOT NULL, created INTEGER NOT NULL, tries INTEGER NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL)",
        "CREATE TABLE IF NOT EXISTS latches(project TEXT PRIMARY KEY NOT NULL, stop_id TEXT NOT NULL, at INTEGER NOT NULL)",
        "CREATE TABLE IF NOT EXISTS stops(stop_id TEXT NOT NULL, project TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, requested INTEGER NOT NULL, answered INTEGER, PRIMARY KEY(stop_id, project, kind))",
        "CREATE TABLE IF NOT EXISTS costs(id TEXT NOT NULL, project TEXT NOT NULL, micros INTEGER, currency TEXT NOT NULL, source TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(project, id))",
        "CREATE TABLE IF NOT EXISTS limits(project TEXT NOT NULL, currency TEXT NOT NULL, micros INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(project, currency))",
    )
    fun create(db: SqlDb) = db.tx { tables.forEach { db.exec(it) } }
}
internal fun Map<String, Any?>.s(k: String) = this[k] as String
internal fun Map<String, Any?>.sn(k: String) = this[k] as String?
internal fun Map<String, Any?>.l(k: String) = (this[k] as Number).toLong()
internal fun Map<String, Any?>.ln(k: String) = (this[k] as Number?)?.toLong()
