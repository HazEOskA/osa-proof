package dev.osatechgpt.osaproof;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

import dev.osatechgpt.osaproof.widgets.WidgetEnginePlugin;
import dev.osatechgpt.osaproof.widgets.WidgetKeystore;
import dev.osatechgpt.osaproof.widgets.WidgetStore;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // OSA-WIDGET-ENGINE-001: most panelu do natywnego silnika widgetów.
        registerPlugin(WidgetEnginePlugin.class);
        // P0-02 (v51): bezpieczny magazyn sekretów (Android Keystore).
        registerPlugin(SecureStorePlugin.class);
        super.onCreate(savedInstanceState);
        handleWidgetIntent(getIntent());

        // targetSdk 35 wymusza edge-to-edge: WebView rysuje się pod
        // status barem i notchem, a env(safe-area-inset-top) w Android
        // WebView zwraca 0 — nagłówek i przyciski u góry były ucięte.
        // Natywny inset jako padding contentu spycha całą treść pod
        // status bar / cutout.
        // v48: padding DOŁU = 0. Wcześniej bars.bottom kurczył WebView,
        // więc fixed dock (bottom-0) lądował na dole viewportu, a pod
        // nim zostawał pas paddingu z tłem okna (screen Osy z A56:
        // dock ~82% wysokości, pod nim ogromna pusta przestrzeń).
        // WebView ma pełną wysokość do dolnej krawędzi; dock sam
        // trzyma safe-area (pb-safe/env + wewnętrzny padding).
        View content = findViewById(android.R.id.content);
        content.setBackgroundColor(0xFF190F0E);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                            | WindowInsetsCompat.Type.displayCutout());
            view.setPadding(bars.left, bars.top, bars.right, 0);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(content);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleWidgetIntent(intent);
    }

    // Klik widgetu prowadzi do panelu Widget Engine. ZERO tworzy jedno
    // żądanie Gate 0 (requested_by=widget) — autoryzuje wyłącznie
    // człowiek w aplikacji, widget sam nigdy nie zatwierdza.
    private void handleWidgetIntent(Intent intent) {
        if (intent == null) return;
        String view = intent.getStringExtra("osa_widget_view");
        if (view == null) return;
        String widgetId = intent.getStringExtra("osa_widget_id");
        if (intent.getBooleanExtra("osa_gate_request", false)) {
            WidgetStore store = WidgetStore.get(this);
            long gateId = store.requestGate("zero", "osa", "Autoryzacja z widgetu ZERO", "widget");
            store.addEvent("gate.requested", "gate=" + gateId, "widget:zero",
                WidgetKeystore.sign("gate.requested:" + gateId));
            intent.removeExtra("osa_gate_request");
        }
        getSharedPreferences("osa-widget-engine", MODE_PRIVATE).edit()
            .putString("pendingView", view)
            .putString("pendingWidget", widgetId == null ? "" : widgetId)
            .apply();
    }
}
