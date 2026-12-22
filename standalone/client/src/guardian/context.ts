// OSA Guardian — offline context registry for the mobile APK.
// This is an allowlist of screens Guardian may explain/guide. It is not an
// authorization source: execution capabilities live in core.ts and every
// write still goes through an existing OSA Proof action + Human Gate.

export type GuardianLang = "pl" | "en";
export type GuardianMode = "teach" | "guide" | "execute" | "verify" | "recovery";

export interface GuardianContextEntry {
  view: string;
  target: string;
  title: Record<GuardianLang, string>;
  teach: Record<GuardianLang, string>;
  next: Record<GuardianLang, string>;
  guide: Record<GuardianLang, string[]>;
}

const entry = (
  view: string,
  target: string,
  pl: [string, string, string, string[]],
  en: [string, string, string, string[]],
): GuardianContextEntry => ({
  view,
  target,
  title: { pl: pl[0], en: en[0] },
  teach: { pl: pl[1], en: en[1] },
  next: { pl: pl[2], en: en[2] },
  guide: { pl: pl[3], en: en[3] },
});

export const GUARDIAN_CONTEXT: Record<string, GuardianContextEntry> = {
  home: entry("home", "main",
    ["Start OSA Proof", "Tu widzisz stan łańcucha dowodowego, agenta i najważniejsze moduły. Receipt to podpisany zapis zdarzenia, nie deklaracja modelu.", "Otwórz Dowód albo zapieczętuj pierwszy receipt.", ["Sprawdź kartę agenta i status łańcucha.", "Wybierz moduł Dowód, Czat, CLI albo Code.", "Nie ufaj statusowi bez receiptu — zweryfikuj go."]],
    ["OSA Proof home", "Here you see the proof chain, agent and main modules. A receipt is a signed event record, not a model claim.", "Open Proof or seal your first receipt.", ["Check the agent card and chain status.", "Choose Proof, Chat, CLI or Code.", "Do not trust a status without a receipt — verify it."]]),
  chat: entry("chat", "nav-chat",
    ["Czat agenta", "Czat może przygotować misję, ale odpowiedź LLM nie jest autoryzacją ani dowodem wykonania.", "Opisz cel i wymagaj planu przed wykonaniem.", ["Wpisz cel jednym zdaniem.", "Poproś o plan i zakres uprawnień.", "Zatwierdź Human Gate tylko dla znanego zakresu."]],
    ["Agent chat", "Chat may prepare a mission, but an LLM answer is neither authorization nor execution proof.", "Describe the goal and require a plan before execution.", ["State the goal in one sentence.", "Ask for a plan and permission scope.", "Approve Human Gate only for a known scope."]]),
  cli: entry("cli", "nav-cli",
    ["CLI Agent", "Terminal i profil agenta pokazują prawdziwy stan przestrzeni; migawki hosta są oznaczone i nie są LIVE.", "Użyj komendy status albo proof.", ["Otwórz zakładkę profilu lub terminala.", "Wpisz status, proof, fleet albo mcp.", "Porównaj wynik z receiptem."]],
    ["CLI Agent", "The terminal and agent profile show real workspace state; host snapshots are labelled and are not LIVE.", "Use the status or proof command.", ["Open the profile or terminal tab.", "Type status, proof, fleet or mcp.", "Compare the result with a receipt."]]),
  code: entry("code", "nav-code",
    ["Code", "Code pokazuje repozytoria, PR-y i zadania. Merge zawsze wykonuje człowiek; Guardian nie merguje samodzielnie.", "Sprawdź PR i jego dowody testów.", ["Wybierz repozytorium lub zadanie.", "Przeczytaj diff i wyniki CI.", "Merge wykonaj sam po review."]],
    ["Code", "Code shows repositories, PRs and tasks. A human always merges; Guardian never merges by itself.", "Inspect the PR and its test evidence.", ["Choose a repository or task.", "Read the diff and CI results.", "Merge yourself after review."]]),
  receipts: entry("receipts", "main",
    ["Receipti", "Każdy receipt łączy payload, hash, poprzednie ogniwo, podpis Ed25519 i Merkle root.", "Otwórz receipt i uruchom weryfikację.", ["Wybierz receipt z listy.", "Sprawdź hash, podpis i ogniwo prev.", "Pamiętaj: integralność nie dowodzi prawdziwości treści."]],
    ["Receipts", "Each receipt links payload, hash, previous link, Ed25519 signature and Merkle root.", "Open a receipt and run verification.", ["Choose a receipt.", "Check hash, signature and prev link.", "Remember: integrity does not prove content truth."]]),
  receipt: entry("receipt", "main",
    ["Szczegóły receiptu", "Tu sprawdzisz payload, podpis, Merkle i ewentualny anchor. Anchor potwierdza zapis hasha, nie prawdziwość deklaracji.", "Kliknij weryfikację receiptu.", ["Przeczytaj tytuł, intencję i payload.", "Uruchom weryfikację.", "Sprawdź każdy check osobno."]],
    ["Receipt details", "Here you inspect payload, signature, Merkle and any anchor. An anchor confirms a hash record, not claim truth.", "Run receipt verification.", ["Read title, intent and payload.", "Run verification.", "Inspect every check separately."]]),
  create: entry("create", "main",
    ["Nowy receipt", "Pieczętowanie wymaga Human Gate. Po zapisie receipt jest append-only; rollback nie usuwa historii.", "Wpisz tytuł, intencję i payload, potem zatwierdź gate.", ["Nazwij zdarzenie konkretnie.", "Opisz intencję i dodaj payload.", "Zaznacz gate tylko, gdy treść jest poprawna."]],
    ["New receipt", "Sealing requires Human Gate. After writing, a receipt is append-only; rollback does not erase history.", "Enter title, intent and payload, then approve the gate.", ["Name the event precisely.", "Describe intent and add payload.", "Approve the gate only when content is correct."]]),
  verify: entry("verify", "main",
    ["Weryfikacja", "Weryfikacja przelicza hashe, podpis, ogniwo i Merkle. PASS oznacza integralność zapisu, nie prawdziwość świata.", "Wklej eksport albo wybierz receipt.", ["Wybierz materiał dowodowy.", "Uruchom przeliczenie.", "Czytaj FAIL jako blokadę, nie ostrzeżenie."]],
    ["Verification", "Verification recomputes hashes, signature, link and Merkle. PASS means record integrity, not world truth.", "Paste an export or choose a receipt.", ["Choose evidence material.", "Run recomputation.", "Treat FAIL as a block, not a warning."]]),
  replay: entry("replay", "main",
    ["Replay misji", "Replay pokazuje kroki, graf dowodów i workflowy z prawdziwych receiptów oraz zdarzeń.", "Odtwórz misję i kliknij węzeł dowodu.", ["Wybierz krok na osi czasu.", "Otwórz powiązany receipt.", "Zweryfikuj receipt niezależnie."]],
    ["Mission replay", "Replay shows steps, evidence graph and workflows from real receipts and events.", "Play a mission and open an evidence node.", ["Choose a timeline step.", "Open the linked receipt.", "Verify the receipt independently."]]),
  contract: entry("contract", "main",
    ["Rejestr kontraktu", "Rejestr pokazuje paszporty agentów, klucze publiczne i łańcuch receiptów kontraktu po walidacji.", "Sprawdź status ACTIVE i łańcuch.", ["Otwórz paszport agenta.", "Porównaj key_id.", "Sprawdź walidację rejestru."]],
    ["Contract registry", "The registry shows agent passports, public keys and the validated contract receipt chain.", "Check ACTIVE status and the chain.", ["Open an agent passport.", "Compare key_id.", "Check registry validation."]]),
  settings: entry("settings", "main",
    ["Ustawienia", "Tu zmienisz wygląd, agenta, MCP, integracje i import/eksport. Sekrety wpisuj tylko w dedykowane pola.", "Wybierz sekcję, którą chcesz skonfigurować.", ["Znajdź właściwą sekcję.", "Zmień jedną rzecz naraz.", "Sprawdź status po zapisie."]],
    ["Settings", "Here you change appearance, agent, MCP, integrations and import/export. Enter secrets only in dedicated fields.", "Choose the section to configure.", ["Find the right section.", "Change one thing at a time.", "Check status after saving."]]),
  mcp: entry("mcp", "main",
    ["MCP i parowanie", "Parowanie łączy aplikację z bazą lub narzędziami na komputerze. Kod QR niesie jednorazowy kod, nie jawny token.", "Użyj kreatora QR i potwierdź połączenie statusem.", ["Otwórz kreator parowania.", "Zeskanuj QR aparatem telefonu.", "Sprawdź status narzędzi po połączeniu."]],
    ["MCP and pairing", "Pairing connects the app to a computer database or tools. The QR carries a one-time code, not a plain token.", "Use the QR wizard and confirm connection status.", ["Open the pairing wizard.", "Scan the QR with the phone camera.", "Check tool status after connecting."]]),
  selfhosted: entry("selfhosted", "main",
    ["Import i eksport", "Eksport nie zawiera sekretów. Import najpierw waliduje cały łańcuch; konflikt wymaga jawnego gate zastąpienia.", "Wybierz plik eksportu i przeczytaj wynik walidacji.", ["Wybierz plik JSON.", "Zaznacz gate importu.", "Przy konflikcie świadomie zatwierdź zastąpienie."]],
    ["Import and export", "Exports contain no secrets. Import validates the whole chain first; a conflict requires an explicit replace gate.", "Choose an export file and read validation results.", ["Choose the JSON file.", "Approve the import gate.", "On conflict, consciously approve replacement."]]),
  fleet: entry("fleet", "main",
    ["Fleet agentów", "Fleet pokazuje agentów i aktywnego wykonawcę. Delegowanie wymaga zakresu, gate i receiptu wyniku.", "Sprawdź aktywnego agenta i jego status.", ["Wybierz agenta.", "Sprawdź połączenie i uprawnienia.", "Deleguj tylko znany zakres."]],
    ["Agent fleet", "Fleet shows agents and the active executor. Delegation requires scope, gate and a result receipt.", "Check the active agent and status.", ["Choose an agent.", "Check connection and permissions.", "Delegate only a known scope."]]),
  integrations: entry("integrations", "main",
    ["Integracje", "Integracja GATED oznacza brak bezpiecznego podpięcia lub dowodu, nie ukryty PASS.", "Otwórz integrację i przeczytaj warunek odblokowania.", ["Wybierz integrację.", "Sprawdź status i wymagany gate.", "Po podpięciu wykonaj test połączenia."]],
    ["Integrations", "A GATED integration means no safe connection or proof yet, not a hidden PASS.", "Open an integration and read its unlock condition.", ["Choose an integration.", "Check status and required gate.", "After connecting, run a connection test."]]),
  notifications: entry("notifications", "main",
    ["Powiadomienia", "Kolory rozdzielają wymagane reakcje, zatwierdzenia, wykonane operacje, czat i system.", "Najpierw obsłuż czerwone wymagane reakcje.", ["Otwórz kategorię Wymaga reakcji.", "Przeczytaj przyczynę i dowód.", "Oznacz przeczytane dopiero po obsłużeniu."]],
    ["Notifications", "Colors separate required actions, approvals, completed work, chat and system events.", "Handle red required actions first.", ["Open Required actions.", "Read the cause and evidence.", "Mark read only after handling."]]),
};

export function guardianContext(view: string): GuardianContextEntry {
  return GUARDIAN_CONTEXT[view] ?? entry(view || "home", "main",
    ["Moduł OSA Proof", "Guardian działa offline na podstawie rejestru ekranów. Nie zgaduje statusu: brak dowodu oznacza UNKNOWN albo BLOCKED.", "Wróć na Start albo wybierz Czat, CLI lub Code.", ["Sprawdź tytuł ekranu.", "Znajdź status i dowód.", "W razie błędu użyj trybu RECOVERY."]],
    ["OSA Proof module", "Guardian works offline from the screen registry. It does not guess status: no proof means UNKNOWN or BLOCKED.", "Return Home or choose Chat, CLI or Code.", ["Check the screen title.", "Find status and evidence.", "On error, use RECOVERY mode."]]);
}

export const GUARDIAN_VIEWS = Object.keys(GUARDIAN_CONTEXT);
