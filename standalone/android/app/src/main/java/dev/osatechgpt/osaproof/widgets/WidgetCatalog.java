package dev.osatechgpt.osaproof.widgets;

// OSA-WIDGET-ENGINE-001 REV 1 — rejestr natywny. Warstwa docelowa
// Kotlin+Jetpack Glance+Room jest GATED w tym buildzie (brak kotlinc,
// Gradle Worker Daemon pada w sandboxie, finish-apk kompiluje javac);
// działający silnik: AppWidgetProvider + RemoteViews + SQLite
// frameworka + Android Keystore. Zero atrap: statusy uczciwe.
public final class WidgetCatalog {
    public static final String[] IDS = {"yard","tokyo","pitstop","zero","dojo","capsule","cashguard","karczma","brain","proof"};
    public static final String[] NAMES = {"YARD","TOKYO","PIT STOP","ZERO","DOJO","CAPSULE","CASH GUARD","KARCZMA","BRAIN","PROOF"};
    public static final String[] PURPOSE = {
        "Orkiestracja agentów","Kolejka misji","Diagnostyka i maintenance",
        "Autoryzacja człowieka (Gate 0)","Benchmarki","Osobisty agent",
        "Kontrola kosztów","Komunikator","Kontrola pamięci","Weryfikacja dowodów"};
    public static final String[] PHASE = {"P0","P1","P2","P0","P2","P1","P0","P1","P2","P2"};
    public static final String[] DEFAULT_THEME = {"industrial","tokyo","industrial","cyberpunk","tokyo","graffiti","industrial","graffiti","cyberpunk","cyberpunk"};
    // Szablon kompatybilny; oryginału nie znaleziono w kodzie — UNKNOWN.
    public static final String TEMPLATE_ID = "dolina-krzemowa";
    public static final String TEMPLATE_NAME = "Dolina Krzemowa";
    public static final String[] THEMES = {"graffiti","tokyo","industrial","cyberpunk"};
    public static final String[] AGENTS = {"osa-local","neurosa","apr","osa-proof","mcp-gate"};
    public static final String[] AGENT_NAMES = {"OSA Local Runtime","NeurOSA","APR","OSA Proof","MCP Gate"};

    public static int indexOf(String id) {
        for (int i = 0; i < IDS.length; i++) if (IDS[i].equals(id)) return i;
        return -1;
    }
    public static String name(String id) {
        if (TEMPLATE_ID.equals(id)) return TEMPLATE_NAME;
        int i = indexOf(id); return i >= 0 ? NAMES[i] : id;
    }
    public static String purpose(String id) {
        if (TEMPLATE_ID.equals(id)) return "Szablon kompatybilny (oryginał UNKNOWN)";
        int i = indexOf(id); return i >= 0 ? PURPOSE[i] : "";
    }
    public static String defaultTheme(String id) {
        if (TEMPLATE_ID.equals(id)) return "graffiti";
        int i = indexOf(id); return i >= 0 ? DEFAULT_THEME[i] : "industrial";
    }
    public static int themeBg(String theme) {
        switch (theme == null ? "" : theme) {
            case "graffiti": return 0xFF141414;
            case "tokyo": return 0xFF0D1021;
            case "cyberpunk": return 0xFF0A0F0D;
            default: return 0xFF1C1E20;
        }
    }
    public static int themeAccent(String theme) {
        switch (theme == null ? "" : theme) {
            case "graffiti": return 0xFFFFD400;
            case "tokyo": return 0xFFFF2E88;
            case "cyberpunk": return 0xFF00FF9D;
            default: return 0xFFFF7A00;
        }
    }
    public static int themeFg(String theme) {
        switch (theme == null ? "" : theme) {
            case "graffiti": return 0xFFF5F0E6;
            case "tokyo": return 0xFFE8ECFF;
            case "cyberpunk": return 0xFFD8FFE9;
            default: return 0xFFEDEDED;
        }
    }
    private WidgetCatalog() {}
}
