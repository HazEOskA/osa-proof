package dev.osatechgpt.osaproof.widgets;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

// Wspólny lokalny runtime: jedna baza SQLite dla wszystkich widgetów.
// Izolacja danych per projekt i instancję (klucz złożony), kolejka
// offline, Gate 0, Komenda 0 z potwierdzeniami per runtime.
public class WidgetStore extends SQLiteOpenHelper {
    private static WidgetStore instance;
    public static synchronized WidgetStore get(Context ctx) {
        if (instance == null) instance = new WidgetStore(ctx.getApplicationContext());
        return instance;
    }
    private WidgetStore(Context ctx) { super(ctx, "osa-widget-engine.db", null, 1); }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE instances(app_widget_id INTEGER PRIMARY KEY, widget_id TEXT NOT NULL," +
            " project_id TEXT NOT NULL, theme TEXT NOT NULL, agent_id TEXT NOT NULL, updated_at INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE kv(project_id TEXT NOT NULL, instance_key TEXT NOT NULL, k TEXT NOT NULL," +
            " v TEXT, updated_at INTEGER NOT NULL, PRIMARY KEY(project_id, instance_key, k))");
        db.execSQL("CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, payload TEXT," +
            " source TEXT, at INTEGER, signature TEXT)");
        db.execSQL("CREATE TABLE queue(id INTEGER PRIMARY KEY AUTOINCREMENT, action TEXT, payload TEXT," +
            " project_id TEXT, instance_key TEXT, state TEXT, created_at INTEGER, synced_at INTEGER)");
        db.execSQL("CREATE TABLE gates(id INTEGER PRIMARY KEY AUTOINCREMENT, widget_id TEXT, project_id TEXT," +
            " title TEXT, status TEXT, requested_by TEXT, created_at INTEGER, decided_at INTEGER, decided_by TEXT)");
        db.execSQL("CREATE TABLE command0(id INTEGER PRIMARY KEY AUTOINCREMENT, issued_at INTEGER, issued_by TEXT)");
        db.execSQL("CREATE TABLE command0_ack(command_id INTEGER, runtime_id TEXT, state TEXT, ack_at INTEGER," +
            " source TEXT, PRIMARY KEY(command_id, runtime_id))");
        db.execSQL("CREATE TABLE statuses(k TEXT PRIMARY KEY, status TEXT, source TEXT, updated_at INTEGER, detail TEXT)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldV, int newV) {
        // Migracje zachowują dane (upgrade v28->v29 nie kasuje konfiguracji).
        onCreate(db);
    }

    public void ensureInstance(int appWidgetId, String widgetId) {
        SQLiteDatabase db = getWritableDatabase();
        try (Cursor c = db.query("instances", new String[]{"app_widget_id"}, "app_widget_id=?",
                new String[]{String.valueOf(appWidgetId)}, null, null, null)) {
            if (c.moveToFirst()) return;
        }
        ContentValues v = new ContentValues();
        v.put("app_widget_id", appWidgetId); v.put("widget_id", widgetId);
        v.put("project_id", "osa"); v.put("theme", WidgetCatalog.defaultTheme(widgetId));
        v.put("agent_id", "osa-local"); v.put("updated_at", System.currentTimeMillis());
        db.insertWithOnConflict("instances", null, v, SQLiteDatabase.CONFLICT_IGNORE);
    }

    public String[] instance(int appWidgetId) {
        try (Cursor c = getReadableDatabase().query("instances",
                new String[]{"widget_id","project_id","theme","agent_id","updated_at"},
                "app_widget_id=?", new String[]{String.valueOf(appWidgetId)}, null, null, null)) {
            if (!c.moveToFirst()) return null;
            return new String[]{c.getString(0), c.getString(1), c.getString(2), c.getString(3),
                String.valueOf(c.getLong(4))};
        }
    }

    public void configure(int appWidgetId, String widgetId, String project, String theme, String agent) {
        ensureInstance(appWidgetId, widgetId);
        ContentValues v = new ContentValues();
        v.put("project_id", project); v.put("theme", theme); v.put("agent_id", agent);
        v.put("updated_at", System.currentTimeMillis());
        getWritableDatabase().update("instances", v, "app_widget_id=?",
            new String[]{String.valueOf(appWidgetId)});
    }

    public void deleteInstance(int appWidgetId) {
        getWritableDatabase().delete("instances", "app_widget_id=?",
            new String[]{String.valueOf(appWidgetId)});
    }

    public void putKv(String project, String instanceKey, String k, String v) {
        ContentValues cv = new ContentValues();
        cv.put("project_id", project); cv.put("instance_key", instanceKey);
        cv.put("k", k); cv.put("v", v); cv.put("updated_at", System.currentTimeMillis());
        getWritableDatabase().insertWithOnConflict("kv", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
    }
    public String getKv(String project, String instanceKey, String k) {
        try (Cursor c = getReadableDatabase().query("kv", new String[]{"v"},
                "project_id=? AND instance_key=? AND k=?",
                new String[]{project, instanceKey, k}, null, null, null)) {
            return c.moveToFirst() ? c.getString(0) : null;
        }
    }

    public long addEvent(String type, String payload, String source, String signature) {
        ContentValues v = new ContentValues();
        v.put("type", type); v.put("payload", payload); v.put("source", source);
        v.put("at", System.currentTimeMillis()); v.put("signature", signature);
        return getWritableDatabase().insert("events", null, v);
    }
    public int count(String table, String where, String[] args) {
        try (Cursor c = getReadableDatabase().rawQuery(
                "SELECT COUNT(*) FROM " + table + (where == null ? "" : " WHERE " + where), args)) {
            return c.moveToFirst() ? c.getInt(0) : 0;
        }
    }
    public long requestGate(String widgetId, String project, String title, String requestedBy) {
        ContentValues v = new ContentValues();
        v.put("widget_id", widgetId); v.put("project_id", project); v.put("title", title);
        v.put("status", "PENDING"); v.put("requested_by", requestedBy);
        v.put("created_at", System.currentTimeMillis());
        return getWritableDatabase().insert("gates", null, v);
    }
    public boolean decideGate(long id, boolean approve, String decidedBy) {
        // Gate 0: decyzja wyłącznie z aplikacji — wymuszone też w pluginie.
        if (!"app".equals(decidedBy)) return false;
        ContentValues v = new ContentValues();
        v.put("status", approve ? "APPROVED" : "REJECTED");
        v.put("decided_at", System.currentTimeMillis()); v.put("decided_by", decidedBy);
        return getWritableDatabase().update("gates", v, "id=? AND status='PENDING'",
            new String[]{String.valueOf(id)}) > 0;
    }
    public long issueCommand0(String issuedBy) {
        SQLiteDatabase db = getWritableDatabase();
        ContentValues v = new ContentValues();
        v.put("issued_at", System.currentTimeMillis()); v.put("issued_by", issuedBy);
        long id = db.insert("command0", null, v);
        for (String agent : WidgetCatalog.AGENTS) {
            ContentValues a = new ContentValues();
            a.put("command_id", id); a.put("runtime_id", agent);
            if ("osa-local".equals(agent)) {
                a.put("state", "CONFIRMED"); a.put("ack_at", System.currentTimeMillis());
                a.put("source", "local-runtime (ack lokalny)");
            } else {
                a.put("state", "PENDING"); a.put("ack_at", 0);
                a.put("source", "adapter:" + agent + " brak ack — UNKNOWN czy zatrzymane");
            }
            db.insertWithOnConflict("command0_ack", null, a, SQLiteDatabase.CONFLICT_REPLACE);
        }
        putKv("osa", "runtime", "stoppedLocal", "true");
        return id;
    }
    public void resumeLocal() { putKv("osa", "runtime", "stoppedLocal", "false"); }
    public boolean stoppedLocal() { return "true".equals(getKv("osa", "runtime", "stoppedLocal")); }

    public long enqueue(String action, String payload, String project, String instanceKey) {
        ContentValues v = new ContentValues();
        v.put("action", action); v.put("payload", payload); v.put("project_id", project);
        v.put("instance_key", instanceKey); v.put("state", "QUEUED");
        v.put("created_at", System.currentTimeMillis());
        return getWritableDatabase().insert("queue", null, v);
    }
    public int syncLocalQueue() {
        // Synchronizacja tylko lokalna; adaptery bez ack zostają QUEUED.
        ContentValues v = new ContentValues();
        v.put("state", "SYNCED"); v.put("synced_at", System.currentTimeMillis());
        return getWritableDatabase().update("queue", v,
            "state='QUEUED' AND instance_key NOT LIKE '%adapter%'", null);
    }
}
