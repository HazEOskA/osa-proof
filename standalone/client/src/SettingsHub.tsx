// Ustawienia v51: JEDEN ukategoryzowany indeks (dedup: dawne
// „Ustawienia klasyczne” scalone tutaj, view settingsClassic jest
// aliasem do tego ekranu). Ekran główny basic — kategorie prowadzą
// do istniejących ekranów, zero drugich kopii kontrolek.
// Mapa stare→nowe: README (sekcja v51) i opis PR #103.
import type { ReactNode } from "react";
import {
  Bell, ChevronRight, Code2, Database, Globe, Palette, Plug, ShieldCheck, SlidersHorizontal, UserRound,
} from "lucide-react";

type Entry = { label: string; sub: string; view: string };
type Cat = { title: string; icon: ReactNode; entries: Entry[] };

const CATS: Cat[] = [
  {
    title: "Agent i model", icon: <UserRound size={22} />,
    entries: [
      { label: "Agent", sub: "Nazwa, persona, połączenie primary, test", view: "agentSettings" },
      { label: "Providers — modele, sandbox, sesja", sub: "Routing modeli, sandbox providery, sesja Sandbox", view: "providers" },
      { label: "Czat", sub: "Styl, tryb czatu, stream, tool calle, głos, limity", view: "chatSettings" },
      { label: "Maskotka", sub: "Startowa Osy albo własna", view: "mascot" },
      { label: "Fleet", sub: "Agenci, fallbacki i aktywny model-mesh", view: "fleet" },
    ],
  },
  {
    title: "Połączenia i podpinki", icon: <Plug size={22} />,
    entries: [
      { label: "Podpinki", sub: "Jeden klik: QR/login, test, receipt", view: "connect" },
      { label: "MCP / NeurOSA", sub: "Serwer pamięci i narzędzia", view: "mcp" },
      { label: "Providers — modele, sandbox, sesja", sub: "Modele i routing · sandbox providery · sesja Sandbox", view: "providers" },
      { label: "Sandbox", sub: "Sesja Docker: start/stop, terminal, exec z receiptem", view: "sandbox" },
      { label: "Integracje", sub: "Biblioteka konektorów i webhooków", view: "integrations" },
      { label: "Pluginy (per-plugin)", sub: "Włączanie per plugin, manifest, log dostaw", view: "plugins" },
    ],
  },
  {
    title: "Bramka i uprawnienia", icon: <ShieldCheck size={22} />,
    entries: [
      { label: "Network Gate", sub: "GO/WAIT/STOP, budżety, kill switch", view: "networkgate" },
      { label: "Mapa funkcji i bramka", sub: "Statusy WORKING/GATED/BLOCKED z dowodem", view: "gate" },
      { label: "Kontrakt", sub: "Zakres, status, wymagane zgody", view: "contract" },
      { label: "Bezpieczeństwo — blokada", sub: "Klucz zapisywany, blokada NIEegzekwowana (uczciwie)", view: "security" },
    ],
  },
  {
    title: "Dane i eksport", icon: <Database size={22} />,
    entries: [
      { label: "Self-Hosted / eksport", sub: "Eksport i import stanu bez sekretów", view: "selfhosted" },
      { label: "Import stanu", sub: "Przeniesione do Self-Hosted / eksport (jeden import)", view: "selfhosted" },
      { label: "Receipti", sub: "Łańcuch dowodów i weryfikacja", view: "receipts" },
      { label: "Anchory", sub: "Kotwice Solana Devnet", view: "anchors" },
    ],
  },
  {
    title: "Wygląd", icon: <Palette size={22} />,
    entries: [
      { label: "Look & Feel", sub: "Motyw, dock, układ, home, motion, czcionka", view: "lookfeel" },
    ],
  },
  {
    title: "Globalne i framework", icon: <SlidersHorizontal size={22} />,
    entries: [
      { label: "Ustawienia globalne", sub: "Widgety, pluginy globalnie, harness, limit, content, Claude", view: "globalsettings" },
      { label: "Framework", sub: "Hub frameworka i katalog tras", view: "framework" },
    ],
  },
  {
    title: "Powiadomienia", icon: <Bell size={22} />,
    entries: [
      { label: "Alerty i kanały", sub: "Inbox, webhook, ntfy — kanoniczne powiadomienia", view: "notifications" },
      { label: "Aktualności", sub: "Feed z prawdziwych zdarzeń", view: "feed" },
    ],
  },
  {
    title: "Dev", icon: <Code2 size={22} />,
    entries: [
      { label: "IDE + SDK", sub: "SDK S1 / IDE I1 / CLI osa", view: "idesdk" },
      { label: "CLI Agent", sub: "Profil, Providers hosta, Memory", view: "cli" },
      { label: "Pro / Console", sub: "Audyt READ_ONLY: graf, tokeny, routing, repo", view: "pro" },
      { label: "Runtime", sub: "Status runtime OSA Proof Devnet", view: "runtime" },
      { label: "Hub testowy", sub: "Funkcje, czerwone światło, sondy", view: "testhub" },
      { label: "Docs / Mapa", sub: "Dokumentacja offline i mapa funkcji", view: "docs" },
      { label: "Repo / dokumentacja", sub: "Repozytorium i dokumentacja na mainie", view: "repo" },
    ],
  },
  {
    title: "Przestrzenie i moduły", icon: <Globe size={22} />,
    entries: [
      { label: "Hub modułów (32)", sub: "Siatka wszystkich modułów", view: "hub" },
      { label: "Pulpit D", sub: "Launcher w stylu Androida", view: "pulpit" },
      { label: "Karczma", sub: "8 pomieszczeń live control", view: "tavern" },
      { label: "Zakon", sub: "11 postaci i szablony agentów", view: "order" },
    ],
  },
];

export function SettingsHub({ go }: { go: (view: string) => void }) {
  return (
    <div className="osa-settings space-y-5 pt-2">
      {CATS.map((cat) => (
        <section key={cat.title} aria-label={`Ustawienia: ${cat.title}`}>
          <h2 className="flex items-center gap-2 px-1 pb-2 text-[15px] font-black tracking-wide">
            <span style={{ color: "var(--accent)" }}>{cat.icon}</span> {cat.title}
          </h2>
          <div className="overflow-hidden rounded-3xl" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
            {cat.entries.map((e, i) => (
              <button key={`${cat.title}:${e.label}`} type="button" onClick={() => go(e.view)}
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
