// Ustawienia v45: jedno ukategoryzowane miejsce, cała magia tutaj.
// Ekran główny basic — kategorie prowadzą do istniejących ekranów.
import type { ReactNode } from "react";
import {
  Bell, ChevronRight, Code2, Database, Globe, Palette, Plug, ShieldCheck, UserRound,
} from "lucide-react";

type Entry = { label: string; sub: string; view: string };
type Cat = { title: string; icon: ReactNode; entries: Entry[] };

const CATS: Cat[] = [
  {
    title: "Agent i model", icon: <UserRound size={22} />,
    entries: [
      { label: "Agent", sub: "Nazwa, persona, połączenie, test", view: "agentSettings" },
      { label: "Czat", sub: "Preferencje wątku, głos, limity", view: "chatSettings" },
      { label: "Maskotka", sub: "Startowa Osy albo własna", view: "mascot" },
      { label: "Fleet", sub: "Agenci i aktywny model-mesh", view: "fleet" },
    ],
  },
  {
    title: "Połączenia i podpinki", icon: <Plug size={22} />,
    entries: [
      { label: "Podpinki", sub: "Jeden klik: QR/login, test, receipt", view: "connect" },
      { label: "MCP / NeurOSA", sub: "Serwer pamięci i narzędzia", view: "mcp" },
      { label: "Provider Hub", sub: "Routing modeli, koszt 0 EUR, STOP ALL", view: "providers" },
      { label: "Integracje i pluginy", sub: "Biblioteka konektorów i webhooków", view: "integrations" },
    ],
  },
  {
    title: "Bramka i uprawnienia", icon: <ShieldCheck size={22} />,
    entries: [
      { label: "Network Gate", sub: "GO/WAIT/STOP, budżety, kill switch", view: "networkgate" },
      { label: "Mapa funkcji i bramka", sub: "Statusy WORKING/GATED/BLOCKED z dowodem", view: "gate" },
      { label: "Kontrakt", sub: "Zakres, status, wymagane zgody", view: "contract" },
    ],
  },
  {
    title: "Dane i eksport", icon: <Database size={22} />,
    entries: [
      { label: "Self-Hosted / eksport", sub: "Eksport i import stanu bez sekretów", view: "selfhosted" },
      { label: "Receipti", sub: "Łańcuch dowodów i weryfikacja", view: "receipts" },
      { label: "Anchory", sub: "Kotwice Solana Devnet", view: "anchors" },
      { label: "Ustawienia klasyczne", sub: "Konto, bezpieczeństwo, runtime", view: "settingsClassic" },
    ],
  },
  {
    title: "Wygląd", icon: <Palette size={22} />,
    entries: [
      { label: "Look & Feel", sub: "Motyw, dock, układ, motion, czcionka", view: "lookfeel" },
      { label: "Ustawienia globalne", sub: "Kontrakt contentu, widgety, framework", view: "globalsettings" },
    ],
  },
  {
    title: "Powiadomienia", icon: <Bell size={22} />,
    entries: [
      { label: "Alerty i kanały", sub: "Inbox, webhook, ntfy", view: "notifications" },
      { label: "Aktualności", sub: "Feed z prawdziwych zdarzeń", view: "feed" },
    ],
  },
  {
    title: "Dev", icon: <Code2 size={22} />,
    entries: [
      { label: "IDE + SDK", sub: "SDK S1 / IDE I1 / CLI osa", view: "idesdk" },
      { label: "Hub testowy", sub: "73 funkcje, czerwone światło, sondy", view: "testhub" },
      { label: "Docs / Mapa", sub: "Dokumentacja offline i mapa funkcji", view: "docs" },
      { label: "Framework", sub: "Hub frameworka i katalog tras", view: "framework" },
      { label: "Sandbox", sub: "Sesje, exec z receiptem, koszty", view: "sandbox" },
    ],
  },
  {
    title: "Przestrzenie i moduły", icon: <Globe size={22} />,
    entries: [
      { label: "Hub modułów (32)", sub: "Siatka wszystkich modułów", view: "hub" },
      { label: "Pulpit D", sub: "Launcher w stylu Androida", view: "pulpit" },
      { label: "Karczma", sub: "8 pomieszczeń live control", view: "tavern" },
    ],
  },
];

export function SettingsHub({ go }: { go: (view: string) => void }) {
  return (
    <div className="osa-settings space-y-5 pt-2">
      {CATS.map((cat) => (
        <section key={cat.title} aria-label={`Ustawienia: ${cat.title}`}>
          <h2 className="flex items-center gap-2 px-1 pb-2 text-[15px] font-black tracking-wide">
            <span style={{ color: "#e05a3a" }}>{cat.icon}</span> {cat.title}
          </h2>
          <div className="overflow-hidden rounded-3xl" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
            {cat.entries.map((e, i) => (
              <button key={e.label} type="button" onClick={() => go(e.view)}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
                style={i > 0 ? { borderTop: "1px solid var(--border)" } : undefined}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15.5px] font-extrabold">{e.label}</span>
                  <span className="block truncate text-[13px] font-semibold" style={{ color: "var(--dim)" }}>{e.sub}</span>
                </span>
                <ChevronRight size={19} />
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
