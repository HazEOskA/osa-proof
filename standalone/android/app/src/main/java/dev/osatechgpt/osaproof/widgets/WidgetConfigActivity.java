package dev.osatechgpt.osaproof.widgets;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Spinner;
import android.widget.TextView;

// Konfiguracja per instancję widgetu: projekt, motyw, agent.
// Trwała w SQLite — przeżywa upgrade APK bez utraty danych apki.
public class WidgetConfigActivity extends Activity {
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        setResult(RESULT_CANCELED);
        int appWidgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,
            AppWidgetManager.INVALID_APPWIDGET_ID);
        String widgetId = getIntent().getStringExtra("osa_widget_id");
        if (widgetId == null) {
            // Picker widgetów nie przekazuje extras — rozpoznaj po klasie providera.
            try {
                String cls = AppWidgetManager.getInstance(this).getAppWidgetInfo(appWidgetId).provider.getClassName();
                java.util.Map<String,String> map = new java.util.HashMap<>();
                map.put("YardWidgetProvider","yard"); map.put("TokyoWidgetProvider","tokyo");
                map.put("PitStopWidgetProvider","pitstop"); map.put("ZeroWidgetProvider","zero");
                map.put("DojoWidgetProvider","dojo"); map.put("CapsuleWidgetProvider","capsule");
                map.put("CashGuardWidgetProvider","cashguard"); map.put("KarczmaWidgetProvider","karczma");
                map.put("BrainWidgetProvider","brain"); map.put("ProofWidgetProvider","proof");
                map.put("DolinaWidgetProvider","dolina-krzemowa");
                widgetId = map.getOrDefault(cls.substring(cls.lastIndexOf('.') + 1), "yard");
            } catch (Exception e) { widgetId = "yard"; }
        }
        final String wid = widgetId;
        WidgetStore store = WidgetStore.get(this);
        store.ensureInstance(appWidgetId, wid);
        String[] inst = store.instance(appWidgetId);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(48, 48, 48, 48);
        root.setBackgroundColor(0xFF141414);
        TextView title = new TextView(this);
        title.setText("OSA " + WidgetCatalog.name(wid) + " — konfiguracja instancji");
        title.setTextColor(0xFFFFFFFF); title.setTextSize(20);
        root.addView(title);
        TextView sub = new TextView(this);
        sub.setText(WidgetCatalog.purpose(wid) + "\nIzolacja danych per projekt i instancję. Adaptery zewnętrzne: GATED bez żywego połączenia.");
        sub.setTextColor(0xFFBBBBBB); sub.setPadding(0, 16, 0, 24);
        root.addView(sub);

        EditText project = new EditText(this);
        project.setHint("Projekt"); project.setText(inst != null ? inst[1] : "osa");
        project.setTextColor(0xFFFFFFFF); project.setHintTextColor(0xFF888888);
        root.addView(project);

        Spinner theme = new Spinner(this);
        theme.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, WidgetCatalog.THEMES));
        theme.setSelection(index(WidgetCatalog.THEMES, inst != null ? inst[2] : WidgetCatalog.defaultTheme(wid)));
        root.addView(label("Motyw")); root.addView(theme);

        Spinner agent = new Spinner(this);
        agent.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_spinner_dropdown_item, WidgetCatalog.AGENT_NAMES));
        agent.setSelection(index(WidgetCatalog.AGENTS, inst != null ? inst[3] : "osa-local"));
        root.addView(label("Agent / runtime")); root.addView(agent);

        Button save = new Button(this);
        save.setText("Zapisz i dodaj widget");
        save.setOnClickListener(v -> {
            store.configure(appWidgetId, wid, project.getText().toString().trim().isEmpty()
                    ? "osa" : project.getText().toString().trim(),
                WidgetCatalog.THEMES[theme.getSelectedItemPosition()],
                WidgetCatalog.AGENTS[agent.getSelectedItemPosition()]);
            store.addEvent("instance.configured", wid + "#" + appWidgetId, "app",
                WidgetKeystore.sign("instance.configured:" + wid + "#" + appWidgetId));
            AppWidgetManager mgr = AppWidgetManager.getInstance(this);
            OsaWidgetProvider.render(this, mgr, appWidgetId, wid);
            Intent result = new Intent();
            result.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
            setResult(RESULT_OK, result);
            finish();
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = 32; save.setLayoutParams(lp);
        root.addView(save);
        setContentView(root);
    }
    private TextView label(String t) {
        TextView v = new TextView(this); v.setText(t); v.setTextColor(0xFFBBBBBB);
        v.setPadding(0, 24, 0, 8); return v;
    }
    private int index(String[] arr, String val) {
        for (int i = 0; i < arr.length; i++) if (arr[i].equals(val)) return i;
        return 0;
    }
}
