package dev.osatechgpt.osaproof.widgets;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

// Most panelu w aplikacji do natywnego silnika (SQLite + Keystore).
// Gate 0 i Komenda 0 wykonywane wyłącznie z aplikacji (ten plugin
// działa tylko w WebView apki; widget nie ma do niego dostępu).
@CapacitorPlugin(name = "OsaWidgetEngine")
public class WidgetEnginePlugin extends Plugin {

    @PluginMethod public void getNativeState(PluginCall call) {
        Context ctx = getContext();
        WidgetStore store = WidgetStore.get(ctx);
        JSObject out = new JSObject();
        out.put("native", true);
        out.put("stoppedLocal", store.stoppedLocal());
        out.put("pendingGates", store.count("gates", "status='PENDING'", null));
        out.put("queued", store.count("queue", "state='QUEUED'", null));
        out.put("events", store.count("events", null, null));
        out.put("online", OsaWidgetProvider.online(ctx));
        out.put("source", "native-sqlite+keystore");
        out.put("updatedAt", System.currentTimeMillis());
        SharedPreferences prefs = ctx.getSharedPreferences("osa-widget-engine", Context.MODE_PRIVATE);
        out.put("pendingView", prefs.getString("pendingView", ""));
        out.put("pendingWidget", prefs.getString("pendingWidget", ""));
        prefs.edit().remove("pendingView").remove("pendingWidget").apply();
        call.resolve(out);
    }

    @PluginMethod public void decideGate(PluginCall call) {
        long id = call.getLong("id", -1L);
        boolean approve = Boolean.TRUE.equals(call.getBoolean("approve", false));
        WidgetStore store = WidgetStore.get(getContext());
        boolean ok = store.decideGate(id, approve, "app");
        if (ok) store.addEvent(approve ? "gate.approved" : "gate.rejected", "gate=" + id, "app",
            WidgetKeystore.sign((approve ? "gate.approved:" : "gate.rejected:") + id));
        OsaWidgetProvider.refreshAll(getContext());
        JSObject out = new JSObject(); out.put("ok", ok);
        call.resolve(out);
    }

    @PluginMethod public void listGates(PluginCall call) {
        WidgetStore store = WidgetStore.get(getContext());
        JSArray gates = new JSArray();
        try (android.database.Cursor c = store.getReadableDatabase().query("gates",
                new String[]{"id","widget_id","project_id","title","status","requested_by","created_at"},
                null, null, null, null, "id DESC", "50")) {
            while (c.moveToNext()) {
                JSONObject g = new JSONObject();
                g.put("id", c.getLong(0)); g.put("widgetId", c.getString(1));
                g.put("projectId", c.getString(2)); g.put("title", c.getString(3));
                g.put("status", c.getString(4)); g.put("requestedBy", c.getString(5));
                g.put("createdAt", c.getLong(6));
                gates.put(g);
            }
        } catch (Exception e) { /* pusta lista = UNKNOWN w UI, nie fikcja */ }
        JSObject out = new JSObject(); out.put("gates", gates);
        call.resolve(out);
    }

    @PluginMethod public void issueCommand0(PluginCall call) {
        WidgetStore store = WidgetStore.get(getContext());
        long id = store.issueCommand0("app");
        store.addEvent("command0.issued", "cmd=" + id, "app", WidgetKeystore.sign("command0.issued:" + id));
        OsaWidgetProvider.refreshAll(getContext());
        JSObject out = new JSObject();
        out.put("id", id);
        JSArray conf = new JSArray();
        try (android.database.Cursor c = store.getReadableDatabase().query("command0_ack",
                new String[]{"runtime_id","state","ack_at","source"}, "command_id=?",
                new String[]{String.valueOf(id)}, null, null, null)) {
            while (c.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("runtimeId", c.getString(0)); o.put("state", c.getString(1));
                o.put("ackAt", c.getLong(2) == 0 ? JSONObject.NULL : c.getLong(2));
                o.put("source", c.getString(3));
                conf.put(o);
            }
        } catch (Exception ignored) {}
        out.put("confirmations", conf);
        call.resolve(out);
    }

    @PluginMethod public void resumeLocal(PluginCall call) {
        WidgetStore store = WidgetStore.get(getContext());
        store.resumeLocal();
        store.addEvent("runtime.resumed", "", "app", WidgetKeystore.sign("runtime.resumed"));
        OsaWidgetProvider.refreshAll(getContext());
        JSObject out = new JSObject(); out.put("ok", true);
        call.resolve(out);
    }

    @PluginMethod public void syncQueue(PluginCall call) {
        WidgetStore store = WidgetStore.get(getContext());
        int n = OsaWidgetProvider.online(getContext()) ? store.syncLocalQueue() : 0;
        JSObject out = new JSObject();
        out.put("synced", n);
        out.put("queued", store.count("queue", "state='QUEUED'", null));
        out.put("online", OsaWidgetProvider.online(getContext()));
        call.resolve(out);
    }
}
