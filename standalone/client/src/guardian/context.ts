// OSA Guardian — offline context registry for the mobile APK.
// This is an allowlist of screens Guardian may explain/guide. It is not an
// authorization source: execution capabilities live in core.ts and every
// write still goes through an existing OSA Proof action + Human Gate.

export type GuardianLang = "pl" | "en";
export type GuardianMode = "teach" | "guide" | "execute" | "verify" | "recovery";
/** Mode commands plus STOP; STOP is not a mode — it halts delegation at any stage. */
export type GuardianModeCommand = GuardianMode | "stop";

export interface GuardianContextEntry {
  view: string;
  target: string;
  title: Record<GuardianLang, string>;
  teach: Record<GuardianLang, string>;
  next: Record<GuardianLang, string>;
  guide: Record<GuardianLang, string[]>;
  /** Optional per-command copy (TEACH/GUIDE/EXECUTE/VERIFY/RECOVERY/STOP). */
  commands?: Record<GuardianModeCommand, Record<GuardianLang, string>>;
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
  cli: entry("cli", "nav-agent",
    ["CLI Agent", "Terminal i profil agenta pokazują prawdziwy stan przestrzeni; migawki hosta są oznaczone i nie są LIVE.", "Użyj komendy status albo proof.", ["Otwórz zakładkę profilu lub terminala.", "Wpisz status, proof, fleet albo mcp.", "Porównaj wynik z receiptem."]],
    ["CLI Agent", "The terminal and agent profile show real workspace state; host snapshots are labelled and are not LIVE.", "Use the status or proof command.", ["Open the profile or terminal tab.", "Type status, proof, fleet or mcp.", "Compare the result with a receipt."]]),
  code: entry("code", "nav-tasks",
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
  order: entry("order", "main",
    ["Zakon OSA", "Biblioteka szablonów agentów Zakonu: agenci, usługi przez adaptery i ekosystem. Szablon nie jest autoryzacją — instancja startuje bez uprawnień, a brak executora oznacza BLOCKED.", "Poznaj agenta albo złóż zespół Assemble the Order za Human Gate.", ["Wybierz kartę postaci i przeczytaj capabilities oraz zakazy.", "Sprawdź status executora: BLOCKED to nie PASS.", "Zespół uruchamiaj tylko z zatwierdzonym gate i zakresem."]],
    ["The Order", "OSA Order agent template library: agents, adapter services and ecosystem. A template is not authorization — instances start with no grants, and a missing executor means BLOCKED.", "Meet an agent or assemble the Order behind Human Gate.", ["Pick a character card and read capabilities and forbidden actions.", "Check executor status: BLOCKED is not PASS.", "Run a team only with an approved gate and scope."]]),
  fleet: entry("fleet", "main",
    ["Fleet agentów", "Fleet pokazuje agentów i aktywnego wykonawcę. Delegowanie wymaga zakresu, gate i receiptu wyniku.", "Sprawdź aktywnego agenta i jego status.", ["Wybierz agenta.", "Sprawdź połączenie i uprawnienia.", "Deleguj tylko znany zakres."]],
    ["Agent fleet", "Fleet shows agents and the active executor. Delegation requires scope, gate and a result receipt.", "Check the active agent and status.", ["Choose an agent.", "Check connection and permissions.", "Delegate only a known scope."]]),
  integrations: entry("integrations", "main",
    ["Integracje", "Integracja GATED oznacza brak bezpiecznego podpięcia lub dowodu, nie ukryty PASS.", "Otwórz integrację i przeczytaj warunek odblokowania.", ["Wybierz integrację.", "Sprawdź status i wymagany gate.", "Po podpięciu wykonaj test połączenia."]],
    ["Integrations", "A GATED integration means no safe connection or proof yet, not a hidden PASS.", "Open an integration and read its unlock condition.", ["Choose an integration.", "Check status and required gate.", "After connecting, run a connection test."]]),
  guardianTab: entry("guardianTab", "tile-tavern",
    ["Guardian i kafelki", "Czwarty kafelek to Guardian: samouczek, czat i kafelki modułów. Karczma zbiera agentów Zakonu i ich sesje; każdy kafelek otwiera prawdziwy moduł.", "Podepnij agenta, potem wejdź do Karczmy.", ["Przeczytaj tipy na start.", "Otwórz czat z agentem albo tryb TEACH.", "Wybierz kafelek, np. Karczma."]],
    ["Guardian and tiles", "The fourth tab is Guardian: tutorial, chat and module tiles. The Tavern gathers Order agents and sessions; every tile opens a real module.", "Connect an agent, then enter the Tavern.", ["Read the starter tips.", "Open agent chat or TEACH mode.", "Pick a tile, e.g. Tavern."]]),
  providers: entry("providers", "main",
    ["Provider Hub", "Tu zarządzasz dostawcami, routingiem i kosztem. Budżet 0 EUR: płatny i nieznany koszt są zablokowane, bez płatnego fallbacku. Zapis konfiguracji nie oznacza CONNECTED ani VERIFIED, a sekrety żyją tylko server-side.", "Wybierz tryb routingu i sprawdź decyzję oraz odrzucenia.", ["Sprawdź status dostawcy: BLOCKED/UNKNOWN to nie PASS.", "Wybierz tryb LOCAL_ONLY, FREE_ONLY albo AUTO.", "Test połączenia rób na prawdziwym endpoincie; STOP ALL zatrzymuje nowe operacje kosztowe."]],
    ["Provider Hub", "Manage providers, routing and cost here. Budget 0 EUR: paid and unknown cost are blocked, with no paid fallback. Saving config means neither CONNECTED nor VERIFIED, and secrets live server-side only.", "Pick a routing mode and inspect the decision and rejections.", ["Check provider status: BLOCKED/UNKNOWN is not PASS.", "Pick LOCAL_ONLY, FREE_ONLY or AUTO.", "Test connections against a real endpoint; STOP ALL halts new costly operations."]]),
  codespace: {
    ...entry("codespace", "nav-codespace",
      ["CodeSpace", "CodeSpace to warsztat misji Zakonu: OSA planuje, Ghost implementuje, Hermes łączy integracje, Sandbox testuje, Proof weryfikuje, Gate pilnuje uprawnień, Tower monitoruje, Guardian prowadzi i zamyka werdyktem. Każdy etap wymaga Human Gate i zostawia receipt; brak executora (Sandbox w standalone) = BLOCKED, nigdy fake-PASS.", "Zacznij od planu OSA i zatwierdź zakres na Gate, zanim Ghost ruszy kod.", ["Przeczytaj plan OSA: cel, zakres, ryzyko, dowód.", "Zatwierdź etap na Human Gate — szablon agenta nie jest autoryzacją.", "Ghost implementuje tylko zatwierdzony zakres; Hermes woła tylko zatwierdzone integracje.", "Sandbox bez executora zatrzyma misję jako BLOCKED — to uczciwy wynik, nie błąd do obejścia.", "Proof weryfikuje receipt, Tower raportuje status, Guardian wydaje werdykt. STOP (0) działa na każdym etapie."]],
      ["CodeSpace", "CodeSpace is the Order mission workshop: OSA plans, Ghost implements, Hermes wires integrations, Sandbox tests, Proof verifies, Gate guards permissions, Tower monitors, Guardian guides and closes with a verdict. Every stage needs Human Gate and leaves a receipt; a missing executor (Sandbox in standalone) = BLOCKED, never fake-PASS.", "Start from the OSA plan and approve scope at the Gate before Ghost touches code.", ["Read the OSA plan: goal, scope, risk, proof.", "Approve the stage at Human Gate — an agent template is not authorization.", "Ghost implements only the approved scope; Hermes calls only approved integrations.", "Sandbox without an executor halts the mission as BLOCKED — an honest result, not a bug to bypass.", "Proof verifies the receipt, Tower reports status, Guardian gives the verdict. STOP (0) works at every stage."]]),
    commands: {
      teach: { pl: "TEACH: CodeSpace prowadzi misję Zakonu etapami za Human Gate. Plan ≠ wykonanie, receipt ≠ prawdziwość treści, BLOCKED ≠ PASS.", en: "TEACH: CodeSpace runs an Order mission stage by stage behind Human Gate. Plan ≠ execution, receipt ≠ content truth, BLOCKED ≠ PASS." },
      guide: { pl: "GUIDE: plan OSA → Gate → Ghost → Hermes → Sandbox → Proof → Tower → werdykt Guardiana. Klikasz i zatwierdzasz sam; Guardian tylko podświetla i tłumaczy.", en: "GUIDE: OSA plan → Gate → Ghost → Hermes → Sandbox → Proof → Tower → Guardian verdict. You click and approve yourself; Guardian only highlights and explains." },
      execute: { pl: "EXECUTE: Guardian nie wykonuje kodu ani nie deleguje sam. Przygotowuje plan i pieczętuje receipt dopiero po Human Gate; implementacja należy do Ghosta w zatwierdzonym zakresie.", en: "EXECUTE: Guardian does not run code or delegate by itself. It prepares a plan and seals a receipt only after Human Gate; implementation belongs to Ghost within the approved scope." },
      verify: { pl: "VERIFY: sprawdź receipt etapu (hash, podpis, prev, Merkle) i status executora. Sandbox gated = BLOCKED; PASS integralności nie dowodzi poprawności patcha.", en: "VERIFY: check the stage receipt (hash, signature, prev, Merkle) and executor status. Gated Sandbox = BLOCKED; integrity PASS does not prove the patch is correct." },
      recovery: { pl: "RECOVERY: przy BLOCKED/FAIL zatrzymaj misję (STOP), zachowaj receipt i komunikat, sprawdź STATUS (8). Nie obchodź Gate ani nie wpisuj sekretów w czat.", en: "RECOVERY: on BLOCKED/FAIL halt the mission (STOP), preserve the receipt and message, check STATUS (8). Do not bypass the Gate or paste secrets into chat." },
      stop: { pl: "STOP: natychmiastowe zatrzymanie delegowania na każdym etapie CodeSpace. Oczekujący plan anulowany; zapisane receipti zostają (append-only).", en: "STOP: immediate halt of delegation at any CodeSpace stage. Pending plan cancelled; written receipts remain (append-only)." },
    },
  },
  tavern: {
    ...entry("tavern", "main",
      ["Karczma / The Tavern", "Osiem pomieszczeń Zakonu na istniejących modułach: Główna sala, Terminal Room, Warsztat, Laboratorium, Archiwum, Sala dowodów, Sala narad i Guardian. Stan agenta tylko z runtime (fleet/MCP/łańcuch); brak rejestru sesji CLI oznacza UNKNOWN dla sesji/misji/workspace, a animacja nigdy nie jest statusem. Otwarcie Karczmy nie uruchamia wykonania.", "Wybierz pomieszczenie i agenta, przygotuj plan komendą 4, zatwierdź Human Gate i dopiero potem komenda 1.", ["Wybierz zakładkę pomieszczenia (1–8).", "Na Głównej sali wybierz kartę agenta i przeczytaj źródło stanu — UNKNOWN/BLOCKED to nie PASS.", "Live control: cel → PLAN (4) → osobny Human Gate → ZGODA/WYKONAJ (1) pieczętuje receipt.", "STOP (0) kasuje plan i blokuje delegowanie Karczmy; executorzy modułów mają własne cancel, globalny kill wymaga rejestru sesji."]],
      ["The Tavern / Karczma", "Eight Order rooms on existing modules: Main Hall, Terminal Room, Workshop, Laboratory, Archive, Evidence Hall, Council Room and Guardian. Agent state comes only from runtime (fleet/MCP/chain); with no CLI session registry, session/mission/workspace are UNKNOWN, and animation is never a status. Opening the Tavern starts no execution.", "Pick a room and agent, prepare a plan with command 4, approve Human Gate, and only then command 1.", ["Pick a room tab (1–8).", "In the Main Hall pick an agent card and read its state source — UNKNOWN/BLOCKED is not PASS.", "Live control: goal → PLAN (4) → separate Human Gate → APPROVE/EXECUTE (1) seals a receipt.", "STOP (0) cancels the plan and blocks Tavern delegation; module executors keep their own cancel, a global kill needs the session registry."]]),
    commands: {
      teach: { pl: "TEACH: Karczma pokazuje Zakon i pomieszczenia na prawdziwych modułach. Szablon DNA to tożsamość, nie status; status daje tylko runtime albo UNKNOWN.", en: "TEACH: the Tavern shows the Order and rooms on real modules. A DNA template is identity, not status; status comes only from runtime or is UNKNOWN." },
      guide: { pl: "GUIDE: zakładki 1–8 → karta agenta → źródło stanu → cel → PLAN (4) → Human Gate → 1. Klikasz i zatwierdzasz sam.", en: "GUIDE: tabs 1–8 → agent card → state source → goal → PLAN (4) → Human Gate → 1. You click and approve yourself." },
      execute: { pl: "EXECUTE: tylko przygotowany plan + osobny Human Gate + komenda 1; wynikiem jest zapieczętowany receipt. Wykonanie w module idzie jego własnym gate/cancel.", en: "EXECUTE: only a prepared plan + separate Human Gate + command 1; the result is a sealed receipt. Module execution uses its own gate/cancel." },
      verify: { pl: "VERIFY: komenda 3 weryfikuje ostatni receipt; Sala dowodów pokazuje Replay i graf. PASS integralności ≠ prawdziwość treści, UNKNOWN ≠ PASS.", en: "VERIFY: command 3 verifies the last receipt; the Evidence Hall shows Replay and the graph. Integrity PASS ≠ content truth, UNKNOWN ≠ PASS." },
      recovery: { pl: "RECOVERY: STOP (0), zachowaj log i receipt, STATUS (8). Nie obchodź Human Gate ani BLOCKED executora; brak sesji w rejestrze to UNKNOWN, nie awaria do zgadywania.", en: "RECOVERY: STOP (0), preserve log and receipt, STATUS (8). Do not bypass Human Gate or a BLOCKED executor; no registry session means UNKNOWN, not a fault to guess at." },
      stop: { pl: "STOP: natychmiast kasuje plan/gate i blokuje delegowanie Karczmy. Zapieczętowane receipti zostają; globalny cancel executorów wymaga rejestru sesji.", en: "STOP: immediately cancels plan/gate and blocks Tavern delegation. Sealed receipts remain; a global executor cancel needs the session registry." },
    },
  },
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

/** Command copy for a view; generic honest fallback when a view has none. */
export function guardianCommandText(view: string, command: GuardianModeCommand, lang: GuardianLang): string {
  const specific = GUARDIAN_CONTEXT[view]?.commands?.[command]?.[lang];
  if (specific) return specific;
  const generic: Record<GuardianModeCommand, Record<GuardianLang, string>> = {
    teach: { pl: "TEACH: wyjaśniam ekran offline z rejestru kontekstów.", en: "TEACH: I explain this screen offline from the context registry." },
    guide: { pl: "GUIDE: podświetlam element, klikasz sam.", en: "GUIDE: I highlight the element, you click yourself." },
    execute: { pl: "EXECUTE: tylko przygotowany plan + Human Gate + receipt.", en: "EXECUTE: only a prepared plan + Human Gate + receipt." },
    verify: { pl: "VERIFY: przeliczam integralność receiptu; PASS ≠ prawdziwość.", en: "VERIFY: I recompute receipt integrity; PASS ≠ truth." },
    recovery: { pl: "RECOVERY: zatrzymaj się na dowodzie, sprawdź STATUS (8).", en: "RECOVERY: stop at the evidence, check STATUS (8)." },
    stop: { pl: "STOP: delegowanie zatrzymane natychmiast.", en: "STOP: delegation halted immediately." },
  };
  return generic[command][lang];
}

/**
 * CodeSpace handoff contract (Guardian-facing description).
 * Source of truth for executor_ref / availability / handoff artifacts is
 * client/src/order/templates.ts (AgentDNA); this table only mirrors it so
 * Guardian can explain the chain offline. It grants nothing: every stage
 * still needs its own Human Gate, a gated/missing executor is BLOCKED
 * (never fake-PASS), STOP halts at any stage, and each completed stage
 * leaves a receipt for Proof/Guardian verification.
 * Chain: OSA plan -> Gate approval -> Ghost implementation -> Hermes
 * integrations -> Sandbox tests -> Proof verification -> Tower monitoring
 * -> Guardian verdict. Gate re-checks permissions before every stage.
 */
export interface CodespaceHandoffStage {
  template_id: string;
  role: string;
  executor_ref: string;
  availability: "available" | "gated";
  consumes: string[];
  produces: string[];
}

export const CODESPACE_HANDOFF_CONTRACT: readonly CodespaceHandoffStage[] = [
  { template_id: "osa", role: "plan", executor_ref: "actions:sendMessage", availability: "available", consumes: ["goal"], produces: ["plan"] },
  { template_id: "osa-gate", role: "permissions / Human Gate", executor_ref: "adapter:human-gate", availability: "available", consumes: ["plan", "goal"], produces: ["approval"] },
  { template_id: "osa-ghost", role: "implementation", executor_ref: "actions:runTermuxCommand", availability: "available", consumes: ["plan", "goal"], produces: ["patch", "command-result"] },
  { template_id: "hermes", role: "integrations", executor_ref: "actions:callMcpTool", availability: "available", consumes: ["patch", "plan", "goal"], produces: ["integration-report"] },
  { template_id: "sandbox", role: "tests (BLOCKED without executor)", executor_ref: "adapter:sandbox", availability: "gated", consumes: ["patch", "integration-report", "plan"], produces: ["test-report"] },
  { template_id: "osa-proof", role: "verification / receipts", executor_ref: "actions:createReceipt", availability: "available", consumes: ["test-report", "integration-report", "patch", "command-result"], produces: ["receipt"] },
  { template_id: "osa-tower", role: "monitoring", executor_ref: "actions:runtimeStatus", availability: "available", consumes: ["receipt", "test-report", "verdict"], produces: ["status-report"] },
  { template_id: "guardian", role: "interaction / verdict", executor_ref: "client:guardian-core", availability: "available", consumes: ["status-report", "receipt", "test-report", "plan"], produces: ["verdict"] },
] as const;
