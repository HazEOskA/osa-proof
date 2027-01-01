package dev.osatechgpt.osaproof.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.widget.RemoteViews;
import dev.osatechgpt.osaproof.MainActivity;
import dev.osatechgpt.osaproof.R;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

// Bazowy provider wszystkich widgetów OSA: jeden silnik, RemoteViews,
// status zawsze ze źródłem i czasem; brak sieci = OFFLINE, adapter
// bez żywego połączenia = GATED, brak danych = UNKNOWN.
public abstract class OsaWidgetProvider extends AppWidgetProvider {
    protected abstract String widgetId();

    @Override public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) render(ctx, mgr, id, widgetId());
    }
    @Override public void onDeleted(Context ctx, int[] ids) {
        for (int id : ids) WidgetStore.get(ctx).deleteInstance(id);
    }
    @Override public void onReceive(Context ctx, Intent intent) {
        super.onReceive(ctx, intent);
        if ("dev.osatechgpt.osaproof.WIDGET_REFRESH".equals(intent.getAction())) {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, getClass()));
            onUpdate(ctx, mgr, ids);
        }
    }

    public static void refreshAll(Context ctx) {
        Intent i = new Intent("dev.osatechgpt.osaproof.WIDGET_REFRESH");
        i.setPackage(ctx.getPackageName());
        ctx.sendBroadcast(i);
    }

    static boolean online(Context ctx) {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkCapabilities cap = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return cap != null && cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) { return false; }
    }

    public static void render(Context ctx, AppWidgetManager mgr, int appWidgetId, String widgetId) {
        WidgetStore store = WidgetStore.get(ctx);
        store.ensureInstance(appWidgetId, widgetId);
        String[] inst = store.instance(appWidgetId);
        String project = inst != null ? inst[1] : "osa";
        String theme = inst != null ? inst[2] : WidgetCatalog.defaultTheme(widgetId);
        String agent = inst != null ? inst[3] : "osa-local";
        long updated = inst != null ? Long.parseLong(inst[4]) : 0;

        String status, detail;
        if (!"osa-local".equals(agent)) {
            status = "GATED"; detail = "adapter:" + agent + " brak żywego połączenia";
        } else if (store.stoppedLocal()) {
            status = "STOP"; detail = "Komenda 0 — lokalny runtime zatrzymany (ack lokalny)";
        } else if (!online(ctx)) {
            status = "OFFLINE"; detail = "local-runtime, brak sieci";
        } else {
            status = "ONLINE"; detail = "local-runtime";
        }
        if ("zero".equals(widgetId)) {
            int pending = store.count("gates", "status='PENDING'", null);
            detail = pending + " Gate 0 oczekuje — autoryzacja tylko w aplikacji";
        } else if ("tokyo".equals(widgetId)) {
            detail = store.count("queue", "state='QUEUED'", null) + " w kolejce offline · " + detail;
        } else if ("proof".equals(widgetId)) {
            detail = store.count("events", null, null) + " zdarzeń podpisanych Keystore · " + detail;
        }

        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_osa);
        views.setInt(R.id.widget_root, "setBackgroundColor", WidgetCatalog.themeBg(theme));
        views.setTextViewText(R.id.widget_name, WidgetCatalog.name(widgetId));
        views.setTextColor(R.id.widget_name, WidgetCatalog.themeAccent(theme));
        views.setTextViewText(R.id.widget_purpose, WidgetCatalog.purpose(widgetId) + " · " + project + " · " + theme);
        views.setTextColor(R.id.widget_purpose, WidgetCatalog.themeFg(theme));
        views.setTextViewText(R.id.widget_status, status);
        views.setTextColor(R.id.widget_status, WidgetCatalog.themeAccent(theme));
        String time = updated > 0
            ? new SimpleDateFormat("dd.MM HH:mm", Locale.getDefault()).format(new Date(updated))
            : "brak danych";
        views.setTextViewText(R.id.widget_detail, detail + "\nŹródło: " + detail.split("·")[0].trim() + " · akt. " + time);
        views.setTextColor(R.id.widget_detail, WidgetCatalog.themeFg(theme));

        // Klik zawsze prowadzi do aplikacji. ZERO nie autoryzuje samo:
        // tworzy żądanie Gate 0 i otwiera panel autoryzacji w apce.
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("osa_widget_view", "widgets");
        open.putExtra("osa_widget_id", widgetId);
        if ("zero".equals(widgetId)) {
            // Żądanie Gate 0 tworzy MainActivity raz, przy kliknięciu —
            // render widgetu nigdy nie tworzy żądań (onUpdate = spam).
            open.putExtra("osa_gate_request", true);
        }
        PendingIntent pi = PendingIntent.getActivity(ctx, appWidgetId, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        views.setOnClickPendingIntent(R.id.widget_root, pi);
        mgr.updateAppWidget(appWidgetId, views);
    }
}
